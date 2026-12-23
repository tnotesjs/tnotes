import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { chromium } from 'playwright-core'
import { deskDir, openNote, waitFor } from './e2e-lib.mjs'
import {
  acceptanceNotes,
  createWordListAcceptanceFixture,
  routeAcceptanceWords
} from './word-list-acceptance-fixture.mjs'

async function localPort() {
  const server = createServer()
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve)
  )
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

async function verifyLiveCopy(page) {
  const title = acceptanceNotes[5].title
  await page.locator('.toc-row', { hasText: title }).first().locator('.node-label').click()
  const widget = page.locator('.tn-word-list:visible')
  const copy = widget.getByRole('button', { name: '复制词条 Markdown', exact: true })
  await page.evaluate(() => {
    // Record this smoke test's clipboard payload without touching the reviewer's system clipboard.
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value) => (globalThis.liveWordListClipboard = value) }
    })
  })
  try {
    for (const [word, count] of [
      ['those', 1],
      ['blotch', 2]
    ]) {
      const [response] = await Promise.all([
        page.waitForResponse((response) => response.url().endsWith(`/main/${word}.md`)),
        widget.getByRole('link', { name: word, exact: true }).click()
      ])
      assert.equal(response.status(), 200)
      const original = await response.text()
      await copy.waitFor()
      await page.waitForFunction(() => {
        const button = document.querySelector('.tn-word-list .word-detail-copy')
        return button && !button.disabled
      })
      await copy.click()
      const expected =
        word === 'those'
          ? original.replace(
              './those.webp',
              'https://raw.githubusercontent.com/tnotesjs/en-words/refs/heads/main/those.webp'
            )
          : original
      assert.equal(await page.evaluate(() => globalThis.liveWordListClipboard), expected)
      await page.waitForFunction(
        (count) => {
          const images = [...document.querySelectorAll('.word-detail-scroll .wordCardContent img')]
          return (
            images.length === count && images.every((image) => image.complete && image.naturalWidth)
          )
        },
        count,
        { timeout: 20000 }
      )
      console.log(`✓ 真实词库 ${word}：${count} 张图载入，复制内容正确`)
    }
  } finally {
    await page.evaluate(() => {
      delete navigator.clipboard
      delete globalThis.liveWordListClipboard
    })
  }
}

const fixture = createWordListAcceptanceFixture()
const port = await localPort()
const developer = spawn(
  'pnpm',
  [
    'dev',
    '--remoteDebuggingPort',
    String(port),
    '--',
    `--user-data-dir=${fixture.profile}`,
    '--remote-debugging-address=127.0.0.1'
  ],
  { cwd: deskDir, detached: true, stdio: 'inherit' }
)
const ended = new Promise((resolve) => {
  developer.once('error', (error) => resolve(error))
  developer.once('exit', (code) => resolve(code))
})
let browser
function stop() {
  if (!developer.pid || developer.exitCode !== null || developer.signalCode !== null) return
  try {
    process.kill(-developer.pid, 'SIGTERM')
  } catch (error) {
    if (error.code !== 'ESRCH') throw error
  }
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

try {
  const endpoint = `http://127.0.0.1:${port}`
  const ready = await Promise.race([
    waitFor(async () => {
      try {
        return (await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(700) })).ok
      } catch {
        return false
      }
    }, 45000),
    ended.then(() => false)
  ])
  assert.ok(ready, 'Desk acceptance development instance did not start.')
  browser = await chromium.connectOverCDP(endpoint)
  const page = await waitFor(() => browser.contexts()[0]?.pages()[0], 30000)
  assert.ok(page, 'Could not find the development window.')
  await routeAcceptanceWords(page)
  await openNote(page, { kbName: fixture.kbName, title: acceptanceNotes[0].title })
  if (process.argv.includes('--check-live')) {
    await verifyLiveCopy(page)
    await page
      .locator('.toc-row', { hasText: acceptanceNotes[0].title })
      .first()
      .locator('.node-label')
      .click()
  }
  console.log(`✓ 验收环境已就绪：${acceptanceNotes.length} 篇编号笔记，另有 06 粘贴区`)
  console.log(`验收工作区：${fixture.workspace}`)
  console.log(`应用数据目录：${fixture.profile}`)
  const exit = await ended
  if (exit instanceof Error) throw exit
  process.exitCode = exit ?? 0
} finally {
  stop()
  await browser?.close().catch(() => undefined)
  await ended
  fixture.cleanup()
}
