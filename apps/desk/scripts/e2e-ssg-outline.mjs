// Uses installed Chrome and a fresh static build; no knowledge base or running site is changed.
import assert from 'node:assert/strict'
import { copyFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildSite, previewSite } from '@tnotesjs/ssg'
import { chromium } from 'playwright-core'
import { createFixture } from './e2e-lib.mjs'

const longTitle = '目录单行截断测试：' + '很长的笔记标题用于检查省略号和完整提示。'.repeat(2)
const shortTitle = '三个层级'
const longHeading = '很长的大纲标题用于检查省略号和完整提示'.repeat(4)
const paragraph = '滚动测试正文。'.repeat(45)
const chapter = (number) => `第 ${number} 章`
const emNote = process.env.SSG_OUTLINE_DENSE_NOTE
const emTitle = 'COCA20000词（1-5000）'
const fixture = createFixture('ssg-outline', {
  notes: [
    {
      index: '0001',
      title: longTitle,
      body: `## 导读\n\n${paragraph}\n\n## 词汇列表\n\n${Array.from(
        { length: 250 },
        (_, index) => `### ${index === 0 ? longHeading : chapter(index + 1)}\n\n${paragraph}\n`
      ).join('\n')}`
    },
    { index: '0002', title: shortTitle, body: '## 二级\n\n### 三级\n\n#### 四级\n\n正文。\n' }
  ]
})

let server
let browser
try {
  if (emNote) copyFileSync(emNote, fixture.notePath('0012', emTitle))
  writeFileSync(
    join(fixture.kb, 'tnotes.json'),
    JSON.stringify({
      title: fixture.kbName,
      repositoryUrl: 'https://github.com/tnotesjs/tnotes',
      discussions: false
    })
  )
  writeFileSync(
    join(fixture.kb, 'TOC.md'),
    `- 一级目录\n  - [ ] 0001. ${longTitle}\n- 二级目录\n  - [ ] 0002. ${shortTitle}\n` +
      (emNote ? `  - [ ] 0012. ${emTitle}\n` : '')
  )
  await buildSite(fixture.kb)
  server = await previewSite(fixture.kb, { port: 0 })
  const { port } = server.httpServer.address()
  const origin = `http://127.0.0.1:${port}`
  const url = `${origin}/notes/1`
  browser = await chromium.launch({ channel: 'chrome' })
  const viewport = { width: 2560, height: 900 }
  const page = await browser.newPage({ viewport, colorScheme: 'dark' })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (/hydration.*mismatch/i.test(message.text())) errors.push(message.text())
  })
  await page.goto(url)
  const sidebar = page.getByRole('complementary', { name: '笔记目录' })
  const directoryFilter = sidebar.getByRole('textbox', { name: '筛选目录' })
  await directoryFilter.waitFor()
  const longNote = sidebar.locator('.tn-site-sidebar-link').filter({ hasText: longTitle })
  assert.match(await longNote.getAttribute('title'), new RegExp(longTitle))
  assert.equal(
    await longNote.locator('.tn-site-sidebar-text').evaluate((el) => {
      const style = getComputedStyle(el)
      return (
        style.textOverflow === 'ellipsis' &&
        style.whiteSpace === 'nowrap' &&
        el.scrollWidth > el.clientWidth
      )
    }),
    true
  )

  const more = sidebar.getByRole('button', { name: '更多目录操作' })
  const menu = sidebar.getByRole('group', { name: '目录操作' })
  const noteNumber = longNote.locator('.tn-site-sidebar-index')
  const menuLabels = async () =>
    (await menu.getByRole('button').allTextContents()).map((label) => label.trim())
  const collapseAll = menu.getByRole('button', { name: '折叠全部', exact: true })
  const expandAll = menu.getByRole('button', { name: '展开全部', exact: true })
  const openBranches = sidebar.locator('.tn-site-sidebar-toggle[aria-expanded="true"]')
  const closedBranches = sidebar.locator('.tn-site-sidebar-toggle[aria-expanded="false"]')
  await more.click()
  assert.equal(await menu.locator('svg').count(), 0)
  assert.deepEqual(await menu.evaluate((el) => Array.from(el.children, (child) => child.tagName)), [
    'BUTTON',
    'HR',
    'BUTTON'
  ])
  assert.deepEqual(await menuLabels(), ['隐藏编号', '折叠全部'])
  await menu.getByRole('button', { name: '隐藏编号', exact: true }).click()
  await longNote.waitFor()
  await noteNumber.waitFor({ state: 'hidden' })
  await page.reload()
  await longNote.waitFor()
  await noteNumber.waitFor({ state: 'hidden' })
  await more.click()
  assert.deepEqual(await menuLabels(), ['显示编号', '折叠全部'])
  await menu.getByRole('button', { name: '显示编号', exact: true }).click()
  await noteNumber.waitFor()
  await more.click()
  // The initial tree is mixed: the current note's group is open.
  assert.equal(await openBranches.count(), 1)
  await collapseAll.click()
  assert.equal(await closedBranches.count(), 2)
  // A menu-only choice must survive reloading even without a saved scroll offset.
  await page.reload()
  await directoryFilter.waitFor()
  await more.click()
  assert.deepEqual(await menuLabels(), ['隐藏编号', '展开全部'])
  assert.equal(await closedBranches.count(), 2)
  await expandAll.click()
  await page.reload()
  await directoryFilter.waitFor()
  assert.equal(await openBranches.count(), 2)
  await directoryFilter.fill('0002')
  await sidebar.getByRole('link', { name: new RegExp(shortTitle) }).waitFor()
  await more.click()
  assert.equal(await collapseAll.isDisabled(), true)
  await more.press('Escape')
  await directoryFilter.clear()
  await more.click()
  assert.equal(await collapseAll.isEnabled(), true)
  await more.press('Escape')
  console.log('PASS SSG More: two exact labels with one separator, numbering and folds persist')

  const sidebarHandle = page.locator('.tn-sidebar-handle')
  const sidebarResizer = sidebar.getByRole('separator', { name: '调整目录宽度' })
  const handlePaint = () =>
    sidebarHandle.evaluate((el) => {
      const { opacity, pointerEvents } = getComputedStyle(el)
      return [opacity, pointerEvents]
    })
  await page.mouse.move(400, 200)
  assert.deepEqual(await handlePaint(), ['0', 'none'])
  await directoryFilter.hover()
  assert.deepEqual(await handlePaint(), ['1', 'auto'])
  await sidebarHandle.hover()
  assert.deepEqual(await handlePaint(), ['1', 'auto'])
  await page.mouse.move(400, 200)
  assert.deepEqual(await handlePaint(), ['0', 'none'])

  await sidebarResizer.focus()
  await page.keyboard.press('Tab')
  assert.equal(await sidebarHandle.evaluate((el) => el === document.activeElement), true)
  assert.deepEqual(await handlePaint(), ['1', 'auto'])
  await page.keyboard.press('Shift+Tab')
  assert.deepEqual(await handlePaint(), ['0', 'none'])

  await directoryFilter.hover()
  await sidebarHandle.click()
  await sidebar.waitFor({ state: 'hidden' })
  await page.mouse.move(400, 200)
  assert.equal(await sidebarHandle.getAttribute('aria-label'), '显示目录')
  assert.deepEqual(await handlePaint(), ['1', 'auto'])
  await sidebarHandle.click()
  await sidebar.waitFor()
  await page.mouse.move(400, 200)
  assert.deepEqual(await handlePaint(), ['0', 'none'])

  const railPaint = () => sidebarResizer.evaluate((el) => getComputedStyle(el).backgroundColor)
  const railHeights = []
  for (const height of [viewport.height, 640]) {
    await page.setViewportSize({ width: viewport.width, height })
    const bar = await sidebarResizer.boundingBox()
    const listBottom = await sidebar
      .locator('.tn-site-sidebar-list')
      .first()
      .evaluate((el) => el.getBoundingClientRect().bottom)
    assert.ok(height - listBottom > 100, 'fixture should leave blank space below the tree')
    assert.equal(bar.y, 64)
    assert.equal(bar.height, height - 64)
    railHeights.push(bar.height)
    await page.mouse.move(400, 200)
    const idle = await railPaint()
    await page.mouse.move(bar.x + bar.width / 2, bar.y + 4)
    const highlighted = await railPaint()
    assert.notEqual(highlighted, idle)
    await page.mouse.move(bar.x + bar.width / 2, height - 4)
    assert.equal(await railPaint(), highlighted)
    assert.deepEqual(await handlePaint(), ['1', 'auto'])
  }
  const widthBeforeDrag = (await sidebar.boundingBox()).width
  const dragAtY = page.viewportSize().height - 4
  await page.mouse.down()
  await page.mouse.move(widthBeforeDrag + 24, dragAtY, { steps: 2 })
  await page.mouse.up()
  assert.equal((await sidebar.boundingBox()).width, widthBeforeDrag + 24)
  await page.mouse.down()
  await page.mouse.move(widthBeforeDrag, dragAtY, { steps: 2 })
  await page.mouse.up()
  assert.equal((await sidebar.boundingBox()).width, widthBeforeDrag)
  await page.evaluate(() => window.scrollTo(0, 400))
  assert.equal((await sidebarResizer.boundingBox()).y, 64)
  await page.evaluate(() => window.scrollTo(0, 0))
  console.log('PASS SSG full-height sidebar highlight and drag below the final row', railHeights)

  await page.setViewportSize({ width: 760, height: viewport.height })
  await sidebarHandle.waitFor({ state: 'hidden' })
  const drawer = page.getByRole('dialog', { name: '笔记目录' })
  await page.getByRole('button', { name: '显示目录', exact: true }).click()
  await drawer.waitFor()
  assert.equal((await drawer.boundingBox()).height, viewport.height)
  await page.keyboard.press('Escape')
  await drawer.waitFor({ state: 'hidden' })
  await page.setViewportSize(viewport)
  console.log('PASS SSG sidebar hover, keyboard focus, collapsed restore, and mobile drawer')

  const header = page.locator('.tn-site-actions')
  const repo = await header.locator('.tn-site-repo-link').boundingBox()
  const search = await header.getByRole('button', { name: '搜索', exact: true }).boundingBox()
  assert.ok(search.x + search.width <= repo.x)
  const theme = header.getByRole('button', { name: '切换主题' })
  const checkDividerTones = async () => {
    const [seam, tree, menu, outline, guide] = await page.evaluate(() => {
      const style = (selector, pseudo) => getComputedStyle(document.querySelector(selector), pseudo)
      return [
        style('.tn-site', '::before').backgroundColor,
        style('.tn-site-sidebar-children').borderLeftColor,
        style('.tn-sidebar-more-separator').borderTopColor,
        style('.note-outline__header').borderBottomColor,
        style('.note-outline__item', '::before').backgroundImage
      ]
    })
    assert.match(seam, /\/ 0\.6\)$/)
    assert.deepEqual([tree, menu, outline], [seam, seam, seam])
    assert.ok(guide.includes(seam))
    return seam
  }
  const checkThemeIcon = async (mode, label, nextLabel) => {
    assert.equal(await theme.getAttribute('data-theme-mode'), mode)
    assert.equal(await theme.getAttribute('title'), `当前：${label}，点击切换为${nextLabel}`)
    assert.equal(await theme.innerText(), '')
    assert.equal(
      await theme.evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgba(0, 0, 0, 0)'
    )
    const svg = theme.locator('svg')
    const { width, height } = await svg.boundingBox()
    assert.deepEqual({ width, height }, { width: 18, height: 18 })
    assert.ok(await svg.evaluate((el) => el.getBBox().width > 0 && el.getBBox().height > 0))
    return svg
      .locator('path')
      .evaluateAll((paths) => paths.map((el) => el.getAttribute('d')).join(' '))
  }

  // Let the inline theme bootstrap run without loading the hydration bundle.
  const preHydration = await browser.newPage({ viewport, colorScheme: 'dark' })
  await preHydration.route('**/*', (route) =>
    route.request().resourceType() === 'script' ? route.abort() : route.continue()
  )
  await preHydration.goto(url)
  assert.equal(await preHydration.evaluate(() => localStorage.getItem('tnotes-theme')), null)
  assert.equal(await preHydration.locator('html.dark').count(), 1)
  assert.equal(
    await preHydration.locator('.tn-site-theme-button[data-theme-mode="auto"]').count(),
    1
  )
  await preHydration.close()

  const storedTheme = () => page.evaluate(() => localStorage.getItem('tnotes-theme'))
  const isDark = () => page.locator('html').evaluate((el) => el.classList.contains('dark'))
  assert.equal(await storedTheme(), null)
  const autoIcon = await checkThemeIcon('auto', '自动', '浅色')
  assert.equal(await isDark(), true)
  const darkDivider = await checkDividerTones()
  const icons = new Set()
  for (const [mode, label, nextLabel] of [
    ['light', '浅色', '深色'],
    ['dark', '深色', '自动'],
    ['auto', '自动', '浅色']
  ]) {
    await theme.click()
    const icon = await checkThemeIcon(mode, label, nextLabel)
    icons.add(icon)
    assert.equal(await storedTheme(), mode)
    assert.equal(await isDark(), mode !== 'light')
    if (mode === 'light') assert.notEqual(await checkDividerTones(), darkDivider)
    if (mode !== 'auto') {
      // Reload each manual setting against the opposite system preference.
      if (mode === 'dark') await page.emulateMedia({ colorScheme: 'light' })
      await page.reload()
      await header.locator(`[data-theme-mode="${mode}"]`).waitFor()
      assert.equal(await checkThemeIcon(mode, label, nextLabel), icon)
      assert.equal(await isDark(), mode === 'dark')
      if (mode === 'dark') await page.emulateMedia({ colorScheme: 'dark' })
    }
  }
  assert.equal(icons.size, 3)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.locator('html:not(.dark)').waitFor({ state: 'attached' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.locator('html.dark').waitFor({ state: 'attached' })
  await theme.click()
  assert.equal(await storedTheme(), 'light')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await directoryFilter.waitFor()
  assert.equal(await storedTheme(), null)
  assert.equal(await checkThemeIcon('auto', '自动', '浅色'), autoIcon)
  assert.equal(await isDark(), true)
  console.log('PASS SSG header order, three themes, automatic default, and subtle divider tones')

  const frame = page.locator('.note-outline-frame')
  const outline = page.getByRole('navigation', { name: '大纲' })
  const rail = page.getByRole('button', { name: '打开大纲' })
  const list = outline.locator('ol')
  const heading = (number) =>
    page.locator('.tn-site-article h3').filter({ hasText: chapter(number) })
  const waitMode = (mode) => page.locator(`.note-outline-frame[data-mode="${mode}"]`).waitFor()
  const hoverRail = async () => {
    await rail.hover({ force: true })
    await waitMode('floating')
  }
  const markPitch = await frame.locator('.note-outline__tick').evaluateAll((marks) => {
    return marks[1].getBoundingClientRect().top - marks[0].getBoundingClientRect().top
  })
  assert.equal(markPitch, 10)
  const article = page.locator('.tn-site-main')
  const layout = () =>
    article.evaluate((el) => {
      const { x, width } = el.getBoundingClientRect()
      return { x, width }
    })
  const unpinned = await layout()
  await hoverRail()
  assert.deepEqual(await layout(), unpinned, 'Floating must not push the article')
  assert.equal(await list.locator('li').count(), 252)
  assert.equal(await list.evaluate((el) => el.scrollTop), 0)
  const fold = outline.getByRole('button', { name: '折叠大纲', exact: true })
  const assertIconSize = async () => {
    const { width, height } = await fold.locator('svg').boundingBox()
    assert.deepEqual({ width, height }, { width: 16, height: 16 })
  }
  await assertIconSize()
  await fold.hover()
  await outline.getByRole('tooltip').filter({ hasText: '点击折叠' }).waitFor()
  await fold.click()
  assert.equal(await list.locator('li').count(), 2)
  await outline.getByRole('button', { name: '展开大纲', exact: true }).click()
  assert.equal(await list.locator('li').count(), 252)
  await list.getByRole('link', { name: chapter(250), exact: true }).scrollIntoViewIfNeeded()
  assert.ok((await list.evaluate((el) => el.scrollTop)) > 0)
  await page.mouse.move(400, 200)
  await waitMode('rail')

  await heading(180).evaluate((el) => el.scrollIntoView())
  await page.waitForFunction(
    (text) =>
      document.querySelector('.note-outline__link[aria-current]')?.textContent.trim() === text,
    chapter(180)
  )
  await hoverRail()
  const centered = () =>
    list.evaluate((el) => {
      const active = el.querySelector('[aria-current="location"]').getBoundingClientRect()
      return Math.abs(
        active.top + active.height / 2 - (el.getBoundingClientRect().top + el.clientHeight / 2)
      )
    })
  assert.ok((await centered()) <= 1)
  const bodyBefore = await page.evaluate(() => window.scrollY)
  const centeredPosition = await list.evaluate((el) => el.scrollTop)
  await list.hover()
  await page.mouse.wheel(0, -450)
  await page.waitForFunction(
    (previous) => document.querySelector('.note-outline__list').scrollTop < previous - 50,
    centeredPosition
  )
  assert.equal(await page.evaluate(() => window.scrollY), bodyBefore)
  const position = await list.evaluate((el) => el.scrollTop)
  await outline.getByRole('button', { name: '显示大纲', exact: true }).click()
  await waitMode('pinned')
  assert.equal(unpinned.x - (await layout()).x, 112)
  assert.equal(await list.evaluate((el) => el.scrollTop), position)
  await heading(184).evaluate((el) => el.scrollIntoView())
  await page.waitForFunction(
    (text) =>
      document.querySelector('.note-outline__link[aria-current]')?.textContent.trim() === text,
    chapter(184)
  )
  assert.equal(await list.evaluate((el) => el.scrollTop), position)
  const currentY = await page.evaluate(() => window.scrollY)
  const locate = outline.getByRole('button', { name: '大纲：定位到当前章节' })
  await locate.hover()
  await outline.getByRole('tooltip').filter({ hasText: '点击定位到当前章节' }).waitFor()
  await locate.click()
  assert.ok((await centered()) <= 1)
  assert.equal(await page.evaluate(() => window.scrollY), currentY)
  assert.equal(await outline.locator('.note-outline__pin path[d="M3 3l18 18"]').count(), 0)

  await page.setViewportSize({ width: 1101, height: 900 })
  await assertIconSize()
  await page.setViewportSize({ width: 1100, height: 900 })
  await frame.waitFor({ state: 'hidden' })
  await page.setViewportSize(viewport)
  await waitMode('rail')
  assert.equal(await frame.locator('.note-outline__pin path[d="M3 3l18 18"]').count(), 1)
  console.log(
    'PASS SSG 252 headings, 10px rail, independent scroll, locate, pin and 1100px breakpoint',
    { position }
  )

  const documentStart = await page.evaluate(() => performance.timeOrigin)
  await directoryFilter.fill('0002')
  await sidebar.getByRole('link', { name: new RegExp(shortTitle) }).click()
  await page.waitForURL('**/notes/2')
  assert.equal(await page.evaluate(() => performance.timeOrigin), documentStart)
  const marks = frame.locator('.note-outline__tick')
  await page.waitForFunction(() => document.querySelectorAll('.note-outline__tick').length === 3)
  const gaps = await marks.evaluateAll((elements) => {
    const bounds = elements[0].closest('.note-outline-frame').getBoundingClientRect()
    return [
      elements[0].getBoundingClientRect().top - bounds.top,
      bounds.bottom - elements[2].getBoundingClientRect().bottom
    ]
  })
  assert.ok(gaps[0] > 0 && Math.abs(gaps[0] - gaps[1]) <= 1)
  await hoverRail()
  const guides = await list
    .locator('li')
    .evaluateAll((items) =>
      items.map((el) => parseFloat(getComputedStyle(el, '::before').inlineSize))
    )
  assert.deepEqual(guides, [0, 16, 32])
  assert.deepEqual(errors, [])
  console.log('PASS SSG hydrated note navigation, centered sparse rail, and hierarchy guides', {
    gaps,
    guides
  })

  const noScript = await browser.newPage({ viewport, javaScriptEnabled: false })
  await noScript.goto(url)
  const staticOutline = noScript.getByRole('navigation', { name: '大纲' })
  await staticOutline.getByRole('link', { name: '导读', exact: true }).waitFor()
  assert.equal(await staticOutline.getByRole('link').count(), 252)
  console.log('PASS SSG static heading links remain usable without JavaScript')

  if (emNote) {
    await page.goto(`${origin}/notes/12`)
    for (const width of [2560, 1101]) {
      await page.setViewportSize({ width, height: viewport.height })
      await page.mouse.move(400, 200)
      await hoverRail()
      assert.equal(await list.locator('li').count(), 252)
      await assertIconSize()
    }
    for (const width of [1100, 800]) {
      await page.setViewportSize({ width, height: viewport.height })
      await frame.waitFor({ state: 'hidden' })
    }
    assert.deepEqual(errors, [])
    console.log('PASS EM note 0012: 252 headings, 16×16px at 2560/1101px, hidden at 1100/800px')
  }
} finally {
  await browser?.close()
  await server?.close()
  fixture.cleanup()
}
