import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const servers: Array<{ close: ReturnType<typeof vi.fn>; httpServer: { address(): unknown } }> = []
  const resolvers: Array<() => void> = []
  return { servers, resolvers }
})

vi.mock('@tnotesjs/ssg', () => ({
  resolveConfig: async () => ({ base: '/', port: 5199 }),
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

import { PreviewManager } from './preview'

/** 等 beginStart 走到 createDevServer（resolveConfig 是异步的） */
async function waitForStartCall(): Promise<void> {
  for (let tick = 0; tick < 50 && mocks.resolvers.length === 0; tick += 1) {
    await Promise.resolve()
  }
}

afterEach(() => {
  mocks.servers.length = 0
  mocks.resolvers.length = 0
})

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
    const { createDevServer } = await import('@tnotesjs/ssg')
    vi.mocked(createDevServer).mockRejectedValueOnce(
      Object.assign(new Error('本知识库的开发预览已在运行：http://127.0.0.1:10107/'), {
        code: 'DEV_SERVER_ALREADY_RUNNING',
        url: 'http://127.0.0.1:10107/',
        port: 10107
      })
    )

    const manager = new PreviewManager()
    const started = await manager.start('kb', 'kb', '/repo')
    expect(started.state.status).toBe('ready')
    expect(started.state.port).toBe(10107)
    expect(started.url).toBe('http://localhost:10107/')
    expect(mocks.servers).toHaveLength(0)
  })
})
