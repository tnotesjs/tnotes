// Exercises a fresh static build in isolated Chrome contexts, without editing a real KB.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildSite, previewSite } from '@tnotesjs/ssg'
import { chromium } from 'playwright-core'
import { createFixture } from './e2e-lib.mjs'

const volumeOne = 'COCA20000 词汇（1–5000）'
const preface = '这段前言用来确认搜索摘要不会一直显示开头。'.repeat(10)
const notes = Array.from({ length: 24 }, (_, i) => {
  const number = i + 1
  const title =
    {
      12: volumeOne,
      13: 'COCA20000 词汇（5001–10000）',
      18: '学习资料'
    }[number] ?? `测试文档 ${number}`
  const detail =
    number === 18
      ? '关联条目 Git-Notes 0027，附有使用说明。'
      : number === 13
        ? '本册接续笔记 0012。'
        : '本文包含可独立检索的练习内容。'
  return {
    index: String(number).padStart(4, '0'),
    title,
    body: `## 导读\n\n${preface}\n\n${detail}\n\n## 附录\n\nmoretestresults\n`
  }
})
const fixture = createFixture('ssg-search', { notes })
writeFileSync(
  join(fixture.kb, 'tnotes.json'),
  JSON.stringify({ title: '搜索验收', discussions: false })
)

