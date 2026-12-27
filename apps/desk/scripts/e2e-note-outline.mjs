// Verify the rail, hover layer, pinned column and independent scrolling in built Desk.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createFixture, launchDesk, openNote, waitFor } from './e2e-lib.mjs'

const title = '滚动测试'
const paragraph = '正文段落：' + '这是一段用于检查大纲开合时正文换行位置的文字。'.repeat(9)
const longHeading = '第 4 节 · 这是一条足够长的大纲标题，用来验证省略号和悬停提示是否显示完整标题'
const sections = Array.from({ length: 60 }, (_, index) => {
  const hashes = index % 15 === 0 ? '#' : index === 1 || index % 5 === 0 ? '##' : '###'
  const heading = index === 3 ? longHeading : `第 ${index + 1} 节`
  return `${hashes} ${heading}\n\n${paragraph}\n`
})
const denseTitle = '多标题测试（252 项）'
const shortTitle = '三标题居中测试'
const denseNotePath = process.env.DESK_OUTLINE_DENSE_NOTE
const denseBody = denseNotePath
  ? readFileSync(denseNotePath, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
  : `## 1. 导读\n\n正文。\n\n## 2. 词汇列表\n\n${Array.from(
      { length: 250 },
      (_, index) => `### 2.${index + 1}. Chapter ${index + 1}\n\n正文。\n\n`
    ).join('')}`
const fixture = createFixture('note-outline', {
  notes: [
    { index: '0001', title, body: sections.join('\n') },
    { index: '0012', title: denseTitle, body: denseBody },
    {
      index: '0013',
      title: shortTitle,
      body: '# 一级标题\n\n## 二级标题\n\n### 三级标题\n\n正文。\n'
    }
  ]
})
const theme = process.env.DESK_OUTLINE_THEME === 'dark' ? 'dark' : 'light'
fixture.writeProfileConfig({ theme, noteOutline: 'hidden' })

const bodySelector = '.live-editor__canvas > .cm-editor > .cm-scroller'
const listSelector = '.note-outline__list'

async function capturePane(page, pane, mode) {
  if (process.env.DESK_OUTLINE_SCREENSHOTS) {
    await page.screenshot({
      path: `${process.env.DESK_OUTLINE_SCREENSHOTS}-${mode}.png`,
      clip: await pane.boundingBox()
    })
  }
}

async function hoverRail(page) {
  // The rail is replaced under the pointer on entry. Send a real hover without
  // Playwright's post-action check that the original target still gets events.
  await page.mouse.move(1, 1)
  await page.getByRole('button', { name: '打开大纲', exact: true }).hover({ force: true })
  await page.locator('.tab-content:visible .note-outline-frame[data-mode="floating"]').waitFor()
}

async function waitForCenteredHeading(page, title) {
  await page.waitForFunction((text) => {
    const list = [...document.querySelectorAll('.note-outline__list')].find(
      (el) => el.clientHeight > 0
    )
    const active = list?.querySelector('[aria-current="location"]')
    if (active?.textContent.trim() !== text) return false
    const bounds = list.getBoundingClientRect()
    const row = active.getBoundingClientRect()
    return Math.abs(row.top + row.height / 2 - (bounds.top + list.clientHeight / 2)) <= 1
  }, title)
}

async function checkDenseOutline(page) {
  await page.locator('.toc-row', { hasText: denseTitle }).click()
  const pane = page.locator('.tab-content:visible .live-editor')
  const railFrame = pane.locator('.note-outline-frame[data-mode="rail"]')
  const marks = railFrame.locator('.note-outline__tick')
  await marks.nth(251).waitFor()
  assert.equal(await marks.count(), 252)
  const density = await marks.evaluateAll((elements) => {
    const slots = elements.map((el) => {
      const { top, height } = el.getBoundingClientRect()
      return {
        top,
        mid: top + height / 2,
        markHeight: parseFloat(getComputedStyle(el, '::before').height)
      }
    })
    return {
      tickSpacing: slots[1].top - slots[0].top,
      minPaintedGap: Math.min(
        ...slots
          .slice(1)
          .map((slot, i) => slot.mid - slots[i].mid - (slot.markHeight + slots[i].markHeight) / 2)
      )
    }
  })
  assert.equal(density.tickSpacing, 10)
  assert.ok(density.minPaintedGap >= 8, 'Painted tick marks must leave at least 8px of clear space')
  const tickViewport = pane.locator('.note-outline__tick-viewport')
  assert.equal(
    await tickViewport.evaluate((el) => el.scrollHeight > el.clientHeight),
    true,
    'Long rails must scroll inside their viewport instead of shrinking ticks'
  )

  await hoverRail(page)
  const outline = pane.getByRole('navigation', { name: '大纲' })
  const list = outline.locator(listSelector)
  const rows = list.locator('li')
  const locateCurrent = outline.getByRole('button', { name: '大纲：定位到当前章节', exact: true })
  assert.equal(await rows.count(), 252)
  assert.equal(await list.evaluate((el) => el.scrollTop), 0)
  const geometry = await list.evaluate((scroller) => {
    const rows = Array.from(scroller.children, (row) => row.getBoundingClientRect())
    const bounds = scroller.getBoundingClientRect()
    return {
      rowHeight: rows[0].height,
      uniform: rows.every(({ height }) => height === rows[0].height),
      fullyVisible: rows.filter(({ top, bottom }) => top >= bounds.top && bottom <= bounds.bottom)
        .length,
      listHeight: scroller.clientHeight
    }
  })
  assert.equal(geometry.rowHeight, 26)
  assert.equal(geometry.uniform, true)
  assert.ok(geometry.fullyVisible > 0 && geometry.fullyVisible < 252)
  const editor = pane.locator(bodySelector)
  const before = await editor.evaluate((el) => el.scrollTop)
  await list.hover()
  await page.mouse.wheel(0, 9000)
  await page.waitForFunction(() => {
    const list = [...document.querySelectorAll('.note-outline__list')].find(
      (el) => el.clientHeight > 0
    )
    return list && list.scrollTop >= list.scrollHeight - list.clientHeight - 1
  })
  assert.equal(await rows.last().innerText(), '2.250. Chapter 250')
  assert.equal(await editor.evaluate((el) => el.scrollTop), before)
  await locateCurrent.click()
  assert.equal(await list.evaluate((el) => el.scrollTop), 0, 'Locate must clamp near the start')
  assert.equal(await editor.evaluate((el) => el.scrollTop), before)
  await outline.getByRole('button', { name: '折叠 2. 词汇列表', exact: true }).click()
  assert.equal(await rows.count(), 2)
  assert.deepEqual(await rows.allInnerTexts(), ['1. 导读', '2. 词汇列表'])
  await outline.getByRole('button', { name: '展开 2. 词汇列表', exact: true }).click()
  assert.equal(await rows.count(), 252)
  const target = '2.180. Chapter 180'
  await outline.getByRole('button', { name: target, exact: true }).click()
  await pane.locator('.note-outline-frame[data-mode="rail"]').waitFor()
  await page.waitForFunction(() => {
    const active = [...document.querySelectorAll('.note-outline__tick-viewport .is-active')].find(
      (tick) => tick.clientHeight > 0
    )
    if (!active || active.parentElement.scrollTop === 0) return false
    const slot = active.getBoundingClientRect()
    const viewport = active.parentElement.getBoundingClientRect()
    return slot.top >= viewport.top && slot.bottom <= viewport.bottom
  })
  await hoverRail(page)
  await waitForCenteredHeading(page, target)
  await list.hover()
  const centered = await list.evaluate((el) => el.scrollTop)
  await page.mouse.wheel(0, -450)
  await page.waitForFunction((previous) => {
    const list = [...document.querySelectorAll('.note-outline__list')].find(
      (el) => el.clientHeight > 0
    )
    return list && list.scrollTop < previous - 50
  }, centered)
  const outlineScrollTop = () => list.evaluate((el) => el.scrollTop)
  const activeRow = list.locator('[aria-current="location"]')
  const floatingPosition = await outlineScrollTop()
  assert.equal(
    await activeRow.evaluate(
      (row) => row.getBoundingClientRect().top >= row.closest('ol').getBoundingClientRect().bottom
    ),
    true,
    'The manually scrolled list must leave the active heading offscreen'
  )
  await outline.getByRole('button', { name: '显示大纲', exact: true }).click()
  await pane.locator('.note-outline-frame[data-mode="pinned"]').waitFor()
  const pinnedPosition = await outlineScrollTop()
  assert.equal(pinnedPosition, floatingPosition, 'Pinning must preserve the list scroll position')
  const bodyBeforeLocate = await editor.evaluate((el) => el.scrollTop)
  await locateCurrent.click()
  await waitForCenteredHeading(page, target)
  assert.equal(await editor.evaluate((el) => el.scrollTop), bodyBeforeLocate)
  await list.evaluate((el) => {
    el.scrollTop -= 450
  })
  await outline.getByRole('button', { name: '隐藏大纲', exact: true }).click()
  await railFrame.waitFor()
  await hoverRail(page)
  await waitForCenteredHeading(page, target)
  console.log('PASS dense outline', {
    source: denseNotePath ? 'EM note 0012' : 'fixture',
    ...geometry,
    ...density,
    headings: 252,
    collapsedGroups: 2,
    centeredOnOpenAndTitleClick: target,
    floatingPosition,
    pinnedPosition
  })
}

async function checkShortOutline(page) {
  await page.locator('.toc-row', { hasText: shortTitle }).click()
  const pane = page.locator('.tab-content:visible .live-editor')
  const frame = pane.locator('.note-outline-frame[data-mode="rail"]')
  const ticks = frame.locator('.note-outline__tick')
  await ticks.nth(2).waitFor()
  assert.equal(await ticks.count(), 3)
  const gaps = await frame.evaluate((el) => {
    const bounds = el.getBoundingClientRect()
    const ticks = el.querySelectorAll('.note-outline__tick')
    return {
      above: ticks[0].getBoundingClientRect().top - bounds.top,
      below: bounds.bottom - ticks[2].getBoundingClientRect().bottom
    }
  })
  assert.ok(gaps.above > 0 && Math.abs(gaps.above - gaps.below) < 1)
  await capturePane(page, pane, 'three-headings')
  console.log('PASS three-heading rail is vertically centered', gaps)
}

let app
try {
  app = await launchDesk(fixture)
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const resize = (width) =>
    app.evaluate(({ BrowserWindow }, value) => {
      BrowserWindow.getAllWindows()[0].setContentSize(value, 900)
    }, width)
  await resize(1640)
  await openNote(page, { kbName: fixture.kbName, title })
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  assert.equal(await page.locator('html').getAttribute('data-theme'), theme)

  const pane = page.locator('.live-editor')
  const canvas = pane.locator('.live-editor__canvas')
  const editor = page.locator(bodySelector)
  const content = editor.locator('.cm-content')
  const firstParagraph = editor.locator('.cm-line').filter({ hasText: paragraph }).first()
  const frame = page.locator('.note-outline-frame')
  const rail = page.getByRole('button', { name: '打开大纲', exact: true })
  const outline = page.getByRole('navigation', { name: '大纲', exact: true })
  const list = page.locator(listSelector)
  const ticks = frame.locator('.note-outline__tick')
  const activeTick = frame.locator('.note-outline__tick.is-active')
  const activeRow = list.locator('[aria-current="location"]')
  const pin = frame.locator('.note-outline__pin')
  const waitMode = (mode) => page.locator(`.note-outline-frame[data-mode="${mode}"]`).waitFor()
  const waitTooltip = async (control, text) => {
    await control.hover()
    await outline.getByRole('tooltip').filter({ hasText: text }).waitFor()
  }
  const assertPanelIcon = async (slashed) => {
    const icon = pin.locator('svg')
    await icon.locator('rect').waitFor()
    assert.deepEqual(
      await icon.evaluate((el) => {
        const { width, height } = el.getBoundingClientRect()
        return { width, height, fill: getComputedStyle(el.querySelector('rect')).fill }
      }),
      { width: 16, height: 16, fill: 'none' }
    )
    assert.equal(await icon.locator('path[d="M15 5v14"]').count(), 1)
    assert.equal(await icon.locator('path[d="M3 3l18 18"]').count(), slashed ? 1 : 0)
  }
  const assertHeaderLayout = async () => {
    const layout = await outline.locator('.note-outline__header').evaluate((header) => {
      const bounds = header.getBoundingClientRect()
      const style = getComputedStyle(header)
      const title = header.querySelector('.note-outline__title').getBoundingClientRect()
      const pin = header.querySelector('.note-outline__pin').getBoundingClientRect()
      const fold = header.querySelector('.tn-outline-toggle').getBoundingClientRect()
      return {
        leftPadding: title.left - bounds.left,
        spacer: fold.left - title.right,
        gap: pin.left - fold.right,
        rightPadding: bounds.right - pin.right,
        divider: [style.borderBottomWidth, style.borderBottomStyle, style.borderBottomColor]
      }
    })
    assert.ok(layout.spacer > layout.gap, 'The title and controls belong on opposite ends')
    assert.equal(layout.leftPadding, 8)
    assert.equal(layout.rightPadding, 4)
    assert.equal(
      layout.gap,
      4,
      'Batch fold must be immediately to the left of the show/hide button'
    )
    assert.deepEqual(layout.divider, ['1px', 'solid', palette.border])
  }
  await app.evaluate(({ Menu }) => {
    // Use the real native menu action and IPC without depending on window focus.
    Menu.prototype.popup = function (options) {
      const item = this.items.find((candidate) => candidate.id === 'toggle-outline')
      globalThis.__outlineMenuLabel = item?.label ?? 'missing'
      item?.click()
      options.callback?.()
    }
  })
  const toggleFromMenu = async (label, mode) => {
    await app.evaluate(() => {
      globalThis.__outlineMenuLabel = null
    })
    await page.getByTestId('note-layout-menu').click()
    assert.equal(await waitFor(() => app.evaluate(() => globalThis.__outlineMenuLabel)), label)
    await waitMode(mode)
  }
  const scrollTop = (locator) => locator.evaluate((el) => el.scrollTop)
  const waitForScroll = (selector, before) =>
    page.waitForFunction(
      ({ selector, before }) => document.querySelector(selector).scrollTop > before,
      { selector, before }
    )
  const visible = (locator) => locator.waitFor({ state: 'visible' })
  const assertUnpainted = async (locator) => {
    assert.deepEqual(
      await locator.evaluate((el) => {
        const style = getComputedStyle(el)
        return [
          style.backgroundColor,
          style.backgroundImage,
          style.borderWidth,
          style.borderRadius,
          style.boxShadow
        ]
      }),
      ['rgba(0, 0, 0, 0)', 'none', '0px', '0px', 'none']
    )
  }
  const layout = async () => {
    const body = await editor.boundingBox()
    const text = await content.boundingBox()
    return {
      bodyX: body.x,
      bodyWidth: body.width,
      textX: text.x,
      textWidth: text.width,
      lineWidths: await firstParagraph.evaluate((line) => {
        const range = document.createRange()
        range.selectNodeContents(line)
        return Array.from(range.getClientRects(), ({ width }) => width)
      })
    }
  }

  await waitMode('rail')
  await visible(rail)
  assert.equal(await outline.isVisible(), false)
  await page.waitForFunction(
    (count) => document.querySelectorAll('.note-outline__tick').length === count,
    sections.length
  )
  assert.equal(await ticks.first().evaluate((tick) => tick.classList.contains('is-active')), true)
  const palette = await page.evaluate(() => {
    const swatch = document.createElement('span')
    document.body.append(swatch)
    const color = (token) => {
      swatch.style.color = `var(${token})`
      return getComputedStyle(swatch).color
    }
    const colors = {
      accent: color('--accent-strong'),
      success: color('--success'),
      muted: color('--muted'),
      border: color('--border')
    }
    swatch.remove()
    return colors
  })
  const tickColor = (tick) => tick.evaluate((el) => getComputedStyle(el, '::before').color)
  assert.notEqual(palette.accent, palette.success)
  assert.equal(await tickColor(activeTick), palette.accent)
  assert.equal(await tickColor(ticks.nth(1)), palette.muted)
  const tickWidths = await ticks.evaluateAll((marks) =>
    marks.slice(0, 3).map((mark) => parseFloat(getComputedStyle(mark, '::before').width))
  )
  assert.ok(tickWidths[0] > tickWidths[1] && tickWidths[1] > tickWidths[2])
  const collapsed = await layout()
  assert.ok(collapsed.bodyWidth >= 1084, `Wide test pane is only ${collapsed.bodyWidth}px`)
  assert.ok(collapsed.lineWidths.length > 1, 'The fixture paragraph must wrap')

  await toggleFromMenu('显示目录', 'pinned')
  assert.equal((await editor.boundingBox()).width, collapsed.bodyWidth - 224)
  await toggleFromMenu('隐藏目录', 'rail')
  assert.equal(await outline.isVisible(), false)
  await visible(rail)
  assert.deepEqual(await layout(), collapsed)

  await assertUnpainted(rail)
  assert.deepEqual(
    await rail.evaluate((el) => ({
      children: Array.from(el.children, (child) => child.className),
      before: getComputedStyle(el, '::before').content,
      after: getComputedStyle(el, '::after').content
    })),
    { children: ['note-outline__tick-viewport'], before: 'none', after: 'none' }
  )
  await editor.evaluate((el) => {
    el.scrollTop = 650
  })
  await page.waitForFunction(() => {
    const first = document.querySelector('.note-outline__tick')
    return first && !first.classList.contains('is-active')
  })
  await waitMode('rail')
  assert.equal(await tickColor(activeTick), palette.accent)
  await editor.evaluate((el) => {
    el.scrollTop = 0
  })
  await page.waitForFunction(() =>
    document.querySelector('.note-outline__tick')?.classList.contains('is-active')
  )

  await hoverRail(page)
  await outline.waitFor()
  const locateCurrent = outline.getByRole('button', { name: '大纲：定位到当前章节', exact: true })
  assert.equal(await locateCurrent.innerText(), '大纲')
  const hierarchy = await list.locator('li').evaluateAll((items) =>
    items.slice(0, 3).map((item) => {
      const guide = getComputedStyle(item, '::before')
      return {
        indent: parseFloat(getComputedStyle(item).paddingInlineStart),
        guideWidth: parseFloat(guide.inlineSize),
        guide: guide.backgroundImage
      }
    })
  )
  assert.deepEqual(
    hierarchy.map((row) => row.indent),
    [0, 16, 32]
  )
  assert.deepEqual(
    hierarchy.map((row) => row.guideWidth),
    [0, 16, 32]
  )
  assert.ok(hierarchy[2].guide.includes(palette.border), 'Use the Desk divider color for guides')
  await assertUnpainted(frame)
  await assertUnpainted(outline)
  await assertUnpainted(activeRow)
  assert.equal(await activeRow.evaluate((el) => getComputedStyle(el).color), palette.accent)
  const longEntry = outline.getByRole('button', { name: longHeading, exact: true })
  const longLabel = longEntry.locator('.note-outline__link-label')
  assert.equal(await longEntry.getAttribute('title'), longHeading)
  assert.equal(
    await longLabel.evaluate(
      (label) =>
        label.scrollWidth > label.clientWidth && getComputedStyle(label).textOverflow === 'ellipsis'
    ),
    true
  )
  assert.match(await canvas.evaluate((el) => getComputedStyle(el).maskImage), /^linear-gradient/)
  assert.deepEqual(await layout(), collapsed, 'Hover must preserve the body and its line wrapping')
  const floating = await outline.boundingBox()
  assert.ok(floating.x < collapsed.bodyX + collapsed.bodyWidth, 'The outline must overlay the body')
  const layerOnTop = await outline.evaluate((nav) => {
    const { left, top } = nav.getBoundingClientRect()
    return nav.contains(document.elementFromPoint(left + 15, top + 60))
  })
  assert.equal(layerOnTop, true)

  await page.waitForFunction(
    (selectors) =>
      selectors.every((selector) => {
        const el = document.querySelector(selector)
        return el && el.clientHeight > 0 && el.scrollHeight > el.clientHeight
      }),
    [bodySelector, listSelector]
  )
  await list.hover()
  const hoverListBefore = await scrollTop(list)
  const hoverBodyBefore = await scrollTop(editor)
  await page.mouse.wheel(0, 320)
  await waitForScroll(listSelector, hoverListBefore)
  const hoverWheel = (await scrollTop(list)) - hoverListBefore
  assert.equal(await scrollTop(editor), hoverBodyBefore)
  await editor.hover()
  await waitMode('rail')
  assert.deepEqual(await layout(), collapsed)

  // Keep the floating outline open through keyboard activation while testing
  // pointer hover on its controls.
  await rail.focus()
  await page.keyboard.press('Enter')
  await waitMode('floating')
  assert.equal(await pin.getAttribute('aria-label'), '显示大纲')
  await assertHeaderLayout()
  await assertPanelIcon(true)
  await assertUnpainted(pin)
  await waitTooltip(pin, '显示大纲')
  await assertUnpainted(pin)
  await pin.click()
  await waitMode('pinned')
  assert.equal(await pin.getAttribute('aria-pressed'), 'true')
  assert.equal(await pin.getAttribute('aria-label'), '隐藏大纲')
  await assertHeaderLayout()
  await assertPanelIcon(false)
  await page.mouse.move(1, 1)
  await assertUnpainted(pin)
  await waitTooltip(pin, '隐藏大纲')
  await assertUnpainted(pin)
  await waitTooltip(locateCurrent, '点击定位到当前章节')
  const pinned = await layout()
  assert.equal(collapsed.bodyWidth - pinned.bodyWidth, 224)
  assert.equal(pinned.textWidth, collapsed.textWidth)
  assert.deepEqual(pinned.lineWidths, collapsed.lineWidths, 'Pinning must not rewrap')
  assert.equal(collapsed.textX - pinned.textX, 112)
  assert.equal(await canvas.evaluate((el) => getComputedStyle(el).maskImage), 'none')
  await assertUnpainted(frame)
  await assertUnpainted(outline)

  const geometry = await page.evaluate(
    ([body, list]) => {
      const editor = document.querySelector(body)
      const scroller = document.querySelector(list)
      return {
        bodyScrollbar: getComputedStyle(editor).scrollbarWidth,
        bodyGutter: editor.offsetWidth - editor.clientWidth,
        outlineScrollbar: getComputedStyle(scroller).scrollbarWidth,
        outlineScrollbarSize: getComputedStyle(scroller, '::-webkit-scrollbar').width,
        outlineLeftBorder: getComputedStyle(scroller.closest('nav')).borderLeftWidth
      }
    },
    [bodySelector, listSelector]
  )
  assert.equal(geometry.bodyScrollbar, 'none')
  assert.equal(geometry.bodyGutter, 0)
  assert.equal(geometry.outlineScrollbar, 'auto')
  assert.equal(geometry.outlineScrollbarSize, '9px')
  assert.equal(geometry.outlineLeftBorder, '0px')

  const child = outline.getByRole('button', { name: '第 2 节', exact: true })
  const foldAll = outline.getByRole('button', { name: '折叠大纲', exact: true })
  assert.equal(await foldAll.getAttribute('title'), null, 'Use only the Desk tooltip')
  await waitTooltip(foldAll, '点击折叠')
  await foldAll.click()
  await child.waitFor({ state: 'hidden' })
  await page.mouse.move(1, 1)
  const expandAll = outline.getByRole('button', { name: '展开大纲', exact: true })
  await waitTooltip(expandAll, '点击展开')
  await expandAll.click()
  await visible(child)
  console.log('PASS outline tooltip and icon states: 显示大纲 / 隐藏大纲, 点击折叠 / 点击展开')

  await outline.getByRole('button', { name: '折叠 第 1 节', exact: true }).click()
  await child.waitFor({ state: 'hidden' })
  await outline.getByRole('button', { name: '展开 第 1 节', exact: true }).click()
  await visible(child)

  await editor.hover()
  const bodyBefore = await scrollTop(editor)
  const previousActive = await activeRow.innerText()
  await page.mouse.wheel(0, 650)
  await waitForScroll(bodySelector, bodyBefore)
  await page.waitForFunction(
    (previous) =>
      document.querySelector('.note-outline__list [aria-current]')?.textContent.trim() !== previous,
    previousActive
  )
  const bodyAfterWheel = await scrollTop(editor)
  const nextActive = await activeRow.innerText()
  assert.equal(await activeRow.evaluate((el) => getComputedStyle(el).color), palette.accent)
  const activeIndex = Number(nextActive.match(/第 (\d+) 节/)[1]) - 1
  assert.equal(
    await ticks.nth(activeIndex).evaluate((tick) => tick.classList.contains('is-active')),
    true
  )

  await list.hover()
  const outlineBefore = await scrollTop(list)
  await page.mouse.wheel(0, 320)
  await waitForScroll(listSelector, outlineBefore)
  const outlineAfterWheel = await scrollTop(list)
  assert.equal(await scrollTop(editor), bodyAfterWheel)
  assert.equal(await activeRow.innerText(), nextActive)

  // With the outline scrolled away from the active heading, change the body
  // position and ensure the pinned outline updates the highlight but never jumps.
  await editor.hover()
  await page.mouse.wheel(0, -650)
  await page.waitForFunction(
    (previous) =>
      document.querySelector('.note-outline__list [aria-current]')?.textContent.trim() !== previous,
    nextActive
  )
  const activeAfterBodyScroll = await activeRow.innerText()
  const pinnedAfterBodyScroll = await scrollTop(list)
  assert.equal(
    pinnedAfterBodyScroll,
    outlineAfterWheel,
    'Body scrolling must not move the pinned list'
  )

  await outline.getByRole('button', { name: '第 35 节', exact: true }).click()
  await page.waitForFunction(
    () =>
      document.querySelector('.note-outline__list [aria-current]')?.textContent.trim() ===
      '第 35 节'
  )
  assert.ok(
    (await scrollTop(editor)) > bodyAfterWheel,
    'Selecting an outline entry must scroll the body'
  )

  await editor.locator('.cm-content').focus()
  const bodyBeforePageDown = await scrollTop(editor)
  await page.keyboard.press('PageDown')
  await waitForScroll(bodySelector, bodyBeforePageDown)
  const bodyPageDown = (await scrollTop(editor)) - bodyBeforePageDown

  // Use a narrow viewport above the 500px content floor that causes horizontal scrolling.
  await resize(1120)
  await waitMode('rail')
  const narrowWidth = (await pane.boundingBox()).width
  assert.ok(narrowWidth < 1084, `Narrow test pane is ${narrowWidth}px`)
  assert.equal((await editor.boundingBox()).width, narrowWidth)
  await hoverRail(page)
  assert.equal(await pin.getAttribute('aria-disabled'), 'true')
  await editor.hover()
  await waitMode('rail')
  await rail.focus()
  await page.keyboard.press('Enter')
  await waitMode('floating')
  assert.equal((await editor.boundingBox()).width, narrowWidth)
  assert.equal(await pin.getAttribute('aria-disabled'), 'true')
  await page.keyboard.press('Escape')
  await waitMode('rail')
  assert.equal(await rail.evaluate((button) => document.activeElement === button), true)
  await resize(1640)
  await page.waitForFunction(
    (width) => document.querySelector('.live-editor').getBoundingClientRect().width === width,
    collapsed.bodyWidth
  )
  await waitMode('rail')
  await hoverRail(page)
  await page.waitForFunction(
    () => document.querySelector('.note-outline__pin')?.getAttribute('aria-disabled') === 'false'
  )
  await editor.hover()
  await waitMode('rail')
  assert.equal((await editor.boundingBox()).width, collapsed.bodyWidth)
  await toggleFromMenu('显示目录', 'pinned')
  await outline.getByRole('button', { name: '隐藏大纲', exact: true }).click()
  await waitMode('rail')
  assert.equal((await editor.boundingBox()).width, collapsed.bodyWidth)

  await page.getByTestId('view-toggle').click()
  await page.locator('.live-editor .cm-lp-source').waitFor()
  const sourceWidth = (await editor.boundingBox()).width
  const sourceBefore = await scrollTop(editor)
  await hoverRail(page)
  assert.equal((await editor.boundingBox()).width, sourceWidth)
  assert.equal(await pin.getAttribute('aria-disabled'), 'true')
  await outline.getByRole('button', { name: '第 55 节', exact: true }).click()
  await waitMode('rail')
  await waitForScroll(bodySelector, sourceBefore)
  assert.equal((await editor.boundingBox()).width, sourceWidth)
  console.log('PASS Desk outline: hover overlay, pin/unpin, scroll tracking and narrow fallback', {
    theme,
    accent: palette.accent,
    tickWidths,
    ...geometry,
    fullBodyWidth: collapsed.bodyWidth,
    hoverBodyWidth: collapsed.bodyWidth,
    pinnedBodyWidth: pinned.bodyWidth,
    pinnedTextShift: pinned.textX - collapsed.textX,
    narrowWidth,
    hoverWheel,
    bodyWheel: bodyAfterWheel - bodyBefore,
    outlineWheel: outlineAfterWheel - outlineBefore,
    bodyPageDown,
    activeChange: `${previousActive} → ${nextActive} → ${activeAfterBodyScroll}`,
    pinnedScrollTop: `${outlineAfterWheel} → ${pinnedAfterBodyScroll}`
  })
  await checkDenseOutline(page)
  await checkShortOutline(page)
  assert.deepEqual(errors, [])
} finally {
  await app?.close()
  fixture.cleanup()
}
