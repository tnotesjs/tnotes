import assert from 'node:assert/strict'
import { createFixture, launchDesk, openNote } from './e2e-lib.mjs'

const words = Array.from({ length: 24 }, (_, i) => `term-${i + 1}`)
const title = 'WordList layout'
const fixture = createFixture('word-list-layout', {
  notes: [
    { index: '0001', title, body: `## 章节\n\n<WordList :words="['${words.join("', '")}']" />\n` }
  ]
})
let app
try {
  app = await launchDesk(fixture)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1180, 720))
  const page = await app.firstWindow()
  await page.route('https://raw.githubusercontent.com/tnotesjs/en-words/**', (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'text/plain',
      body: Array.from({ length: 40 }, (_, i) => `Definition ${i + 1}`).join('\n\n')
    })
  )
  await openNote(page, { kbName: fixture.kbName, title })
  const widget = page.locator('.desk-word-list-root .tn-word-list')
  const list = widget.locator('.word-list-pane')
  const detail = widget.locator('.word-detail-scroll')
  await list.getByRole('link', { name: 'term-1', exact: true }).click()
  await detail.getByText('Definition 1', { exact: true }).waitFor()

  const row = list.locator('.selected')
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme)
    const { positions, inset, difference, oldDifference, borderDifference } = await row.evaluate(
      (element) => {
        const positions = [...element.parentElement.querySelectorAll('input')].map(
          (input) => input.getBoundingClientRect().left
        )
        const inset =
          element.querySelector('.index').getBoundingClientRect().left -
          element.getBoundingClientRect().left
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 1
        const context = canvas.getContext('2d')
        const style = getComputedStyle(element)
        const bg = style.getPropertyValue('--tn-c-bg').trim()
        function pixel(...colors) {
          context.clearRect(0, 0, 1, 1)
          for (const color of colors) {
            context.fillStyle = color
            context.fillRect(0, 0, 1, 1)
          }
          return context.getImageData(0, 0, 1, 1).data
        }
        const difference = (first, second) =>
          Math.max(...[0, 1, 2].map((i) => Math.abs(first[i] - second[i])))
        const selected = pixel(bg, style.backgroundColor)
        const border = getComputedStyle(element.querySelector('input')).borderTopColor
        return {
          positions,
          inset,
          difference: difference(pixel(bg), selected),
          oldDifference: difference(
            pixel(bg),
            pixel(bg, style.getPropertyValue('--tn-c-selection'))
          ),
          borderDifference: difference(selected, pixel(bg, style.backgroundColor, border))
        }
      }
    )
    assert.equal(positions.length, words.length)
    assert.ok(Math.max(...positions) - Math.min(...positions) < 0.5, 'checkboxes align')
    assert.ok(inset >= 8, 'selection leaves space before the number')
    assert.ok(difference >= 22 && difference < oldDifference, `softer selection in ${theme} mode`)
    assert.ok(borderDifference >= 40, `checkbox border stays distinct in ${theme} mode`)
  }

  const active = widget.locator('.is-scrolling')
  await active.waitFor({ state: 'detached' })
  const idleThumb = await list.evaluate((pane) => getComputedStyle(pane).scrollbarColor)
  assert.equal(idleThumb, 'rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)')
  for (const pane of [list, detail]) {
    await pane.hover()
    await page.mouse.wheel(0, 180)
    await widget
      .locator(`.${await pane.evaluate((node) => node.classList[0])}.is-scrolling`)
      .waitFor()
    assert.ok(await pane.evaluate((node) => node.scrollTop > 0), 'native scrolling works')
    assert.equal(await active.count(), 1, 'only the pane being scrolled shows a thumb')
    assert.notEqual(await pane.evaluate((node) => getComputedStyle(node).scrollbarColor), idleThumb)
    await active.waitFor({ state: 'detached' })
  }
  assert.equal(await detail.evaluate((pane) => getComputedStyle(pane).scrollbarColor), idleThumb)
  console.log(
    '✓ WordList: aligned checkboxes, selection in both themes, and independently fading scroll thumbs'
  )
} finally {
  await app?.close()
  fixture.cleanup()
}
