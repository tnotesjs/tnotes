import fs from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'

export interface DevServerLock {
  pid: number
  port: number
  root: string
  url: string
}

export class DevServerAlreadyRunningError extends Error {
  readonly code = 'DEV_SERVER_ALREADY_RUNNING'
  readonly url: string
  readonly port: number
  readonly root: string

  constructor(readonly lock: DevServerLock) {
    super(`本知识库的开发预览已在运行：${lock.url}`)
    this.name = 'DevServerAlreadyRunningError'
    this.url = lock.url
    this.port = lock.port
    this.root = lock.root
  }
}

export class DevServerPortInUseError extends Error {
  readonly code = 'DEV_SERVER_PORT_IN_USE'
  readonly port: number

  constructor(port: number) {
    super(`端口 ${port} 已被占用，开发预览不会自动改用其他端口`)
    this.name = 'DevServerPortInUseError'
    this.port = port
  }
}

export function isDevServerAlreadyRunningError(
  error: unknown
): error is DevServerAlreadyRunningError {
  return (
    error instanceof DevServerAlreadyRunningError ||
    (typeof error === 'object' &&
      error !== null &&
      (error as { code?: string }).code === 'DEV_SERVER_ALREADY_RUNNING' &&
      typeof (error as { url?: unknown }).url === 'string')
  )
}

export function devServerLockPath(root: string): string {
  return path.join(root, 'node_modules', '.tnotes-ssg-dev.lock')
}

export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function isPortOpen(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host })
    const finish = (open: boolean) => {
      socket.removeAllListeners()
      socket.destroy()
      resolve(open)
    }
    socket.setTimeout(400)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

export async function readDevServerLock(root: string): Promise<DevServerLock | null> {
  try {
    const raw = await fs.readFile(devServerLockPath(root), 'utf8')
    const parsed = JSON.parse(raw) as Partial<DevServerLock>
    if (
      typeof parsed.pid !== 'number' ||
      typeof parsed.port !== 'number' ||
      typeof parsed.root !== 'string' ||
      typeof parsed.url !== 'string'
    ) {
      return null
    }
    return {
      pid: parsed.pid,
      port: parsed.port,
      root: parsed.root,
      url: parsed.url
    }
  } catch {
    return null
  }
}

export async function readLiveDevServerLock(root: string): Promise<DevServerLock | null> {
  const lock = await readDevServerLock(root)
  if (!lock) return null
  if (path.resolve(lock.root) !== path.resolve(root)) {
    await releaseDevServerLock(root)
    return null
  }
  if (!isPidAlive(lock.pid)) {
    await releaseDevServerLock(root)
    return null
  }
  // 启动过程中端口可能还是 0，或尚未 listen；只要进程还在，就视为占用。
  if (lock.port > 0 && lock.url && !(await isPortOpen(lock.port))) {
    await releaseDevServerLock(root)
    return null
  }
  return lock
}

export async function acquireDevServerLock(root: string, lock: DevServerLock): Promise<void> {
  const file = devServerLockPath(root)
  await fs.mkdir(path.dirname(file), { recursive: true })
  try {
    await fs.writeFile(file, `${JSON.stringify(lock, null, 2)}\n`, { flag: 'wx' })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'EEXIST') throw error
    const live = await readLiveDevServerLock(root)
    if (live) throw new DevServerAlreadyRunningError(live)
    await fs.writeFile(file, `${JSON.stringify(lock, null, 2)}\n`)
  }
}

export async function writeDevServerLock(root: string, lock: DevServerLock): Promise<void> {
  const file = devServerLockPath(root)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, `${JSON.stringify(lock, null, 2)}\n`)
}

export async function releaseDevServerLock(root: string, pid = process.pid): Promise<void> {
  const lock = await readDevServerLock(root)
  if (lock && lock.pid !== pid) return
  await fs.rm(devServerLockPath(root), { force: true })
}
