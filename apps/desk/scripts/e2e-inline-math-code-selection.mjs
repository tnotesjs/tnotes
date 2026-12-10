// Run after a Desk build. DESK_E2E_OUT_DIR may point to an isolated build output.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { _electron } from 'playwright-core'

import { createFixture, deskDir, launchDesk, openNote, waitFor } from './e2e-lib.mjs'

const title = 'Inline math and code selection'
const inline = String.raw`Time $O(n)$ and space \(O(n)\). Prices $5–$10. Escape \$x\$ and \\(x\\).`
const literal = '`$x$ \\(x\\)`'
const word = 'SELECT_THIS_WORD'
const code = 'x'.repeat(28) + word + 'y'.repeat(260)
const body = [
  `# ${title}`,
  '',
  inline,
  '',
  literal,
  '',
  '$$',
  'x^2',
  '$$',
  '',
  '```text:line-numbers=99',
  code,
  '',
  'short',
  '```',
  ''
].join('\n')
const fixture = createFixture('inline-math-code-selection', {
  notes: [{ index: '0001', title, body }]
})
const notePath = fixture.notePath('0001', title)
const original = readFileSync(notePath, 'utf8')
const require = createRequire(import.meta.url)
const alternate = process.env.DESK_E2E_OUT_DIR
let app

try {
  app = alternate
    ? await _electron.launch({
        executablePath: require('electron'),
        cwd: deskDir,
        args: [resolve(alternate, 'main/index.js'), `--user-data-dir=${fixture.profile}`],
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: undefined,
          ELECTRON_DISABLE_SANDBOX: '1',
          NO_PROXY: '*',
          no_proxy: '*'
        }
      })
    : await launchDesk(fixture)
  const page = await app.firstWindow()
  await openNote(page, { kbName: fixture.kbName, title })
  const content = page.locator('.live-editor .cm-lp-visual .cm-content')
  const row = content.locator('.cm-line[data-code-scroll][data-line="99"]')
  const bar = content.locator('.cm-lp-code-hscroll')
  await content.locator('.cm-lp-math-block .katex-display').waitFor()
  assert.equal(await content.locator('.cm-lp-math:not(.cm-lp-math-block) .katex').count(), 2)
  assert.match(await content.textContent(), /Prices \$5–\$10/)
  assert.match(await content.textContent(), /\$x\$ \\\(x\\\)/)
  await content.locator('.cm-lp-math:not(.cm-lp-math-block)').nth(1).click()
  assert.ok((await content.textContent()).includes('\\(O(n)\\)'))
  assert.equal(await content.evaluate((host) => host.cmTile.view.state.doc.toString()), original)

  const select = (anchor, head) =>
    content.evaluate(
      (host, { code, anchor, head }) => {
        const view = host.cmTile.view
        const start = view.state.doc.toString().indexOf(code)
        if (start < 0) throw new Error('Missing fixture code')
        view.focus()
        view.dispatch({ selection: { anchor: start + anchor, head: start + head } })
      },
      { code, anchor, head }
    )
  const probe = () =>
    row.evaluate((line) => {
      const { view } = line.parentElement.cmTile
      const selection = view.state.selection.main
      const start = view.domAtPos(selection.from)
      const end = view.domAtPos(selection.to)
      const range = document.createRange()
      range.setStart(start.node, start.offset)
      range.setEnd(end.node, end.offset)
      const raw = range.getBoundingClientRect()
      const viewport = line.getBoundingClientRect()
      const gutter = parseFloat(getComputedStyle(line, '::before').width)
      const left = viewport.left + gutter
      const right = viewport.right
      const visibleLeft = Math.max(left, raw.left)
      const visibleRight = Math.min(right, raw.right)
      const markers = [...view.scrollDOM.querySelectorAll('.cm-lp-selection')].map((marker) => {
        const rect = marker.getBoundingClientRect()
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
      })
      return {
        left,
        right,
        gutter,
        raw: { left: raw.left, right: raw.right, top: raw.top, bottom: raw.bottom },
        visible: { left: visibleLeft, right: visibleRight },
        scroll: line.scrollLeft,
        selected: view.state.sliceDoc(selection.from, selection.to),
        markers
      }
    })
  const check = async (label, condition) => {
    let metrics
    const success = await waitFor(async () => {
      metrics = await probe()
      const { visible, raw, markers } = metrics
      const aligned =
        visible.right <= visible.left
          ? markers.length === 0
          : markers.length === 1 &&
            Math.abs(markers[0].left - visible.left) < 1 &&
            Math.abs(markers[0].right - visible.right) < 1 &&
            Math.abs(markers[0].top - raw.top) < 1 &&
            Math.abs(markers[0].bottom - raw.bottom) < 1
      return aligned && condition(metrics)
    }, 5000)
    assert.ok(success, `${label}: ${JSON.stringify(metrics)}`)
    console.log(`PASS ${label}`)
    return metrics
  }
  const moveBar = (left) => bar.evaluate((el, target) => (el.scrollLeft = target), left)
  const offset = code.indexOf(word)
  await select(offset + word.length, offset)
  const initial = await check('selected word aligns before scrolling', (m) => m.selected === word)
  assert.ok(initial.gutter >= 20)
  await moveBar(Math.round(initial.raw.left - initial.left + 20))
  await check(
    'scrollbar moves the highlight and clips it at the line numbers',
    (m) => m.selected === word && m.raw.left < m.left && m.raw.right > m.left
  )
  await moveBar(Math.round(initial.raw.right - initial.left + 24))
  const hidden = await check(
    'a fully hidden selection leaves no stale rectangle',
    (m) => m.selected === word && m.raw.right < m.left
  )
  await row.hover()
  await page.mouse.wheel(-120, 0)
  await check(
    'horizontal wheel reveals the same selected glyphs',
    (m) => m.selected === word && m.scroll < hidden.scroll && m.raw.right > m.left
  )

  await moveBar(0)
  await select(code.length, offset)
  await check(
    'a long selection stops at the right edge',
    (m) => m.selected === code.slice(offset) && m.raw.right > m.right + 20
  )
  await select(offset, offset)
  await page.keyboard.press('Shift+End')
  await check(
    'keyboard extension scrolls and repaints within the viewport',
    (m) => m.selected.startsWith(word) && m.selected.length > word.length && m.scroll > 0
  )
} finally {
  await app?.close()
  try {
    assert.equal(readFileSync(notePath, 'utf8'), original)
  } finally {
    fixture.cleanup()
  }
}
