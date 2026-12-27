import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { devServerLockPath, isPortOpen, writeDevServerLock } from '../src/devLock'
import { stopExternalDevServer } from '../src/devStop'

async function listener(isPreview: boolean) {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'tnotes-ssg-dev-stop-'))
  const child = spawn(
    process.execPath,
    [
      '-e',
      `
        const { createServer } = require('node:http')
        const server = createServer((request, response) => {
          if (process.argv[1] === 'preview' && request.url === '/@id/__x00__virtual:tnotes-site') {
            response.setHeader('content-type', 'text/javascript')
            response.end('export default {"base":"/","kbId":"test","notes":[]}')
          } else {
            response.end('other service')
          }
        }).listen(0, '127.0.0.1', () => console.log(server.address().port))
      `,
      isPreview ? 'preview' : 'other'
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] }
  )
  const exited = once(child, 'exit')
  const [output] = await once(child.stdout, 'data')
  const port = Number(String(output).trim())
  const lock = { root, port, pid: child.pid!, url: `http://127.0.0.1:${port}/` }

  return {
    lock,
    async clean() {
      if (child.exitCode === null && child.signalCode === null) child.kill()
      await exited
      await fs.rm(root, { force: true, recursive: true })
    }
  }
}

it('stops the verified attached preview even if its lock was removed after Start', async () => {
  const { lock, clean } = await listener(true)
  try {
    await writeDevServerLock(lock.root, lock)
    await fs.rm(devServerLockPath(lock.root))
    await stopExternalDevServer(lock, 'test')
    expect(await isPortOpen(lock.port)).toBe(false)
    expect(() => process.kill(lock.pid, 0)).toThrow()
    await expect(fs.stat(devServerLockPath(lock.root))).rejects.toMatchObject({ code: 'ENOENT' })
  } finally {
    await clean()
  }
})

it('does not terminate a different service occupying the locked port', async () => {
  const { lock, clean } = await listener(false)
  try {
    await writeDevServerLock(lock.root, lock)
    await expect(stopExternalDevServer(lock, 'test')).rejects.toThrow('无法确认端口')
    expect(await isPortOpen(lock.port)).toBe(true)
    expect(() => process.kill(lock.pid, 0)).not.toThrow()
    await expect(fs.stat(devServerLockPath(lock.root))).resolves.toBeDefined()
  } finally {
    await clean()
  }
})

it('does not terminate a TNotes preview belonging to another library', async () => {
  const { lock, clean } = await listener(true)
  try {
    await writeDevServerLock(lock.root, lock)
    await expect(stopExternalDevServer(lock, 'other-library')).rejects.toThrow('无法确认端口')
    expect(await isPortOpen(lock.port)).toBe(true)
  } finally {
    await clean()
  }
})

it('does not signal a locked PID that does not own the preview port', async () => {
  const service = await listener(true)
  const other = await listener(true)
  const lock = { ...service.lock, pid: other.lock.pid }
  try {
    await writeDevServerLock(lock.root, lock)
    await expect(stopExternalDevServer(lock, 'test')).rejects.toThrow('无法确认端口')
    expect(await isPortOpen(lock.port)).toBe(true)
    expect(await isPortOpen(other.lock.port)).toBe(true)
  } finally {
    await Promise.all([service.clean(), other.clean()])
  }
})
