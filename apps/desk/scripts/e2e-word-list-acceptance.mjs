import assert from 'node:assert/strict'
import { launchDesk, openNote } from './e2e-lib.mjs'
import {
  acceptanceNotes,
  clipboardSamples,
  createWordListAcceptanceFixture,
  expectedClipboard,
  routeAcceptanceWords
} from './word-list-acceptance-fixture.mjs'

const fixture = createWordListAcceptanceFixture()
let app
try {
  app = await launchDesk(fixture)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1320, 840))
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  await routeAcceptanceWords(page, { mockRealWords: true })
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value) => (globalThis.wordListAcceptanceClipboard = value) }
    })
  })
  await openNote(page, { kbName: fixture.kbName, title: acceptanceNotes[0].title })

  const widget = (index = 0) => page.locator('.tn-word-list:visible').nth(index)
  const list = (card = widget()) => card.locator('.word-list-pane')
  const toolbar = (card = widget()) => card.locator('.word-detail-tools')
  const heading = (card = widget()) => card.locator('.word-detail-title')
  const scroll = (card = widget()) => card.locator('.word-detail-scroll')
  const copy = (card = widget()) => card.locator('.word-detail-copy')
  const action = (name, card = widget()) =>
    name === '复制词条 Markdown'
      ? copy(card)
      : toolbar(card).getByRole('button', { name, exact: true })
  const flipSlot = (name) => action(name).locator('..')
  const flipOpacity = (name) =>
    flipSlot(name).evaluate((element) => getComputedStyle(element).opacity)
  async function expectCopyOpacity(value) {
    await page.waitForFunction(
      (value) => {
        const button = [...document.querySelectorAll('.word-detail-copy')].find(
          (element) => element.getClientRects().length
        )
        return button && getComputedStyle(button).opacity === value
      },
      value,
      { timeout: 5000 }
    )
  }

  async function hoverCopy() {
    await copy().scrollIntoViewIfNeeded()
    await scroll().hover({ position: { x: 24, y: 20 } })
    await expectCopyOpacity('1')
    const bounds = await copy().boundingBox()
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await page.locator('.word-detail-copy:hover').waitFor({ timeout: 5000 })
  }
  const selection = (card = widget()) => list(card).locator('li.selected .index').textContent()
  const passed = (number) => console.log(`✓ ${acceptanceNotes[number - 1].title}`)

  async function pickNote(title) {
    await page.locator('.toc-row', { hasText: title }).first().locator('.node-label').click()
    await page
      .locator('.live-editor:visible .note-title-button')
      .filter({ hasText: title })
      .waitFor()
  }

  async function openCase(number) {
    await pickNote(acceptanceNotes[number - 1].title)
    await list().waitFor()
  }

  async function word(index = 0, card = widget()) {
    await list(card).getByRole('link').nth(index).click()
    await scroll(card).locator('.wordCardContent').waitFor()
  }

  async function drag(card, leftWidth, { release = true } = {}) {
    const handle = card.locator('.word-list-splitter')
    await handle.scrollIntoViewIfNeeded()
    const pane = await list(card).boundingBox()
    const divider = await handle.boundingBox()
    const position = { x: divider.width / 2, y: Math.min(42, divider.height / 2) }
    await handle.hover({ position })
    const readyDivider = await handle.boundingBox()
    const x = readyDivider.x + position.x
    const y = readyDivider.y + position.y
    await page.mouse.down()
    await page.mouse.move(x - pane.width + leftWidth, y, { steps: 12 })
    if (release) await page.mouse.up()
    return { x, y, width: pane.width }
  }

  async function collapse(card = widget()) {
    await drag(card, 72)
    assert.equal(await list(card).isVisible(), false)
  }

  async function setWidth(width, card = widget()) {
    await card.evaluate((element, width) => (element.style.width = `${width}px`), width)
  }

  await word()
  const top = (await toolbar().boundingBox()).y
  const copyBounds = await copy().boundingBox()
  const closeBounds = await action('关闭详情').boundingBox()
  assert.ok(
    Math.abs(copyBounds.x + copyBounds.width - closeBounds.x - closeBounds.width) < 1,
    'Copy is right-aligned with Close'
  )
  assert.equal(await toolbar().locator('.word-detail-copy').count(), 0)
  assert.equal(await scroll().locator('.word-detail-copy').count(), 0)
  await scroll().evaluate((element) => (element.scrollTop = 180))
  assert.ok(await scroll().evaluate((element) => element.scrollTop > 0))
  assert.equal(
    (await toolbar().boundingBox()).y,
    top,
    'the header does not scroll with definitions'
  )
  assert.equal(
    (await copy().boundingBox()).y,
    copyBounds.y,
    'floating Copy stays anchored to the detail'
  )
  for (const name of ['在 GitHub 打开', '关闭详情']) {
    assert.ok(await action(name).isVisible(), name)
  }
  await list().hover()
  await expectCopyOpacity('0')
  await toolbar().hover()
  await expectCopyOpacity('0')
  await hoverCopy()
  assert.equal(
    await copy().evaluate((element) => {
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      context.fillStyle = getComputedStyle(element).backgroundColor
      context.fillRect(0, 0, 1, 1)
      return context.getImageData(0, 0, 1, 1).data[3]
    }),
    255,
    'Copy background stays opaque over the image when hovered'
  )
  await toolbar().hover()
  await expectCopyOpacity('0')
  await widget().evaluate((element) => (element.closest('.cm-scroller').scrollTop += 65))
  assert.ok((await toolbar().boundingBox()).y < top, 'the card scrolls with the note')
  passed(1)

  await openCase(2)
  await word()
  await widget().locator('.word-list-splitter').scrollIntoViewIfNeeded()
  const scrollStart = await list().evaluate((element) => {
    element.scrollTop = 100
    return element.scrollTop
  })
  assert.ok(scrollStart > 0)
  const tryDrag = await drag(widget(), 72, { release: false })
  await widget().getByText('松手收起词表', { exact: true }).waitFor()
  assert.ok(await list().isVisible(), 'drag preview is not yet a collapse')
  await page.mouse.move(tryDrag.x, tryDrag.y, { steps: 8 })
  await widget().getByText('松手收起词表', { exact: true }).waitFor({ state: 'hidden' })
  await page.mouse.up()
  assert.ok(await list().isVisible(), 'releasing on the other side of the threshold keeps the list')
  await collapse()
  const cardWidth = await widget().boundingBox()
  const detailWidth = await widget().locator('.word-detail-pane').boundingBox()
  assert.ok(cardWidth.width - detailWidth.width < 36, 'details fill the card after collapse')
  await action('展开词表').click()
  assert.ok(Math.abs((await list().boundingBox()).width - tryDrag.width) < 1)
  assert.equal(await list().evaluate((element) => element.scrollTop), scrollStart)
  passed(2)

  await openCase(3)
  await word()
  assert.equal(await action('上一词').isDisabled(), false)
  await page.mouse.move(0, 0)
  assert.equal(await flipOpacity('下一词'), '0', 'the flip button is hidden at rest')
  const nextAtRest = await action('下一词').boundingBox()
  await toolbar().hover()
  assert.equal(
    await flipOpacity('下一词'),
    '1',
    'hovering anywhere in the header reveals the buttons'
  )
  for (const [name, text] of [
    ['上一词', '上一词（← 或 ↑）'],
    ['下一词', '下一词（→ 或 ↓）'],
    ['上一词', '上一词（← 或 ↑）']
  ]) {
    await flipSlot(name).hover()
    const hint = flipSlot(name).locator('.word-list-hint')
    await hint.waitFor()
    assert.equal(await hint.textContent(), text)
  }
  assert.equal(await action('上一词').getAttribute('aria-keyshortcuts'), 'ArrowLeft ArrowUp')
  assert.equal(await action('下一词').getAttribute('aria-keyshortcuts'), 'ArrowRight ArrowDown')
  await heading().hover()
  const headingHint = heading().locator('..').locator('.word-list-hint')
  await headingHint.waitFor()
  assert.equal(await headingHint.textContent(), '点击词名或按空格：勾选或取消勾选')
  assert.equal(
    await heading().evaluate((element) => getComputedStyle(element).backgroundColor),
    'rgba(0, 0, 0, 0)',
    'hovering the title does not highlight its background'
  )
  await action('上一词').click()
  assert.equal(await selection(), '3.', 'previous wraps from the first row to the last')
  await action('下一词').click()
  assert.equal(await selection(), '1.', 'next wraps from the last row to the first')
  for (const [index, title] of [
    ['2.', 'have'],
    ['3.', 'to']
  ]) {
    await action('下一词').click()
    assert.equal(await selection(), index)
    assert.equal(await heading().textContent(), title)
    assert.deepEqual(
      await action('下一词').boundingBox(),
      nextAtRest,
      'the button stays in its slot'
    )
  }
  assert.equal(await action('下一词').isDisabled(), false)
  await action('上一词').click()
  assert.equal(await selection(), '2.')
  await page.mouse.move(0, 0)
  await action('上一词').focus()
  await page.keyboard.press('Tab')
  assert.ok(await heading().evaluate((element) => element.matches(':focus-visible')))
  assert.equal(await flipOpacity('下一词'), '1', 'keyboard focus also reveals the buttons')
  passed(3)

  await openCase(4)
  await word(1)
  await collapse()
  await setWidth(108)
  const focusWidth = await widget().boundingBox()
  assert.ok(focusWidth.width <= 108)
  await scroll().click({ position: { x: 8, y: 8 } })
  await page.keyboard.press('ArrowDown')
  assert.equal(await heading().textContent(), 'review-tall')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await heading().textContent(), 'review-medium')
  await setWidth(540)
  await action('展开词表').click()
  assert.ok(await list().isVisible())
  assert.equal(await selection(), '2.')
  passed(4)

  await openCase(5)
  await word()
  const centerDelta = (card) =>
    toolbar(card).evaluate((bar) => {
      const center = bar.querySelector('.word-detail-title').getBoundingClientRect()
      const frame = bar.getBoundingClientRect()
      return center.x + center.width / 2 - (frame.x + frame.width / 2)
    })
  assert.equal(await action('展开词表').count(), 0)
  assert.ok(Math.abs(await centerDelta(widget())) < 1)
  await collapse()
  assert.ok(
    (await action('展开词表').boundingBox()).x < (await action('在 GitHub 打开').boundingBox()).x
  )
  assert.equal(await action('展开词表').getAttribute('title'), '展开词表')
  assert.ok(Math.abs(await centerDelta(widget())) < 1)
  await action('展开词表').click()
  assert.equal(await action('展开词表').count(), 0)
  passed(5)

  await openCase(6)
  const copied = []
  for (const [index, sample] of ['those', 'blotch'].entries()) {
    await word(index)
    assert.equal(await scroll().locator('img').count(), index + 1)
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.word-detail-scroll img')].every(
        (img) => img.complete && img.naturalWidth
      )
    )
    if (index === 0) {
      await copy().focus()
      await page.keyboard.press('Space')
      assert.equal(
        await list().getByRole('checkbox', { name: sample, exact: true }).isChecked(),
        false
      )
    } else {
      await hoverCopy()
      await copy().click()
    }
    const markdown = await page.evaluate(() => globalThis.wordListAcceptanceClipboard)
    assert.equal(markdown, expectedClipboard[sample])
    assert.equal(markdown.split('\n').length, clipboardSamples[sample].split('\n').length)
    copied.push(markdown)
  }
  await pickNote('06 粘贴区（辅助）')
  const editor = page.locator('.live-editor:visible .cm-content')
  await editor.click()
  await editor.press('Control+End')
  await page.keyboard.insertText(`\n\n${copied.join('\n\n')}`)
  const pasted = await editor.evaluate((element) => element.textContent)
  assert.ok(pasted.includes('those') && pasted.includes('blotch'))
  passed(6)

  await openCase(7)
  await word()
  const colors = []
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme)
    const { selected, base, checkbox, edge } = await list()
      .locator('.selected')
      .evaluate((row) => {
        const checkbox = getComputedStyle(row.querySelector('input')).borderTopColor
        return {
          selected: getComputedStyle(row).backgroundColor,
          base: getComputedStyle(row).getPropertyValue('--tn-c-selection').trim(),
          checkbox,
          edge: getComputedStyle(row).getPropertyValue('--tn-c-task-check-border').trim()
        }
      })
    assert.notEqual(selected, base, 'the selected fill is softened')
    assert.notEqual(checkbox, edge, 'the selected row has a reinforced checkbox border')
    colors.push(selected)
  }
  assert.notEqual(colors[0], colors[1])
  passed(7)

  await openCase(8)
  await word()
  assert.equal(
    await action('关闭详情').locator('svg path').getAttribute('d'),
    'M6 6l12 12M18 6 6 18'
  )
  await action('关闭详情').click()
  assert.ok(await list().isVisible())
  assert.equal(await toolbar().count(), 0)
  passed(8)

  await openCase(9)
  await word()
  assert.equal(await heading().textContent(), 'those')
  assert.equal(await scroll().locator('.word-detail-title').count(), 0)
  assert.equal(await scroll().locator('.wordCardContent > :first-child img').count(), 1)
  assert.ok(await action('上一词').isVisible())
  assert.ok(await action('下一词').isVisible())
  passed(9)

  await openCase(10)
  await word(1)
  await collapse()
  for (const [width, shown] of [
    [300, ['上一词', '下一词', '展开词表', '在 GitHub 打开', '复制词条 Markdown']],
    [290, ['展开词表', '在 GitHub 打开', '复制词条 Markdown']],
    [238, ['在 GitHub 打开', '复制词条 Markdown']],
    [190, ['复制词条 Markdown']],
    [130, []]
  ]) {
    // At 300px the outer padding still leaves enough room for both flip buttons.
    await setWidth(width)
    for (const name of ['上一词', '下一词', '展开词表', '在 GitHub 打开', '复制词条 Markdown']) {
      assert.equal(await action(name).isVisible(), shown.includes(name), `${width}px: ${name}`)
    }
    assert.ok(await action('关闭详情').isVisible())
  }
  await setWidth(104)
  assert.equal(await toolbar().getByRole('button').count(), 1)
  await scroll().click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ArrowUp')
  assert.equal(await heading().textContent(), 'review-short')
  await page.keyboard.press('ArrowRight')
  assert.equal(await heading().textContent(), 'review-medium')
  await action('关闭详情').click()
  assert.equal(await toolbar().count(), 0)
  passed(10)

  const metrics = (pane) =>
    pane.evaluate((element) => ({ height: element.clientHeight, content: element.scrollHeight }))
  const firstTwentyFit = (pane) =>
    pane.evaluate(
      (element) =>
        Math.abs(
          element.children[19].getBoundingClientRect().bottom -
            element.getBoundingClientRect().bottom
        ) < 1
    )
  await openCase(11)
  const original = await metrics(list())
  assert.equal(original.height, original.content)
  assert.ok(await firstTwentyFit(list()))
  await word()
  assert.deepEqual(await metrics(list()), original)
  assert.ok(await firstTwentyFit(list()))
  await action('关闭详情').click()
  assert.deepEqual(await metrics(list()), original)
  passed(11)

  await openCase(12)
  const shortHeight = (await metrics(list())).height
  await word()
  assert.equal((await metrics(list())).height, shortHeight)
  assert.deepEqual(await metrics(list()), { height: shortHeight, content: shortHeight })
  const shortBody = await metrics(scroll())
  assert.equal(shortBody.height, shortBody.content)
  await word(1)
  const mediumHeight = (await metrics(list())).height
  assert.ok(mediumHeight > shortHeight * 2 && mediumHeight < original.height)
  await word(2)
  assert.deepEqual(await metrics(list()), original)
  const longBody = await metrics(scroll())
  assert.ok(longBody.content > longBody.height)
  const hundred = list(widget(1))
  const longList = await metrics(hundred)
  assert.equal(longList.height, original.height)
  assert.ok(longList.content > longList.height)
  assert.ok(await firstTwentyFit(hundred))
  const activeRowIsVisible = (pane) =>
    pane.evaluate((element) => {
      const row = element.querySelector('.selected').getBoundingClientRect()
      const viewport = element.getBoundingClientRect()
      return row.top >= viewport.top - 1 && row.bottom <= viewport.bottom + 1
    })
  await word(19, widget(1))
  await page.keyboard.press('ArrowRight')
  assert.equal(await selection(widget(1)), '21.')
  assert.ok(await activeRowIsVisible(hundred), 'switching keeps the next row in view')
  assert.equal(
    await hundred.evaluate((element) => {
      element.scrollTop = element.scrollHeight
      return (
        Math.abs(
          element.lastElementChild.getBoundingClientRect().bottom -
            element.getBoundingClientRect().bottom
        ) < 1
      )
    }),
    true
  )
  await word(99, widget(1))
  const noteTop = await hundred.evaluate((element) => element.closest('.cm-scroller').scrollTop)
  await page.keyboard.press('ArrowRight')
  assert.equal(await selection(widget(1)), '1.')
  assert.equal(await hundred.evaluate((element) => element.scrollTop), 0)
  assert.ok(await activeRowIsVisible(hundred), 'wrapping to the first word reveals it')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await selection(widget(1)), '100.')
  assert.ok(await activeRowIsVisible(hundred), 'wrapping to the last word reveals it')
  assert.equal(
    await hundred.evaluate((element) => element.closest('.cm-scroller').scrollTop),
    noteTop,
    'switching scrolls the word list, not the note'
  )
  passed(12)

  await openCase(13)
  await word(1)
  await word(1, widget(1))
  await scroll().click({ position: { x: 8, y: 8 } })
  await page.keyboard.press('ArrowLeft')
  assert.equal(await selection(), '1.')
  assert.equal(await selection(widget(1)), '2.')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  assert.equal(await selection(), '3.')
  await scroll(widget(1)).click({ position: { x: 8, y: 8 } })
  await page.keyboard.press('ArrowUp')
  assert.equal(await selection(widget(1)), '1.')
  assert.equal(await selection(), '3.')
  const firstCheck = list().getByRole('checkbox', { name: 'review-003', exact: true })
  const secondCheck = list(widget(1)).getByRole('checkbox', { name: 'review-004', exact: true })
  await scroll().click({ position: { x: 8, y: 8 } })
  await page.keyboard.press('Space')
  assert.equal(await firstCheck.isChecked(), true)
  assert.equal(await secondCheck.isChecked(), false)
  assert.equal(await toolbar().getByRole('status').textContent(), '已勾选')
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme)
    const [actual, expected] = await heading().evaluate((element) => {
      const sample = document.createElement('span')
      sample.style.color = 'var(--tn-c-success)'
      element.append(sample)
      const expected = getComputedStyle(sample).color
      sample.remove()
      return [getComputedStyle(element).color, expected]
    })
    assert.equal(actual, expected, `the checked title uses the theme’s green in ${theme} mode`)
  }
  await firstCheck.focus()
  await page.keyboard.press('Space')
  assert.equal(await firstCheck.isChecked(), false, 'native checkbox Space is handled only once')
  assert.equal(await toolbar().getByRole('status').textContent(), '未勾选')
  assert.equal(await heading().getAttribute('aria-pressed'), 'false')
  await heading().click()
  assert.equal(await firstCheck.isChecked(), true)
  assert.equal(await heading().getAttribute('aria-pressed'), 'true')
  assert.equal(await selection(), '3.')
  await heading().press('Space')
  assert.equal(await firstCheck.isChecked(), false, 'the focused title button also toggles once')
  await page
    .getByText('两组各点中间一词，分别按方向键或空格。最后点本行正文，再试方向键。', {
      exact: true
    })
    .click()
  assert.equal(
    await page.evaluate(() => Boolean(document.activeElement.closest('.tn-word-list'))),
    false
  )
  await page.keyboard.press('ArrowRight')
  assert.equal(await selection(widget(1)), '1.')
  assert.equal(await selection(), '3.')
  passed(13)
} finally {
  await app?.close()
  fixture.cleanup()
}
