import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MenuItemConstructorOptions, PopupOptions } from 'electron'

const mocks = vi.hoisted(() => ({
  build: vi.fn(),
  popup: vi.fn(),
  settings: vi.fn(() => ({ ide: 'vscode' }))
}))
vi.mock('electron', () => ({ Menu: { buildFromTemplate: mocks.build } }))
vi.mock('./settings', () => ({ loadSettings: mocks.settings }))
vi.mock('./imageBed', () => ({ imageBedReady: () => false }))
import { contextMenuTemplate, showContextMenu } from './contextMenus'

afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('native context menus', () => {
  it.each([
    ['darwin', '在 Finder 中显示'],
    ['win32', '在文件资源管理器中显示'],
    ['linux', '打开所在文件夹']
  ] as const)('builds the note menu for %s', (platform, reveal) => {
    const template = contextMenuTemplate(
      { kind: 'note', pinned: false, tocPinned: false, completed: false },
      vi.fn(),
      platform
    )
    expect(template.map((item) => item.label ?? item.type)).toEqual([
      '添加到对话',
      'separator',
      '复制路径',
      reveal,
      '固定',
      '置顶',
      'separator',
      '在右侧打开',
      '显示本笔记资源',
      '历史版本',
      '重命名',
      '修改索引',
      '标记为完成',
      '在 VSCode 中打开',
      'separator',
      '在上方添加',
      '在下方添加',
      'separator',
      '永久删除'
    ])
  })

  it('笔记菜单提供历史版本入口', () => {
    const template = contextMenuTemplate(
      { kind: 'note', pinned: false, tocPinned: false, completed: false },
      vi.fn()
    )
    expect(template.find((item) => item.id === 'show-history')?.label).toBe('历史版本')
  })

  it('uses the configured IDE and current pin state', () => {
    mocks.settings.mockReturnValueOnce({ ide: 'cursor' })
    const template = contextMenuTemplate(
      { kind: 'note', pinned: true, tocPinned: false, completed: true },
      vi.fn()
    )
    expect(template.find((item) => item.id === 'toggle-pin')?.label).toBe('解除固定')
    expect(template.find((item) => item.id === 'toggle-toc-pin')?.label).toBe('置顶')
    const pinnedInToc = contextMenuTemplate(
      { kind: 'note', pinned: true, tocPinned: true, completed: true },
      vi.fn()
    )
    expect(pinnedInToc.find((item) => item.id === 'toggle-toc-pin')?.label).toBe('取消置顶')
    expect(template.find((item) => item.id === 'open-ide')?.label).toBe('在 Cursor 中打开')
    expect(template.find((item) => item.id === 'open-deployed-site')).toBeUndefined()
    expect(template.find((item) => item.id === 'open-github-file')).toBeUndefined()
    const linked = contextMenuTemplate(
      {
        kind: 'note',
        pinned: true,
        tocPinned: false,
        completed: true,
        siteUrl: 'https://tnotes.example/vue/notes/7',
        githubUrl: 'https://github.com/tnotesjs/TNotes.vue/blob/main/notes/0007.md'
      },
      vi.fn()
    )
    expect(linked.find((item) => item.id === 'open-deployed-site')?.label).toBe('在部署站点中打开')
    expect(linked.find((item) => item.id === 'open-github-file')?.label).toBe('在 GitHub 中打开')
    expect(template.find((item) => item.id === 'toggle-done')?.label).toBe('标记为未完成')
    expect(template.filter((item) => item.id === 'open-ide')).toHaveLength(1)
  })

  it('笔记头部更多菜单按当前状态给出将要切换的文案', () => {
    const shown = contextMenuTemplate(
      { kind: 'note-layout', pageWidth: 'standard', outline: 'shown' },
      vi.fn()
    )
    expect(shown.map((item) => item.label)).toEqual(['超宽显示', '隐藏目录', '资源', '设置'])
    const wide = contextMenuTemplate(
      { kind: 'note-layout', pageWidth: 'wide', outline: 'hidden' },
      vi.fn()
    )
    expect(wide.map((item) => item.label)).toEqual(['标准页宽', '显示目录', '资源', '设置'])
    const noOutline = contextMenuTemplate(
      { kind: 'note-layout', pageWidth: 'standard', outline: null },
      vi.fn()
    )
    expect(noOutline.map((item) => item.label)).toEqual(['超宽显示', '资源', '设置'])
  })

  it.each([
    [false, true, false, '隐藏编号', '折叠全部'],
    [true, false, true, '显示编号', '展开全部']
  ] as const)(
    'builds the TOC menu (loading: %s, show index: %s, collapsed: %s)',
    (loading, showIndex, allCollapsed, indexLabel, collapseLabel) => {
      const template = contextMenuTemplate(
        { kind: 'toc', loading, showIndex, allCollapsed },
        vi.fn()
      )
      expect(template.map((item) => [item.id, item.label, item.enabled ?? true])).toEqual([
        ['toc-refresh', '手动刷新', !loading],
        ['toc-toggle-numbering', indexLabel, true],
        ['toc-toggle-all', collapseLabel, true]
      ])
    }
  )

  it.each([
    [false, false, [true, false, false]],
    [true, false, [true, true, true]],
    [true, true, [false, false, false]]
  ] as const)(
    'keeps the Git menu actions (initialized: %s, busy: %s)',
    (initialized, busy, enabled) => {
      const template = contextMenuTemplate({ kind: 'git', initialized, busy }, vi.fn())
      expect(template.map((item) => [item.id, item.label])).toEqual([
        ['git-refresh', '刷新 Git 状态'],
        ['git-pull', '拉取远端更新'],
        ['git-publish', '提交并推送']
      ])
      expect(template.map((item) => item.enabled)).toEqual(enabled)
    }
  )

  it('gives code-group tabs rename and delete', () => {
    const template = contextMenuTemplate({ kind: 'code-group-tab' }, vi.fn())
    expect(template.map((item) => item.id)).toEqual(['rename', 'request-delete'])
    expect(template.map((item) => item.label)).toEqual(['重命名', '删除代码块'])
  })

  it('gives groups the former more-menu actions without note-only commands', () => {
    const selected = vi.fn()
    const template = contextMenuTemplate({ kind: 'group' }, selected)
    expect(template.map((item) => item.label ?? item.type)).toEqual([
      '重命名',
      'separator',
      '在上方添加',
      '在下方添加',
      'separator',
      '永久删除'
    ])
    const ids = template.map((item) => item.id).filter(Boolean)
    expect(ids).toEqual(['rename', 'add-before', 'add-after', 'request-delete'])
    expect(selected).not.toHaveBeenCalled()
  })

  it.each(['note', 'web'] as const)(
    'preserves applicable actions and shortcut hints for %s tabs',
    (tabType) => {
      const template = contextMenuTemplate(
        { kind: 'tab', tabType, pinned: false },
        vi.fn(),
        'darwin'
      )
      const ids = template.map((item) => item.id).filter(Boolean)
      expect(ids).toEqual([
        'close',
        'close-others',
        'close-saved',
        'close-all',
        'close-web',
        ...(tabType === 'note'
          ? ['add-to-agent', 'copy-path', 'reveal-file', 'reveal-toc', 'show-note-assets']
          : []),
        'toggle-pin'
      ])
      expect(template[0]).toMatchObject({
        enabled: true,
        accelerator: 'CommandOrControl+W',
        registerAccelerator: false
      })
      expect(template.find((item) => item.id === 'close-all')?.label).toContain('⌘ K W')
      expect(
        template
          .filter((item) => item.accelerator)
          .every((item) => item.registerAccelerator === false)
      ).toBe(true)
    }
  )

  it('disables normal close for a pinned tab but allows unpinning', () => {
    const template = contextMenuTemplate({ kind: 'tab', tabType: 'note', pinned: true }, vi.fn())
    expect(template[0].enabled).toBe(false)
    expect(template.at(-1)?.label).toContain('解除固定')
  })

  it('disables close-others when this is the only closable tab', () => {
    const template = contextMenuTemplate(
      { kind: 'tab', tabType: 'note', pinned: false, othersClosable: false },
      vi.fn()
    )
    expect(template.find((item) => item.id === 'close-others')).toMatchObject({
      label: '关闭其它 tab',
      enabled: false
    })
  })

  it('returns only the chosen action after popping up a real native menu', async () => {
    mocks.build.mockImplementation((template: MenuItemConstructorOptions[]) => {
      mocks.popup.mockImplementation((options: PopupOptions) => {
        options.callback?.()
        template
          .find((item) => item.id === 'toggle-pin')
          ?.click?.(
            {} as Electron.MenuItem,
            {} as Electron.BrowserWindow,
            {} as Electron.KeyboardEvent
          )
      })
      return { popup: mocks.popup }
    })
    const window = {} as Electron.BrowserWindow
    expect(
      await showContextMenu(window, {
        kind: 'note',
        pinned: false,
        tocPinned: false,
        completed: false
      })
    ).toBe('toggle-pin')
    expect(mocks.popup).toHaveBeenCalledWith(expect.objectContaining({ window }))
  })

  it('keeps the item when macOS delivers the click after the menu has closed', async () => {
    mocks.build.mockImplementation((template: MenuItemConstructorOptions[]) => {
      mocks.popup.mockImplementation((options: PopupOptions) => {
        options.callback?.()
        setTimeout(() => {
          template
            .find((item) => item.id === 'toggle-toc-pin')
            ?.click?.(
              {} as Electron.MenuItem,
              {} as Electron.BrowserWindow,
              {} as Electron.KeyboardEvent
            )
        }, 10)
      })
      return { popup: mocks.popup }
    })
    await expect(
      showContextMenu({} as Electron.BrowserWindow, {
        kind: 'note',
        pinned: false,
        tocPinned: false,
        completed: false
      })
    ).resolves.toBe('toggle-toc-pin')
  })

  it('resolves to null when the user dismisses the menu without choosing an item', async () => {
    mocks.build.mockReturnValue({ popup: (options: PopupOptions) => options.callback?.() })
    expect(
      await showContextMenu({} as Electron.BrowserWindow, {
        kind: 'note',
        pinned: false,
        tocPinned: false,
        completed: false
      })
    ).toBeNull()
  })
})

