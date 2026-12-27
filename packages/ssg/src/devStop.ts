import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import { endianness } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

import {
  isPidAlive,
  isPortOpen,
  readDevServerLock,
  releaseDevServerLock,
  type DevServerLock
} from './devLock'

const exec = promisify(execFile)
const execOptions = { encoding: 'utf8', timeout: 2000, windowsHide: true } as const

/** Match the PID in the lock to the actual IPv4 loopback listener. */
async function ownsListener({ pid, port }: DevServerLock): Promise<boolean> {
  if (process.platform === 'darwin') {
    const args = ['-nP', '-a', '-p', `${pid}`, `-iTCP@127.0.0.1:${port}`, '-sTCP:LISTEN', '-Fp']
    const { stdout } = await exec('/usr/sbin/lsof', args, execOptions)
    return stdout.split(/\r?\n/).includes(`p${pid}`)
  }
  if (process.platform === 'linux') {
    const loopback = endianness() === 'LE' ? '0100007F' : '7F000001'
    const address = `${loopback}:${port.toString(16).padStart(4, '0').toUpperCase()}`
    const table = await fs.readFile('/proc/net/tcp', 'utf8')
    const sockets = new Set(
      table.split('\n').flatMap((line) => {
        const fields = line.trim().split(/\s+/)
        return fields[1] === address && fields[3] === '0A' ? [`socket:[${fields[9]}]`] : []
      })
    )
    if (!sockets.size) return false
    const directory = `/proc/${pid}/fd`
    const links = await Promise.all(
      (await fs.readdir(directory)).map((fd) => fs.readlink(`${directory}/${fd}`).catch(() => ''))
    )
    return links.some((link) => sockets.has(link))
  }
  if (process.platform === 'win32') {
    const executable = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'netstat.exe')
    const { stdout } = await exec(executable, ['-ano', '-p', 'tcp'], execOptions)
    return stdout.split(/\r?\n/).some((line) => {
      const [protocol, local, remote, , owner] = line.trim().split(/\s+/)
      return (
        protocol === 'TCP' &&
        local === `127.0.0.1:${port}` &&
        remote === '0.0.0.0:0' &&
        Number(owner) === pid
      )
    })
  }
  return false
}

/** The existing virtual module identifies TNotes servers, including older CLI builds. */
async function servesLibrary(lock: DevServerLock, kbId: string | undefined): Promise<boolean> {
  const url = new URL(lock.url)
  if (
    url.origin !== `http://127.0.0.1:${lock.port}` ||
    url.username ||
    url.password ||
    !url.pathname.endsWith('/')
  ) {
    return false
  }
  const response = await fetch(new URL('@id/__x00__virtual:tnotes-site', url), {
    redirect: 'error',
    signal: AbortSignal.timeout(3000)
  })
  if (!response.ok || !response.headers.get('content-type')?.includes('javascript')) {
    await response.body?.cancel()
    return false
  }
  const firstLine = (await response.text()).split('\n', 1)[0]
  const prefix = 'export default '
  if (!firstLine.startsWith(`${prefix}{`)) return false
  const site = JSON.parse(firstLine.slice(prefix.length).replace(/;$/, ''))
  return (
    typeof site.base === 'string' &&
    new URL(site.base, url.origin).pathname === url.pathname &&
    Array.isArray(site.notes) &&
    (!kbId || site.kbId === kbId)
  )
}

/** Used only to identify the same process if it closes its socket but hangs on exit. */
async function startStamp(pid: number): Promise<string | undefined> {
  try {
    if (process.platform === 'darwin') {
      const { stdout } = await exec('/bin/ps', ['-p', `${pid}`, '-o', 'lstart='], execOptions)
      return stdout.trim() || undefined
    }
    if (process.platform === 'linux') {
      const stat = await fs.readFile(`/proc/${pid}/stat`, 'utf8')
      return stat.slice(stat.lastIndexOf(')') + 2).split(/\s+/)[19]
    }
  } catch {
    // The listener must still be verified before sending a forced signal.
  }
  return undefined
}

async function waitForExit(pid: number): Promise<boolean> {
  const until = performance.now() + 2000
  while (isPidAlive(pid)) {
    if (performance.now() >= until) return false
    await delay(50)
  }
  return true
}

function signal(pid: number, sig: NodeJS.Signals): void {
  try {
    process.kill(pid, sig)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
  }
}

/** Explicit Stop for a preview Desk attached to but does not own in-process. */
export async function stopExternalDevServer(attached: DevServerLock, kbId?: string): Promise<void> {
  const { root, port, url } = attached
  const current = await readDevServerLock(root)
  // The attached identity remains usable if someone manually removed the file.
  const lock = current ?? attached
  const matchesPreview = lock.root === root && lock.port === port && lock.url === url
  if (!(await isPortOpen(port))) {
    if (current && matchesPreview && url) await releaseDevServerLock(root, lock.pid)
    return
  }

  const unverified = () => new Error(`无法确认端口 ${port} 上的进程是本知识库的站点预览`)
  if (!matchesPreview || !Number.isInteger(lock.pid) || lock.pid <= 1 || lock.pid === process.pid) {
    throw unverified()
  }
  const lockUnchanged = async () => {
    const current = await readDevServerLock(root)
    return (
      !current ||
      (current.root === lock.root &&
        current.port === lock.port &&
        current.pid === lock.pid &&
        current.url === lock.url)
    )
  }
  const verified = await (async () => {
    const stamp = await startStamp(lock.pid)
    if (
      !(await servesLibrary(lock, kbId)) ||
      !(await lockUnchanged()) ||
      !(await ownsListener(lock))
    ) {
      return null
    }
    return { stamp }
  })().catch(() => null)
  if (!verified) {
    // The server might have exited on its own while we checked it.
    if (await isPortOpen(port)) throw unverified()
    await releaseDevServerLock(root, lock.pid)
    return
  }

  signal(lock.pid, 'SIGTERM')
  if (!(await waitForExit(lock.pid))) {
    const sameProcess = verified.stamp
      ? verified.stamp === (await startStamp(lock.pid))
      : (await lockUnchanged()) && (await ownsListener(lock).catch(() => false))
    if (sameProcess) signal(lock.pid, 'SIGKILL')
    if (!(await waitForExit(lock.pid))) throw new Error(`未能停止站点预览进程 ${lock.pid}`)
  }

  await releaseDevServerLock(root, lock.pid)
  if (await isPortOpen(port)) throw new Error(`站点预览已停止，但端口 ${port} 仍被占用`)
}
