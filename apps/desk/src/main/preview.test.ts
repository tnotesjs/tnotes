import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const servers: Array<{ close: ReturnType<typeof vi.fn>; httpServer: { address(): unknown } }> = []
  const resolvers: Array<() => void> = []
  return { servers, resolvers }
})

vi.mock('@tnotesjs/ssg', () => ({
  resolveConfig: async (root: string) => ({ base: '/', port: 5199, root, kbId: 'site-id' }),
  stopExternalDevServer: vi.fn(async () => undefined),
  isDevServerAlreadyRunningError: (error: unknown) =>
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === 'DEV_SERVER_ALREADY_RUNNING',
  createDevServer: vi.fn(
    () =>
      new Promise((resolve) => {
        const server = {
          close: vi.fn(async () => undefined),
          httpServer: { address: () => ({ port: 5199 }) }
        }
        mocks.servers.push(server)
        mocks.resolvers.push(() => resolve(server))
      })
  )
}))

vi.mock('./log', () => ({ deskLog: vi.fn() }))

import { createDevServer, stopExternalDevServer } from '@tnotesjs/ssg'

import { PreviewManager } from './preview'

/** 等 beginStart 走到 createDevServer（resolveConfig 是异步的） */
async function waitForStartCall(): Promise<void> {
  for (let tick = 0; tick < 50 && mocks.resolvers.length === 0; tick += 1) {
    await Promise.resolve()
  }
}

afterEach(() => {
  vi.clearAllMocks()
  mocks.servers.length = 0
  mocks.resolvers.length = 0
})

const externalLock = { root: '/repo', pid: 4321, port: 10107, url: 'http://127.0.0.1:10107/' }

function existingServer(): void {
  vi.mocked(createDevServer).mockRejectedValueOnce(
    Object.assign(new Error(`本知识库的开发预览已在运行：${externalLock.url}`), {
      code: 'DEV_SERVER_ALREADY_RUNNING',
      url: externalLock.url,
      port: externalLock.port,
      lock: externalLock
    })
  )
}

describe('PreviewManager 启停竞态', () => {
  it('并发点击预览只启动一个 dev server', async () => {
    const manager = new PreviewManager()
    const first = manager.start('kb', 'kb', '/repo')
    const second = manager.start('kb', 'kb', '/repo')
    await waitForStartCall()
    mocks.resolvers.forEach((resolve) => resolve())
    const [a, b] = await Promise.all([first, second])

    expect(mocks.servers).toHaveLength(1)
    expect(a.url).toBe(b.url)
    expect(a.state.status).toBe('ready')
    expect(manager.list()).toHaveLength(1)
  })

  it('启动期间被 stop：晚到的 server 会被关掉，状态保持 idle', async () => {
    const manager = new PreviewManager()
    const starting = manager.start('kb', 'kb', '/repo')
    const stopping = manager.stop('kb')
    await waitForStartCall()
    mocks.resolvers.forEach((resolve) => resolve())
    const [started] = await Promise.all([starting, stopping])

    expect(mocks.servers).toHaveLength(1)
    expect(mocks.servers[0].close).toHaveBeenCalled()
    expect(started.state.status).toBe('idle')
    expect(manager.list()).toHaveLength(0)
  })

  it('已就绪时重复 start 复用同一个 server', async () => {
    const manager = new PreviewManager()
    const first = manager.start('kb', 'kb', '/repo')
    await waitForStartCall()
    mocks.resolvers.forEach((resolve) => resolve())
    await first

    const again = await manager.start('kb', 'kb', '/repo')
    expect(mocks.servers).toHaveLength(1)
    expect(again.state.status).toBe('ready')
  })

  it('SSG 报告本库预览已在运行时复用现有地址', async () => {
    existingServer()

    const manager = new PreviewManager()
    const started = await manager.start('kb', 'kb', '/repo')
    expect(started.state.status).toBe('ready')
    expect(started.state.port).toBe(10107)
    expect(started.url).toBe('http://localhost:10107/')
    expect(mocks.servers).toHaveLength(0)
  })

  it('显式停止外部预览，等待进程及锁清理后才允许重新启动', async () => {
    existingServer()
    const manager = new PreviewManager()
    await manager.start('kb', 'kb', '/repo')

    let finish!: () => void
    vi.mocked(stopExternalDevServer).mockImplementationOnce(
      () => new Promise<void>((resolve) => (finish = resolve))
    )
    const stopping = manager.stop('kb')
    const duplicateStop = manager.stop('kb')
    const restarting = manager.start('kb', 'kb', '/repo')

    await vi.waitFor(() => expect(stopExternalDevServer).toHaveBeenCalledOnce())
    expect(stopExternalDevServer).toHaveBeenCalledWith(externalLock, 'site-id')
    expect(createDevServer).toHaveBeenCalledOnce()

    finish()
    expect((await stopping).status).toBe('idle')
    expect((await duplicateStop).status).toBe('idle')
    await waitForStartCall()
    mocks.resolvers[0]()
    expect((await restarting).state.port).toBe(5199)
  })

  it('停止失败保留外部预览状态以便重试', async () => {
    existingServer()
    const manager = new PreviewManager()
    await manager.start('kb', 'kb', '/repo')
    vi.mocked(stopExternalDevServer).mockRejectedValueOnce(new Error('port ownership changed'))

    await expect(manager.stop('kb')).rejects.toThrow('port ownership changed')
    expect(manager.list()[0]?.status).toBe('ready')
    expect((await manager.stop('kb')).status).toBe('idle')
  })

  it('工作区切换只解除外部预览关联，不终止终端启动的进程', async () => {
    existingServer()
    const manager = new PreviewManager()
    await manager.start('kb', 'kb', '/repo')
    await manager.stopAll()
    expect(manager.list()).toHaveLength(0)
    expect(stopExternalDevServer).not.toHaveBeenCalled()
  })
})
