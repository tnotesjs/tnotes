// Run after electron-vite build. Uses a real CLI preview and an isolated Desk profile.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const require = createRequire(import.meta.url)
const deskDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const fixture = mkdtempSync(join(tmpdir(), 'desk-site-preview-stop-'))
const profile = join(fixture, 'profile')
const workspace = join(fixture, 'workspace')
const kb = join(workspace, 'preview-test')
const configFile = join(kb, 'tnotes.json')
const lockFile = join(kb, 'node_modules/.tnotes-ssg-dev.lock')
const noteId = 'c6057f85-811f-4bb7-ac4a-cec88be37931'
const noteFile = join(kb, 'notes/0004. 十行空行.md')
const noteSource = `---\nid: ${noteId}\n---\n# 十行空行\n\n111${'\n'.repeat(11)}222\n`

async function availablePort(port = 0) {
  const server = createServer().listen(port, '127.0.0.1')
  await once(server, 'listening')
  const actual = server.address().port
  await new Promise((done, reject) => server.close((error) => (error ? reject(error) : done())))
  return actual
}

async function waitFor(description, check) {
  const deadline = Date.now() + 20000
  do {
    const result = await check()
    if (result) return result
    await delay(50)
  } while (Date.now() < deadline)
  throw new Error(`Timed out: ${description}`)
}

const port = await availablePort()
const noteUrl = `http://localhost:${port}/preview/notes/4`
const lock = () => JSON.parse(readFileSync(lockFile, 'utf8'))
mkdirSync(profile, { recursive: true })
mkdirSync(dirname(noteFile), { recursive: true })
writeFileSync(join(profile, 'workspace.v1.json'), JSON.stringify({ path: workspace }))
writeFileSync(
  configFile,
  JSON.stringify({
    id: '9258e874-ae60-4f5b-adc9-a10d3afe685c',
    name: 'preview-test',
    title: 'Preview test',
    base: '/preview/',
    port,
    discussions: false,
    markdown: { lineBreaks: 'visual' }
  })
)
writeFileSync(join(kb, 'TOC.md'), '- [x] 0004. 十行空行\n')
writeFileSync(noteFile, noteSource)

