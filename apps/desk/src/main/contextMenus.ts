import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'

import type { ContextMenuAction, ContextMenuRequest } from '../shared/contracts'
import { imageBedReady } from './imageBed'
import { popupForChoice } from './menuPopup'
import { loadSettings } from './settings'

export function contextMenuTemplate(
  request: ContextMenuRequest,
  select: (action: ContextMenuAction) => void,
  platform: NodeJS.Platform = process.platform,
  canPushToImageBed: () => boolean = imageBedReady
): MenuItemConstructorOptions[] {
  const primary = platform === 'darwin' ? '⌘' : 'Ctrl'
  const revealLabel =
    platform === 'darwin'
      ? '在 Finder 中显示'
      : platform === 'win32'
        ? '在文件资源管理器中显示'
        : '打开所在文件夹'
  const item = (
    id: ContextMenuAction,
    label: string,
    accelerator?: string
  ): MenuItemConstructorOptions => ({
    id,
    label,
    accelerator,
    // These shortcuts are handled by TabShortcutResolver; the menu only displays them.
    registerAccelerator: false,
    click: () => select(id)
  })
  if (request.kind === 'toc') {
    return [
      { ...item('toc-refresh', '手动刷新'), enabled: !request.loading },
      item('toc-toggle-numbering', request.showIndex ? '隐藏编号' : '显示编号'),
      item('toc-toggle-all', request.allCollapsed ? '展开全部' : '折叠全部')
    ]
  }
  if (request.kind === 'git') {
    const enabled = request.initialized && !request.busy
    return [
      { ...item('git-refresh', '刷新 Git 状态'), enabled: !request.busy },
      { ...item('git-pull', '拉取远端更新'), enabled },
      { ...item('git-publish', '提交并推送'), enabled }
    ]
  }
  const creationAndDeletion: MenuItemConstructorOptions[] = [
    { type: 'separator' },
    item('add-before', '在上方添加'),
    item('add-after', '在下方添加'),
    { type: 'separator' },
    item('request-delete', '永久删除')
  ]
  if (request.kind === 'group') {
    return [item('rename', '重命名'), ...creationAndDeletion]
  }
  if (request.kind === 'image') {
    const editable = request.editable
    const align = (
      id: ContextMenuAction,
      label: string,
      value: typeof request.align
    ): MenuItemConstructorOptions => ({
      ...item(id, label),
      type: 'checkbox',
      checked: request.align === value,
      enabled: editable
    })
    // 条件不满足时整项不出现（不做灰显占位）
    const transfer: MenuItemConstructorOptions[] = []
    if (editable && request.remote) transfer.push(item('image-pull-remote', '拉到本地'))
    if (editable && request.local && canPushToImageBed()) {
      transfer.push(item('image-push-local', '推到图床'))
    }
    const share: MenuItemConstructorOptions[] = request.copyable
      ? [item('image-copy', '复制图片'), item('image-export', '导出…')]
      : []
    return [
      item('image-preview', '预览'),
      ...share,
      align('image-align-left', '左对齐', 'left'),
      align('image-align-center', '居中对齐', 'center'),
      align('image-align-right', '右对齐', 'right'),
      { type: 'separator' },
      { ...item('image-resize', '调整尺寸…'), enabled: editable },
      { ...item('image-reset-size', '原始大小'), enabled: editable && request.hasWidth },
      ...transfer,
      { ...item('image-delete', '删除'), enabled: editable }
    ]
  }
  if (request.kind === 'code-group-tab') {
    return [item('rename', '重命名'), item('request-delete', '删除代码块')]
  }
  if (request.kind === 'note-layout') {
    const rows: MenuItemConstructorOptions[] = [
      item('toggle-page-width', request.pageWidth === 'wide' ? '标准页宽' : '超宽显示')
    ]
    if (request.outline) {
      rows.push(item('toggle-outline', request.outline === 'hidden' ? '显示目录' : '隐藏目录'))
    }
    rows.push(item('select-note-assets', '资源'), item('select-note-settings', '设置'))
    return rows
  }
  const pinLabel = request.pinned ? '解除固定' : '固定'
  if (request.kind === 'note') {
    return [
      item('add-to-agent', '添加到对话'),
      { type: 'separator' },
      item('copy-path', '复制路径'),
      item('reveal-file', revealLabel),
      item('toggle-pin', pinLabel),
      item('toggle-toc-pin', request.tocPinned ? '取消置顶' : '置顶'),
      { type: 'separator' },
      item('open-split', '在右侧打开'),
      item('show-note-assets', '显示本笔记资源'),
      item('show-history', '历史版本'),
      item('rename', '重命名'),
      item('reindex', '修改索引'),
      item('toggle-done', request.completed ? '标记为未完成' : '标记为完成'),
      item('open-ide', `在 ${loadSettings().ide === 'cursor' ? 'Cursor' : 'VSCode'} 中打开`),
      ...(request.siteUrl ? [item('open-deployed-site', '在部署站点中打开')] : []),
      ...(request.githubUrl ? [item('open-github-file', '在 GitHub 中打开')] : []),
      ...creationAndDeletion
    ]
  }
  // Electron accelerators cannot represent multi-step chords. Keep those hints in
  // the label while using the native accelerator column for single-step shortcuts.
  const template: MenuItemConstructorOptions[] = [
    { ...item('close', '关闭', 'CommandOrControl+W'), enabled: !request.pinned },
    { ...item('close-others', '关闭其它 tab'), enabled: request.othersClosable !== false },
    item('close-saved', `关闭已保存笔记    ${primary} K U`),
    item('close-all', `全部关闭    ${primary} K W`),
    item('close-web', '关闭所有网页 tab')
  ]
  if (request.tabType === 'note') {
    template.push(
      { type: 'separator' },
      item('add-to-agent', '添加到对话'),
      item('copy-path', '复制路径', 'Alt+CommandOrControl+C'),
      item('reveal-file', revealLabel, 'Alt+CommandOrControl+R'),
      item('reveal-toc', '在目录列表中显示'),
      item('show-note-assets', '显示本笔记资源')
    )
  }
  template.push({ type: 'separator' }, item('toggle-pin', `${pinLabel}    ${primary} K ⇧ Enter`))
  return template
}

export function showContextMenu(
  window: BrowserWindow,
  request: ContextMenuRequest
): Promise<ContextMenuAction | null> {
  let chosen: ContextMenuAction | null = null
  const menu = Menu.buildFromTemplate(
    contextMenuTemplate(request, (action) => {
      chosen = action
    })
  )
  return popupForChoice(menu, window, () => chosen)
}