let server
let browser
try {
  await buildSite(fixture.kb)
  server = await previewSite(fixture.kb, { port: 0 })
  const url = `http://127.0.0.1:${server.httpServer.address().port}/notes/18`
  browser = await chromium.launch({ channel: 'chrome' })
  const viewport = { width: 1280, height: 720 }
  const desktop = await browser.newPage({ viewport, colorScheme: 'light' })
  await desktop.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
  })
  const errors = []
  const observeErrors = (page) => {
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (/hydration.*mismatch/i.test(message.text())) errors.push(message.text())
    })
  }
  observeErrors(desktop)
  let fetches = 0
  await desktop.route('**/search-index.json', (route) =>
    ++fetches === 1 ? route.fulfill({ status: 503, body: 'Retry fixture' }) : route.continue()
  )

  const controls = (page) => {
    const dialog = page.getByRole('dialog', { name: '搜索笔记' })
    return {
      dialog,
      trigger: page.getByRole('button', { name: '搜索', exact: true }),
      input: dialog.getByRole('combobox', { name: '搜索笔记' }),
      results: dialog.locator('.tn-search-results')
    }
  }
  const focusIsOn = (el) => el.evaluate((node) => node === document.activeElement)
  const scrollOffset = (el) => el.evaluate((node) => node.scrollTop)
  const assertQuietInput = async (input) => {
    const style = await input.evaluate((el) => {
      const inputStyle = getComputedStyle(el)
      const placeholder = getComputedStyle(el, '::placeholder')
      const field = getComputedStyle(el.parentElement)
      return {
        inputColor: inputStyle.color,
        inputWeight: Number(inputStyle.fontWeight),
        inputBorder: inputStyle.borderTopWidth,
        inputOutline: inputStyle.outlineWidth,
        placeholderColor: placeholder.color,
        placeholderWeight: Number(placeholder.fontWeight),
        placeholderOpacity: Number(placeholder.opacity),
        fieldBorder: field.borderTopWidth,
        fieldShadow: field.boxShadow
      }
    })
    assert.equal(style.inputBorder, '0px')
    assert.equal(style.inputOutline, '0px')
    assert.equal(style.fieldBorder, '0px')
    assert.equal(style.fieldShadow, 'none')
    assert.notEqual(style.placeholderColor, style.inputColor)
    assert.ok(style.placeholderWeight < style.inputWeight)
    assert.ok(style.placeholderOpacity > 0 && style.placeholderOpacity < 1)
    return style.placeholderColor
  }
  const assertFrosted = async (dialog) => {
    const { backgroundColor, backdropFilter, borderTopWidth, borderTopLeftRadius, boxShadow } =
      await dialog.evaluate((el) => {
        const style = getComputedStyle(el)
        return {
          backgroundColor: style.backgroundColor,
          backdropFilter: style.backdropFilter,
          borderTopWidth: style.borderTopWidth,
          borderTopLeftRadius: style.borderTopLeftRadius,
          boxShadow: style.boxShadow
        }
      })
    assert.match(backgroundColor, /\/ 0\.86\)$/)
    assert.match(backdropFilter, /blur\(16px\)/)
    assert.equal(borderTopWidth, '1px')
    assert.equal(borderTopLeftRadius, '14px')
    assert.notEqual(boxShadow, 'none')
    return backgroundColor
  }

  await desktop.goto(url)
  const sidebar = desktop.getByRole('complementary', { name: '笔记目录' })
  const filter = sidebar.getByRole('textbox', { name: '筛选目录' })
  await filter.fill('0012')
  await sidebar.getByRole('link', { name: new RegExp(volumeOne) }).waitFor()
  assert.equal(await sidebar.getByRole('link', { name: /学习资料/ }).count(), 0)
  assert.equal(fetches, 0)

  const { dialog, trigger, input, results } = controls(desktop)
  const magnifier = trigger.locator('svg')
  assert.equal(await magnifier.getAttribute('viewBox'), '0 0 24 24')
  assert.equal(await magnifier.locator('path').getAttribute('fill'), 'none')
  await trigger.click()
  await input.waitFor()
  assert.equal(await focusIsOn(input), true)
  const lightBackground = await assertFrosted(dialog)
  await dialog.getByRole('alert').getByRole('button', { name: '重试' }).click()
  await dialog.getByText('例如输入 0012，或搜索一段正文。', { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('button').count(), 0)
  assert.equal(await focusIsOn(input), true)
  assert.equal(fetches, 2)
  const lightPlaceholder = await assertQuietInput(input)

  await input.fill('moretestresults')
  const options = dialog.getByRole('option')
  await options.nth(19).waitFor()
  assert.equal(await options.count(), 20)
  assert.equal(await dialog.locator(':scope > .tn-search-header + ul.tn-search-results').count(), 1)
  assert.equal(
    await dialog
      .locator('.tn-search-header')
      .evaluate((el) => getComputedStyle(el).borderBottomWidth),
    '0px'
  )
  const inputAtTop = await input.boundingBox()
  await input.press('ArrowUp')
  assert.equal(await options.last().getAttribute('aria-selected'), 'true')
  assert.ok((await scrollOffset(results)) > 0)
  assert.deepEqual(await input.boundingBox(), inputAtTop)
  assert.equal(await scrollOffset(dialog), 0)
  assert.equal(await desktop.evaluate(() => window.scrollY), 0)

  // Changing the query resets the result viewport and shows the actual body context.
  await input.fill('0027')
  const bodyHit = options.filter({ hasText: '学习资料' })
  assert.equal(await bodyHit.locator('small mark').innerText(), '0027')
  assert.match(await bodyHit.locator('small').innerText(), /关联条目 Git Notes 0027/)
  assert.equal(await scrollOffset(results), 0)

  await input.fill('0012')
  assert.match(await options.first().innerText(), /0012[\s\S]*题号精确匹配/)
  await options.filter({ hasText: 'COCA20000 词汇（5001–10000）' }).waitFor()
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await input.dispatchEvent('keydown', { key: 'Escape', isComposing: true })
  assert.equal(await dialog.isVisible(), true)
  assert.equal(desktop.url(), url)

  await input.fill('COCA2')
  assert.equal(await options.first().locator('strong mark').innerText(), 'COCA20000')
  assert.match(await options.first().innerText(), /标题匹配/)
  if (process.env.SSG_SEARCH_SCREENSHOT) {
    await desktop.screenshot({ path: process.env.SSG_SEARCH_SCREENSHOT })
  }
  await input.press('Tab')
  assert.equal(await focusIsOn(input), true)
  await desktop.locator('.tn-search-mask').click({ position: { x: 4, y: 4 } })
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await focusIsOn(trigger), true)
  assert.equal(await filter.inputValue(), '0012')
  assert.equal(await trigger.getAttribute('aria-keyshortcuts'), 'Meta+J Meta+K')
  await filter.focus()
  await desktop.keyboard.press('Meta+j')
  await input.waitFor()
  assert.equal(await focusIsOn(input), true)
  assert.equal(await input.inputValue(), 'COCA2')
  await input.press('ArrowDown')
  const activeResult = await input.getAttribute('aria-activedescendant')
  await desktop.keyboard.press('Meta+k')
  assert.equal(await input.getAttribute('aria-activedescendant'), activeResult)
  assert.equal(await input.inputValue(), 'COCA2')
  assert.equal(fetches, 2)
  await input.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await focusIsOn(filter), true)
  for (const modifiers of [
    {},
    { ctrlKey: true },
    { metaKey: true, ctrlKey: true },
    { metaKey: true, shiftKey: true },
    { metaKey: true, altKey: true },
    { metaKey: true, isComposing: true }
  ]) {
    const notHandled = await desktop.evaluate((modifiers) => {
      return window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'j', cancelable: true, ...modifiers })
      )
    }, modifiers)
    assert.ok(notHandled)
    assert.equal(await dialog.isVisible(), false)
  }
  await desktop.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, repeat: true }))
  })
  assert.equal(await dialog.isVisible(), false)
  await trigger.focus()
  await desktop.keyboard.press('Meta+k')
  await input.waitFor()
  await input.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await focusIsOn(trigger), true)
  console.log(
    'PASS SSG search: borderless fixed input, plain result list, snippets, IME, dismissal, and sidebar filter'
  )

  for (const platform of ['Win32', 'Linux x86_64']) {
    const controlPage = await browser.newPage({ viewport })
    observeErrors(controlPage)
    await controlPage.addInitScript((platform) => {
      Object.defineProperty(navigator, 'platform', { get: () => platform })
    }, platform)
    await controlPage.goto(url)
    const keyboard = controls(controlPage)
    await controlPage
      .locator('.tn-site-search-button[aria-keyshortcuts="Control+J Control+K"]')
      .waitFor()
    for (const key of ['j', 'k']) {
      await controlPage.keyboard.press(`Control+${key}`)
      await keyboard.input.waitFor()
      assert.equal(await focusIsOn(keyboard.input), true)
      await keyboard.input.press('Escape')
      await keyboard.dialog.waitFor({ state: 'hidden' })
    }
    const detachedAfterUnmount = await controlPage.evaluate(() => {
      document.getElementById('app').__vue_app__.unmount()
      return window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, cancelable: true })
      )
    })
    assert.ok(detachedAfterUnmount)
    await controlPage.close()
  }
  console.log('PASS SSG search: Command and Ctrl J/K, no repeat while open, and listener cleanup')

  const mobile = await browser.newPage({
    viewport: { width: 360, height: 720 },
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark'
  })
  observeErrors(mobile)
  // Simulate a keyboard reducing and shifting only the visual viewport.
  await mobile.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'iPad' })
    const keyboardViewport = Object.assign(new EventTarget(), { height: 720, offsetTop: 0 })
    Object.defineProperty(window, 'visualViewport', { value: keyboardViewport })
  })
  await mobile.goto(url)
  const phone = controls(mobile)
  await phone.trigger.click()
  await phone.dialog.getByText('例如输入 0012，或搜索一段正文。', { exact: true }).waitFor()
  assert.notEqual(await assertFrosted(phone.dialog), lightBackground)
  assert.notEqual(await assertQuietInput(phone.input), lightPlaceholder)
  await phone.input.fill('moretestresults')
  await mobile.evaluate(() => {
    Object.assign(visualViewport, { height: 320, offsetTop: 76 })
    visualViewport.dispatchEvent(new Event('resize'))
  })
  const phoneDialog = await phone.dialog.boundingBox()
  const phoneInput = await phone.input.boundingBox()
  assert.ok(phoneDialog.x >= 0 && phoneDialog.x + phoneDialog.width <= 360)
  assert.ok(phoneDialog.y >= 76 && phoneDialog.y + phoneDialog.height <= 396)
  assert.ok(phoneInput.y + phoneInput.height <= 396)
  await phone.input.press('ArrowUp')
  assert.ok((await scrollOffset(phone.results)) > 0)
  assert.deepEqual(await phone.input.boundingBox(), phoneInput)
  assert.equal(await phone.dialog.getByRole('button').count(), 0)
  await phone.input.press('Escape')
  await phone.dialog.waitFor({ state: 'hidden' })
  const drawer = mobile.getByRole('dialog', { name: '笔记目录' })
  await mobile.locator('.tn-site-drawer-button').click()
  await drawer.waitFor()
  await mobile.keyboard.press('Meta+j')
  await phone.input.waitFor()
  await drawer.waitFor({ state: 'hidden' })
  await phone.input.press('Escape')
  await phone.dialog.waitFor({ state: 'hidden' })
  assert.equal(await mobile.evaluate(() => document.body.style.overflow), '')
  assert.deepEqual(errors, [])
  console.log(
    'PASS SSG search: frosted light/dark panels, muted placeholder, and 360×320 visual viewport'
  )
} finally {
  await browser?.close()
  await server?.close()
  fixture.cleanup()
}