const cli = spawn(
  process.execPath,
  [resolve(deskDir, '../../packages/ssg/dist/cli.js'), 'dev', kb],
  {
    cwd: kb,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined }
  }
)
const cliDone = once(cli, 'exit')
let app
try {
  await waitFor('CLI lock with a listening port', () => existsSync(lockFile) && lock().url)
  assert.equal(lock().pid, cli.pid)
  console.log(`PASS terminal started PID ${cli.pid} on port ${port}`)
  app = await _electron.launch({
    executablePath: require('electron'),
    args: [process.env.TNOTES_DESK_E2E_ENTRY ?? 'out/main/index.js', `--user-data-dir=${profile}`],
    cwd: deskDir,
    timeout: 60000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, ELECTRON_DISABLE_SANDBOX: '1' }
  })
  const page = await app.firstWindow()
  await page.getByText('Preview test', { exact: true }).first().click()
  const note = page.locator(`.toc-row[data-note-uuid="${noteId}"]`)
  const menu = page.getByRole('button', { name: '更多笔记操作' })
  const stop = page.locator('.preview-feedback').getByRole('button', { name: '停止', exact: true })

  // Select native menu items without depending on the host's window focus.
  await app.evaluate(({ Menu }) => {
    Menu.prototype.popup = function (options) {
      this.items.find((item) => item.id === globalThis.__previewMenuChoice && item.enabled)?.click()
      options.callback?.()
    }
  })
  async function action(choice) {
    await app.evaluate((_electron, id) => {
      globalThis.__previewMenuChoice = id
    }, choice)
    await menu.click()
  }
  async function measure(visual) {
    return waitFor('Desk preview note geometry', async () => {
      const measurement = await app.evaluate(({ webContents }, url) => {
        const view = webContents
          .getAllWebContents()
          .sort((a, b) => b.id - a.id)
          .find((item) => item.getURL() === url)
        if (!view) return null
        return view.executeJavaScript(`(async () => {
          await document.fonts.ready
          const prose = document.querySelector('.tn-site-article .tn-prose')
          if (!prose) return null
          const paragraphs = [...prose.querySelectorAll('p')]
          const a = paragraphs.find(p => p.textContent.trim() === '111')
          const b = paragraphs.find(p => p.textContent.trim() === '222')
          if (!a || !b) return null
          return {
            visual: prose.classList.contains('tn-prose-visual'),
            spacers: prose.querySelectorAll('.tn-blank-line').length,
            gap: b.getBoundingClientRect().top - a.getBoundingClientRect().bottom
          }
        })()`)
      }, noteUrl)
      return measurement?.visual === visual && measurement
    })
  }

  await note.click()
  await action('preview')
  await stop.waitFor()
  assert.equal(lock().pid, cli.pid, 'Start should reuse the terminal server')
  const before = await measure(true)
  assert.ok(before.spacers > 0 && before.gap > 240)
  console.log(`PASS Desk reused external PID ${cli.pid}: WYSIWYG On, gap ${before.gap}px`)

  const nativePreviewVisible = () =>
    app.evaluate(({ BrowserWindow }, url) => {
      const view = BrowserWindow.getAllWindows()[0]?.contentView.children.find(
        (child) => child.webContents?.getURL() === url
      )
      return view?.getVisible() ?? null
    }, noteUrl)
  await waitFor('native site preview visible', async () => (await nativePreviewVisible()) === true)
  await note.click()
  await page
    .locator('.tab.selected[data-tab-id^="note:"]')
    .filter({ hasText: '十行空行' })
    .waitFor()
  await page.locator('.tab-content:visible .note-pane').getByText('111', { exact: true }).waitFor()
  await waitFor('native site preview hidden', async () => (await nativePreviewVisible()) === false)
  console.log('PASS clicking note 0004 in the sidebar hides the native preview and shows the note')

  await action('settings')
  const checkbox = page.getByRole('checkbox', { name: /所见即所得换行/ })
  assert.equal(await checkbox.isChecked(), true)
  await checkbox.uncheck()
  await page.locator('.kb-settings-pane .save-button').click()
  await waitFor(
    'WYSIWYG Off saved by Desk',
    () => JSON.parse(readFileSync(configFile, 'utf8')).markdown?.lineBreaks !== 'visual'
  )

  await stop.click()
  await stop.waitFor({ state: 'hidden' })
  await waitFor(
    'terminal preview process exited',
    () => cli.exitCode !== null || cli.signalCode !== null
  )
  await cliDone
  assert.throws(() => process.kill(cli.pid, 0), { code: 'ESRCH' })
  assert.equal(existsSync(lockFile), false)
  assert.equal(await availablePort(port), port)
  console.log(`PASS external PID ${cli.pid} exited, lock removed, port ${port} free`)

  await note.click()
  await action('preview')
  await stop.waitFor()
  const freshPid = lock().pid
  assert.notEqual(freshPid, cli.pid)
  const after = await measure(false)
  assert.equal(after.spacers, 0)
  assert.equal(after.gap, 16)
  assert.equal(readFileSync(noteFile, 'utf8'), noteSource)
  console.log(`PASS Start launched PID ${freshPid}: WYSIWYG Off, gap ${after.gap}px, no spacers`)

  await stop.click()
  await stop.waitFor({ state: 'hidden' })
  assert.equal(existsSync(lockFile), false)
  assert.equal(await availablePort(port), port)
  console.log('PASS Desk-owned server also released its port and lock')
} finally {
  if (app) await app.close()
  if (cli.exitCode === null && cli.signalCode === null) cli.kill('SIGKILL')
  await cliDone
  rmSync(fixture, { recursive: true, force: true })
}