describe('image more menu', () => {
  it('lists preview, aligns, separator, reset size and delete in product order', () => {
    const selected = vi.fn()
    const template = contextMenuTemplate(
      { kind: 'image', align: 'center', hasWidth: true, editable: true },
      selected
    )
    expect(template.map((item) => item.label ?? item.type)).toEqual([
      '预览',
      '左对齐',
      '居中对齐',
      '右对齐',
      'separator',
      '调整尺寸…',
      '原始大小',
      '删除'
    ])
    expect(template.find((item) => item.id === 'image-align-center')?.checked).toBe(true)
    expect(template.find((item) => item.id === 'image-align-left')?.checked).toBe(false)
    expect(template.every((item) => item.enabled !== false)).toBe(true)
    template
      .find((item) => item.id === 'image-delete')
      ?.click?.({} as never, undefined, {} as never)
    expect(selected).toHaveBeenCalledWith('image-delete')
  })

  it('keeps only preview usable when read-only, and reset size needs a written width', () => {
    const readOnly = contextMenuTemplate(
      { kind: 'image', align: 'left', hasWidth: true, editable: false },
      vi.fn()
    )
    expect(
      readOnly
        .filter((item) => item.type !== 'separator' && item.enabled !== false)
        .map((item) => item.id)
    ).toEqual(['image-preview'])
    const noWidth = contextMenuTemplate(
      { kind: 'image', align: 'left', hasWidth: false, editable: true },
      vi.fn()
    )
    expect(noWidth.find((item) => item.id === 'image-reset-size')?.enabled).toBe(false)
  })

  it('offers pull for online images and push for local ones only when the image bed is ready', () => {
    const ids = (
      request: Partial<{ remote: boolean; local: boolean; editable: boolean }>,
      ready: boolean
    ) =>
      contextMenuTemplate(
        { kind: 'image', align: 'left', hasWidth: false, editable: true, ...request },
        vi.fn(),
        'darwin',
        () => ready
      ).map((item) => item.id)

    expect(ids({ remote: true }, true)).toContain('image-pull-remote')
    expect(ids({ remote: true }, true)).not.toContain('image-push-local')
    expect(ids({ local: true }, true)).toContain('image-push-local')
    expect(ids({ local: true }, true)).not.toContain('image-pull-remote')
    expect(ids({ local: true }, false)).not.toContain('image-push-local')
    expect(ids({ remote: true, editable: false }, true)).not.toContain('image-pull-remote')
    expect(ids({}, true)).not.toContain('image-push-local')
  })

  it('offers copy and export right after preview, even when read-only', () => {
    const template = contextMenuTemplate(
      { kind: 'image', align: 'left', hasWidth: false, editable: false, copyable: true },
      vi.fn()
    )
    expect(template.slice(0, 3).map((item) => item.id)).toEqual([
      'image-preview',
      'image-copy',
      'image-export'
    ])
    expect(template.slice(0, 3).every((item) => item.enabled !== false)).toBe(true)
  })
})
