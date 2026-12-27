import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (event: unknown, input: unknown) => Promise<unknown>>()
  return {
    handlers,
    showContextMenu: vi.fn(async () => null)
  }
})

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, input: unknown) => Promise<unknown>) => {
      mocks.handlers.set(channel, handler)
    },
    removeHandler: (channel: string) => mocks.handlers.delete(channel)
  },
  dialog: { showMessageBox: vi.fn() },
  shell: { showItemInFolder: vi.fn(), openPath: vi.fn() }
}))
vi.mock('../contextMenus', () => ({ showContextMenu: mocks.showContextMenu }))
vi.mock('../sidebarMenus', () => ({
  showKnowledgeSidebarMenu: vi.fn(async () => null),
  showNavigatorSidebarMenu: vi.fn(async () => null)
}))
vi.mock('../log', () => ({ deskLog: vi.fn() }))

import { IPC_CHANNELS } from '../../shared/contracts'
import { registerWorkspace } from './workspace'

const window = {
  webContents: { id: 1, toggleDevTools: vi.fn() },
  isDestroyed: () => false
}
const getWindow = () => window as never
const event = { sender: { id: 1 } }

async function invoke(channel: string, input: unknown) {
  const handler = mocks.handlers.get(channel)
  if (!handler) throw new Error(`未注册的通道：${channel}`)
  return (await handler(event, input)) as { ok: boolean; value?: unknown; error?: { code: string } }
}

beforeEach(() => {
  mocks.handlers.clear()
  vi.clearAllMocks()
  registerWorkspace(getWindow)
})

describe('工作区 IPC 合同', () => {
  it('笔记菜单请求能进入主进程（历史版本入口依赖它）', async () => {
    const result = await invoke(IPC_CHANNELS.contextMenuShow, {
      kind: 'note',
      pinned: false,
      tocPinned: false,
      completed: true
    })
    expect(result.ok).toBe(true)
    expect(mocks.showContextMenu).toHaveBeenCalledWith(window, {
      kind: 'note',
      pinned: false,
      tocPinned: false,
      completed: true
    })
  })

  it('所有标签页类型都能弹出标签菜单（含画布与历史）', async () => {
    for (const tabType of [
      'note',
      'web',
      'kb-settings',
      'kb-assets',
      'excalidraw',
      'note-history',
      'text-file'
    ] as const) {
      const result = await invoke(IPC_CHANNELS.contextMenuShow, {
        kind: 'tab',
        tabType,
        pinned: false
      })
      expect(result.ok, `${tabType} 应通过校验`).toBe(true)
    }
    expect(mocks.showContextMenu).toHaveBeenCalledTimes(7)
  })

  it('图片菜单的拉到本地 / 推到图床标志能进主进程', async () => {
    const result = await invoke(IPC_CHANNELS.contextMenuShow, {
      kind: 'image',
      align: 'left',
      hasWidth: false,
      editable: true,
      remote: true,
      local: false,
      copyable: true
    })
    expect(result.ok).toBe(true)
    expect(mocks.showContextMenu).toHaveBeenCalledWith(window, {
      kind: 'image',
      align: 'left',
      hasWidth: false,
      editable: true,
      remote: true,
      local: false,
      copyable: true
    })
  })

  it('笔记头部更多菜单请求能进入主进程', async () => {
    const result = await invoke(IPC_CHANNELS.contextMenuShow, {
      kind: 'note-layout',
      pageWidth: 'wide',
      outline: null
    })
    expect(result.ok).toBe(true)
    expect(mocks.showContextMenu).toHaveBeenCalledWith(window, {
      kind: 'note-layout',
      pageWidth: 'wide',
      outline: null
    })
  })

  it.each([
    { kind: 'toc', loading: false, showIndex: true, allCollapsed: false },
    { kind: 'git', busy: false, initialized: true }
  ])('左侧 $kind 菜单走同一条原生菜单 IPC', async (request) => {
    expect(await invoke(IPC_CHANNELS.contextMenuShow, request)).toEqual({ ok: true, value: null })
    expect(mocks.showContextMenu).toHaveBeenCalledWith(window, request)
  })

  it('未知标签页类型被拒绝', async () => {
    const result = await invoke(IPC_CHANNELS.contextMenuShow, {
      kind: 'tab',
      tabType: 'unknown-tab',
      pinned: false
    })
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe('INVALID_REQUEST')
    expect(mocks.showContextMenu).not.toHaveBeenCalled()
  })

  it('命令面板可通过 IPC 切换主窗口开发者工具', async () => {
    const result = await invoke(IPC_CHANNELS.windowToggleDevTools, undefined)
    expect(result.ok).toBe(true)
    expect(window.webContents.toggleDevTools).toHaveBeenCalledTimes(1)
  })
})
