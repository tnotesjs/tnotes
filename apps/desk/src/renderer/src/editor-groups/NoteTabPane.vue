<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

import UiTooltip from '../components/UiTooltip.vue'
import NoteDoneToggle from '../components/NoteDoneToggle.vue'
import KbPathBreadcrumb from './KbPathBreadcrumb.vue'
import NoteFormatToolbar from './NoteFormatToolbar.vue'
import NoteViewToggle from './NoteViewToggle.vue'
import NoteAssetsPanel from './NoteAssetsPanel.vue'
import LivePreviewEditor from '../livePreview/LivePreviewEditor.vue'
import { documentHasHeadings } from '../livePreview/outline'
import {
  frontmatterDescriptionChange,
  readFrontmatterFields
} from '../livePreview/frontmatterFields'
import { useEditorStore } from '../stores/editor'
import { useWorkspaceStore } from '../stores/workspace'
import { resultValue } from '../stores/workspace/helpers'
import { useAgentStore } from '../agent/agentStore'

import { registerHeadingFoldRunner } from '../commands/headingFoldBridge'
import { registerHeadingNumberActions } from '../commands/headingNumberBridge'
import { registerViewToggleRunner } from '../commands/viewToggleBridge'
import {
  clearSelection,
  invalidateSelection,
  reportSelection,
  type EditorSelectionAnchor,
  type EditorSelectionPayload,
  type SelectionReportIdentity
} from '../selection/selectionReporter'
import {
  pinnedContext,
  reportPinValidation,
  revalidatePinFromDisk
} from '../context/pinnedContextStore'
import { findTab } from './layoutModel'
import { validateTextAnchor } from '../selection/pinnedAnchorCheck'
import { insertableImageMarkdown } from './noteAssets'
import { pastedImageMarkdown } from '../editor/markdown/pasteImageWidth'
import { insertExcalidrawCanvas } from '../editor/excalidraw/insertCanvas'
import { HEADING_NUMBER_DEFAULT_MAX_DEPTH } from '../../../shared/headingNumbering'
import { formatNoteCommitTime } from '../../../shared/noteCommitTime'

import type { NoteEditorTab, NoteViewMode } from '../../../shared/contracts'
import type { HeadingFoldCommand } from '../livePreview/headingFold'

interface MarkdownEditorHandle {
  insertTextAt(text: string, position?: number): void
  beginImageUpload?(position: number, label: string): number
  finishImageUpload?(id: number, markdown: string): boolean
  finishImageUploads?(ids: number[], markdown: string): boolean
  cancelImageUpload?(id: number): void
  /** 跳到指定行（1-based）并聚焦。 */
  revealLine?(line: number): boolean
  revealReference?(rawPath: string): boolean
  wrapSelection(prefix: string, suffix: string, placeholder?: string): void
  prefixSelection(prefix: string): void
  setLinePrefix(prefix: string): void
  insertTable(): void
  addHeadingNumbers(maxDepth: number): void
  removeHeadingNumbers(): void
  applyHeadingFold?(command: HeadingFoldCommand): boolean
  /** 采集当前选区（偏移就是源码偏移，两种视图一致） */
  selectionCapture?(): EditorSelectionPayload | null
  /** 可固定的选区（采集结果 + 可校验锚点）；拿不到锚点时返回 null */
  pinnableSelection?(): { capture: EditorSelectionPayload; anchor: EditorSelectionAnchor } | null
  /** 校验固定锚点；返回 null 表示当前视图验不了（交给内容级兜底） */
  validatePinnedAnchor?(
    anchor: EditorSelectionAnchor,
    expected: string
  ): { valid: boolean; reason?: string } | null
  /** 「查看」固定上下文：重新选出固定时的范围并滚到可见 */
  revealPinnedAnchor?(anchor: EditorSelectionAnchor): boolean
  flush(): void
  /** 侧栏改 description 时走编辑器事务，保留撤销栈 */
  getView?: () => {
    state: { doc: { toString(): string; length: number } }
    dispatch(tr: {
      changes: { from: number; to: number; insert: string }
      scrollIntoView?: boolean
    }): void
  } | null
}

const props = defineProps<{ tab: NoteEditorTab; groupId: string; active: boolean }>()
const editor = useEditorStore()
const workspace = useWorkspaceStore()
const showNoteTitle = computed(() => workspace.settings?.showNoteTitle !== false)
const key = computed(() => `${props.tab.knowledgeBaseId}:${props.tab.noteUuid}`)
const session = computed(() =>
  workspace.getDocumentSession(props.tab.knowledgeBaseId, props.tab.noteUuid)
)

const noteCharCount = computed(() => session.value?.content.length ?? 0)
const lastCommitAt = ref<number | null | undefined>(undefined)
const lastCommitText = computed(() => {
  if (lastCommitAt.value === undefined) return '—'
  if (lastCommitAt.value === null) return '未提交'
  return formatNoteCommitTime(lastCommitAt.value)
})
let lastCommitSeq = 0

async function refreshLastCommitTime(knowledgeBaseId: string, noteIndex: string): Promise<void> {
  const fetcher = window.desk?.notes?.lastCommitTime
  if (!fetcher) {
    lastCommitAt.value = null
    return
  }
  const seq = ++lastCommitSeq
  try {
    const res = await fetcher(knowledgeBaseId, noteIndex)
    if (seq !== lastCommitSeq) return
    lastCommitAt.value = res.ok ? res.value : null
  } catch {
    if (seq === lastCommitSeq) lastCommitAt.value = null
  }
}

watch(
  () =>
    [
      props.tab.knowledgeBaseId,
      session.value?.document.index ?? '',
      workspace.gitStates[props.tab.knowledgeBaseId]
    ] as const,
  ([kbId, noteIndex]) => {
    if (!kbId || !noteIndex) {
      lastCommitAt.value = undefined
      return
    }
    void refreshLastCommitTime(kbId, noteIndex)
  },
  { immediate: true }
)

/**
 * 标题编号左侧的「完成」开关（与目录树里的圆点同一个组件）。
 *
 * 状态直接读会话里的 `document.config.done` —— 主进程就是从 TOC 取的这一位，
 * 切换完成后 `toggleDone` 会把新的 `mutation.note` 同时写回会话与整棵树，两边天然同步，
 * 不必再遍历 TOC 找节点。只读时置灰（与同排其它按钮一致）。
 */
const noteDone = computed(() => session.value?.document.config.done === true)
const noteDoneDisabled = computed(() => Boolean(session.value?.document.readOnly))

async function toggleNoteDone(): Promise<void> {
  if (!session.value) return
  await workspace.toggleDone({ uuid: props.tab.noteUuid, completed: noteDone.value })
}

/** 可视化与源码是同一个编辑器实例的两种显示 */
const markdownEditor = ref<MarkdownEditorHandle | null>(null)
// 标题编号深度生效值：库级约定（tnotes.json）→ desk 全局 → 内置默认
const headingNumberMaxDepth = computed(
  () =>
    workspace.overview.allKnowledgeBases.find((kb) => kb.id === props.tab.knowledgeBaseId)
      ?.headingNumberMaxDepth ??
    workspace.settings?.headingNumberMaxDepth ??
    HEADING_NUMBER_DEFAULT_MAX_DEPTH
)
const lineBreaks = computed(
  () =>
    workspace.overview.allKnowledgeBases.find((kb) => kb.id === props.tab.knowledgeBaseId)
      ?.lineBreaks ?? 'commonmark'
)
/** 侧边属性栏开关：复用 tab.noteAssetsVisible（目录右键「本笔记资源」也会打开） */
const propertiesOpen = computed(() => {
  const located = findTab(editor.layout, props.tab.id)
  const tab = located?.tab.type === 'note' ? located.tab : props.tab
  return tab.noteAssetsVisible === true
})

const outlineVisible = computed(() => {
  const located = findTab(editor.layout, props.tab.id)
  const tab = located?.tab.type === 'note' ? located.tab : props.tab
  return tab.outlineVisible !== false
})

const hasOutlineHeadings = ref(false)
let outlineHeadingTimer: ReturnType<typeof setTimeout> | null = null

watch(
  () => session.value?.content ?? '',
  (content, previous) => {
    if (outlineHeadingTimer) clearTimeout(outlineHeadingTimer)
    const apply = (): void => {
      outlineHeadingTimer = null
      hasOutlineHeadings.value = documentHasHeadings(content)
    }
    if (previous === undefined) {
      apply()
      return
    }
    outlineHeadingTimer = setTimeout(apply, 200)
  },
  { immediate: true }
)

const frontmatterFields = computed(() => readFrontmatterFields(session.value?.content ?? ''))
const descriptionDraft = ref('')
const descriptionFocused = ref(false)
const descriptionEl = ref<HTMLTextAreaElement | null>(null)
/** 最近一次已经交给编辑器的描述。文档若变成别的值，输入框要改跟源码。 */
let lastCommittedDescription = ''
let descriptionCommitQueued = false
/** 侧栏页签：打开时默认「设置」 */
const sideTab = ref<'settings' | 'assets'>('settings')

function mirrorDescription(value: string): void {
  descriptionDraft.value = value
  lastCommittedDescription = value
  const field = descriptionEl.value
  if (!field || field.value === value) return
  field.value = value
}

watch(
  () => frontmatterFields.value.description,
  (value) => {
    const field = descriptionEl.value
    const editing = descriptionFocused.value || (field != null && document.activeElement === field)
    // 这一轮按键还没写进文档时，不要用旧描述盖住输入框。
    // 文档里的描述已经和刚提交的草稿不同，说明保存或外部同步改过，输入框要跟着源码走。
    if (
      editing &&
      (descriptionCommitQueued || descriptionDraft.value !== lastCommittedDescription)
    ) {
      return
    }
    mirrorDescription(value)
  },
  { immediate: true }
)

watch(
  propertiesOpen,
  (open) => {
    if (!open) return
    void nextTick(() => {
      if (descriptionFocused.value || descriptionCommitQueued) return
      mirrorDescription(frontmatterFields.value.description)
    })
  },
  { immediate: true }
)

watch(key, () => {
  descriptionFocused.value = false
  mirrorDescription(readFrontmatterFields(session.value?.content ?? '').description)
  sideTab.value = 'settings'
})

const docHeadEl = document.createElement('div')
docHeadEl.className = 'cm-lp-doc-head'

watch(
  showNoteTitle,
  (shown) => {
    docHeadEl.classList.toggle('is-hidden', !shown)
  },
  { immediate: true }
)

const titleInput = ref<HTMLInputElement | null>(null)
const editingTitle = ref(false)
const titleDraft = ref('')
const renaming = ref(false)
const headingLevel = ref<number | null>(null)
const formatDisabled = computed(() => !session.value?.document || session.value.document.readOnly)

watch(key, () => {
  editingTitle.value = false
})

watch(
  () =>
    props.active &&
    editor.titleEditNote?.knowledgeBaseId === props.tab.knowledgeBaseId &&
    editor.titleEditNote?.noteUuid === props.tab.noteUuid &&
    Boolean(session.value?.document) &&
    !session.value?.document.readOnly,
  async (shouldEdit) => {
    if (!shouldEdit || renaming.value) return
    if (!editor.consumeTitleEdit(props.tab.knowledgeBaseId, props.tab.noteUuid)) return
    await editTitle()
  },
  { flush: 'post', immediate: true }
)

/* ------------------------------------------------------------------ */
/* 本机 MCP：选区快照上报（渲染端是快照的唯一来源）                     */
/* ------------------------------------------------------------------ */

/** 是否"当前活动编辑器"：活动标签 + 活动分组都满足才行（后台挂载的编辑器不许覆盖） */
const isActiveEditor = computed(() => props.active && editor.activeGroupId === props.groupId)

/**
 * 快照归属者：分组 + 标签。
 *
 * 切换活动分组时"新活动编辑器上报"与"旧编辑器失效"在同一个 tick 里排队执行、顺序不保证；
 * 上报模块只允许归属者清空，所以旧编辑器不会把新编辑器刚采集的选区抹掉。
 */
const selectionOwner = computed(() => `${props.groupId}:${props.tab.id}`)

const hasUnsavedChanges = computed(() => Boolean(session.value?.dirty))

/** 快照的身份部分：笔记 / 知识库 / 编辑器状态，必须来自同一次读取（原子） */
const selectionIdentity = computed<SelectionReportIdentity | null>(() => {
  const document = session.value?.document
  const kb = workspace.knowledgeBase
  if (!document || !kb || kb.id !== props.tab.knowledgeBaseId) return null
  const collector = props.tab.viewMode === 'source' ? 'source' : 'visual'
  return {
    knowledgeBase: { id: kb.id, name: kb.displayName || kb.name, rootPath: kb.rootPath },
    note: { id: document.uuid, title: document.title, absolutePath: document.filePath },
    editor: {
      viewMode: props.tab.viewMode,
      contentSource: hasUnsavedChanges.value ? 'draft' : 'disk',
      hasUnsavedChanges: hasUnsavedChanges.value,
      revision: document.revision,
      collector
    }
  }
})

/** 编辑器报告选区变化：只有活动编辑器才写入快照 */
function handleEditorSelection(payload: EditorSelectionPayload): void {
  const identity = selectionIdentity.value
  if (!identity || !isActiveEditor.value) return
  useAgentStore().setSelection(
    payload.empty
      ? null
      : {
          knowledgeBaseId: identity.knowledgeBase.id,
          noteUuid: identity.note.id,
          text: payload.selectedText,
          range: payload.range
        }
  )
  if (payload.empty) {
    clearSelection(selectionOwner.value, identity.note.id)
    return
  }
  reportSelection(selectionOwner.value, identity, payload)
}

/** 主动采集一次（切回本标签、挂载完成、外部刷新后调用） */
function refreshSelection(): void {
  if (!isActiveEditor.value) return
  const payload = markdownEditor.value?.selectionCapture?.()
  if (payload) handleEditorSelection(payload)
}

// 切笔记：旧快照立刻失效（新笔记要等它自己的有效选区）
watch(key, (_next, previous) => {
  if (previous && previous !== key.value)
    invalidateSelection(selectionOwner.value, '切换到另一篇笔记')
  void nextTick(refreshSelection)
})

// 活动编辑器易主：本编辑器成为活动方时重新采集；不再是活动方时让旧快照失效
watch(isActiveEditor, (active, wasActive) => {
  if (active) {
    void nextTick(refreshSelection)
    return
  }
  if (wasActive) invalidateSelection(selectionOwner.value, '切换到其它编辑器')
})

// 磁盘内容被外部改动：编辑器内容与磁盘不再一致，范围不可信
watch(
  () => session.value?.externalConflict,
  (conflict) => {
    if (conflict) invalidateSelection(selectionOwner.value, '磁盘内容已被外部修改')
  }
)

/** 标题折叠命令的执行者：命令面板只认识 `runHeadingFold`，交给当前编辑器。 */
watch(
  [markdownEditor, () => props.active, headingNumberMaxDepth],
  () => {
    // 非活动标签页不碰 runner：它可能正被别的标签页注册着
    if (!props.active) return
    const handle = markdownEditor.value
    registerHeadingFoldRunner(
      handle?.applyHeadingFold ? (command) => handle.applyHeadingFold?.(command) ?? false : null
    )
    registerHeadingNumberActions(
      handle?.addHeadingNumbers
        ? {
            add: () => handle.addHeadingNumbers(headingNumberMaxDepth.value),
            remove: () => handle.removeHeadingNumbers()
          }
        : null
    )
  },
  { immediate: true }
)

/* ------------------------------------------------------------------ */
/* 固定选区上下文（临时固定给 Agent 用，不跟随活动选区）               */
/* ------------------------------------------------------------------ */

/**
 * 这个标签页是不是当前固定上下文的来源。
 *
 * 归属记的是「分组 + 标签」（DTO 里都存着），但判定只认**标签 id**：
 * 拆分 / 拖拽会重建分组，分组 id 变了并不代表来源标签被关掉；
 * 反过来，同一笔记的**另一份**标签 id 不同，不会被误清。
 */
const pinOwner = computed(() => {
  const context = pinnedContext.value
  if (!context?.owner) return null
  return context.owner.tabId === props.tab.id ? context : null
})

/**
 * 校验固定上下文是否仍然有效。
 *
 * 触发点：内容变化（revision）、磁盘被外部改动、切视图、编辑器重建、固定状态变化 ——
 * **不只监听光标选区**。当前视图能精确校验就用精确锚点；视图不匹配时退到内容级
 * （固定时那段文字还得在当前文档里找得到），绝不假装有效。
 */
async function validatePinnedContext(): Promise<void> {
  const context = pinOwner.value
  if (!context || context.state !== 'pinned' || !context.anchor || !context.pinId) return
  const expected = context.selection?.selectedText ?? ''
  const precise = markdownEditor.value?.validatePinnedAnchor?.(context.anchor, expected) ?? null
  if (precise) {
    if (!precise.valid) await reportPinValidation(context.pinId, false, precise.reason)
    return
  }
  // 当前视图验不了这个锚点（例如固定在可视化、现在在源码视图）：用**位置锚**校验，
  // 只认"同一偏移范围上还是不是同一段文字" —— 不做全文搜索，
  // 否则"A 前插入内容导致坐标变化"会因为还能搜到而逃过校验。
  const text = session.value?.content ?? ''
  const positional = validateTextAnchor(text, context.anchor)
  if (!positional) {
    await reportPinValidation(
      context.pinId,
      false,
      '固定锚点缺少可校验的位置信息，无法确认它还在原处'
    )
    return
  }
  if (!positional.valid) await reportPinValidation(context.pinId, false, positional.reason)
}

watch(
  () => [session.value?.content, session.value?.document.revision, session.value?.dirty],
  () => void validatePinnedContext()
)
watch(pinnedContext, () => void validatePinnedContext())
watch(
  () => session.value?.externalConflict,
  (conflict) => {
    const context = pinOwner.value
    if (!conflict || !context) return
    // 外部改了来源笔记：请主进程按**磁盘内容**复核（草稿固定不看磁盘），
    // 对不上就明确失效——不拿编辑器里的旧内容当作"还有效"
    if (context.state === 'pinned' && context.pinId) {
      void revalidatePinFromDisk(context.pinId, props.tab.knowledgeBaseId, props.tab.noteUuid).then(
        () => validatePinnedContext()
      )
      return
    }
    void validatePinnedContext()
  }
)
watch(
  () => props.tab.viewMode,
  () => {
    // 切视图本身**不失效**：等新编辑器挂载好再按新视图校验一次
    void nextTick(validatePinnedContext)
  }
)

// 「查看」固定上下文：来源标签页收到请求后把固定时的范围重新选出来
watch(
  () => editor.revealRequest,
  (request) => {
    if (!request || request.tabId !== props.tab.id) return
    void nextTick(() => {
      markdownEditor.value?.revealPinnedAnchor?.(request.anchor)
    })
  }
)

// 视图开关（⌘K V）的执行者：同样只认当前活动编辑器
let unregisterViewRunner: (() => void) | null = null
watch(
  isActiveEditor,
  (active) => {
    if (!active) return
    unregisterViewRunner?.()
    unregisterViewRunner = registerViewToggleRunner(toggleMode)
  },
  { immediate: true }
)

onUnmounted(() => {
  if (outlineHeadingTimer) clearTimeout(outlineHeadingTimer)
  if (props.active) registerHeadingFoldRunner(null)
  if (props.active) registerHeadingNumberActions(null)
  if (props.active) registerViewToggleRunner(null)
  unregisterViewRunner?.()
  unregisterViewRunner = null
  // 关闭**来源标签**→ 固定失效（不静默回到实时选区）。
  // 注意：拆分 / 拖拽会重建分组并让面板重建（unmount 不代表标签被关），
  // 所以这里要确认"标签真的不在布局里了"才失效。
  const context = pinOwner.value
  if (context?.state === 'pinned' && context.pinId) {
    const located = findTab(editor.layout, props.tab.id)
    const stillOpen = located?.tab.type === 'note' && located.tab.noteUuid === props.tab.noteUuid
    if (!stillOpen) {
      void reportPinValidation(context.pinId, false, '固定上下文的来源标签已关闭')
    }
  }
  if (isActiveEditor.value) invalidateSelection(selectionOwner.value, '关闭了笔记标签')
})

async function editTitle(): Promise<void> {
  if (!session.value || session.value.document.readOnly || renaming.value) return
  titleDraft.value = session.value.document.title
  editingTitle.value = true
  await nextTick()
  titleInput.value?.focus()
  titleInput.value?.select()
}

async function commitTitle(): Promise<void> {
  if (!editingTitle.value) return
  editingTitle.value = false
  const title = titleDraft.value.trim()
  if (!title || title === session.value?.document.title) return
  const { knowledgeBaseId, noteUuid } = props.tab
  renaming.value = true
  try {
    await workspace.renameNote(knowledgeBaseId, noteUuid, title)
  } catch (cause) {
    workspace.error = cause instanceof Error ? cause.message : String(cause)
  } finally {
    renaming.value = false
  }
}

function onTitleKeydown(event: KeyboardEvent): void {
  // Enter used to confirm a Chinese IME candidate must not submit the name.
  if (event.isComposing) return
  if (event.key === 'Enter') {
    event.preventDefault()
    void commitTitle()
    titleInput.value?.blur()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    editingTitle.value = false
  }
}

onMounted(() => {
  // 编辑器还没把标题挂进滚动区时（测试里的 stub），先放到文档里，避免标题无处安放。
  if (!docHeadEl.isConnected) document.body.append(docHeadEl)
  void workspace.ensureDocument(props.tab.knowledgeBaseId, props.tab.noteUuid)
  // 编辑器重建 / 重新打开笔记后也要校验固定上下文
  void nextTick(validatePinnedContext)
})

/**
 * 视图开关的提示：只有一个图标，显示的是当前视图。
 * 点一下切到另一个视图，图标跟着换成那一侧。
 */
/** 整体开关：当前是可视化就切源码，当前是源码就切可视化 */
function toggleMode(): void {
  setMode(props.tab.viewMode === 'source' ? 'visual' : 'source')
}

function setMode(mode: NoteViewMode): void {
  if (mode === props.tab.viewMode) return
  editor.setNoteViewMode(props.tab.id, mode)
}

/** 编辑器内容变化：所写即所存，保存时不改用户没动过的字符 */
function updateContent(content: string): void {
  workspace.updateDocumentContent(key.value, content)
}

function activate(): void {
  editor.activate(props.groupId, props.tab.id)
}

async function insertCanvas(): Promise<void> {
  if (formatDisabled.value) return
  await insertExcalidrawCanvas({
    knowledgeBaseId: props.tab.knowledgeBaseId,
    noteUuid: props.tab.noteUuid,
    insertTextAt: (text) => markdownEditor.value?.insertTextAt(text)
  })
}

/** 系统菜单：页宽、目录、资源、设置。文案由主进程按当前状态生成。 */
async function showLayoutMenu(): Promise<void> {
  try {
    const action = resultValue(
      await window.desk.app.showContextMenu({
        kind: 'note-layout',
        pageWidth: props.tab.pageWidth,
        outline: hasOutlineHeadings.value ? (outlineVisible.value ? 'shown' : 'hidden') : null
      })
    )
    if (action === 'toggle-page-width') editor.toggleNotePageWidth(props.tab.id)
    else if (action === 'toggle-outline') editor.toggleNoteOutlineVisible(props.tab.id)
    else if (action === 'select-note-assets') openSide('assets')
    else if (action === 'select-note-settings') openSide('settings')
  } catch (cause) {
    workspace.error = cause instanceof Error ? cause.message : String(cause)
  }
}

/** 资源 / 设置：已经开在这一页就关掉，否则打开并切到这一页 */
function openSide(tab: 'settings' | 'assets'): void {
  if (propertiesOpen.value && sideTab.value === tab) {
    closeProperties()
    return
  }
  sideTab.value = tab
  editor.setNoteAssetsVisible(props.tab.id, true)
}

function closeProperties(): void {
  editor.setNoteAssetsVisible(props.tab.id, false)
}

function descriptionValue(target: EventTarget | null): string {
  const raw = target instanceof HTMLTextAreaElement ? target.value : descriptionDraft.value
  return raw.replace(/[\r\n]+/g, ' ')
}

function onDescriptionFocus(): void {
  descriptionFocused.value = true
}

function scheduleDescriptionCommit(): void {
  if (descriptionCommitQueued) return
  descriptionCommitQueued = true
  queueMicrotask(() => {
    descriptionCommitQueued = false
    commitDescription()
  })
}

function onDescriptionInput(event: Event): void {
  const single = descriptionValue(event.target)
  if (event.target instanceof HTMLTextAreaElement && event.target.value !== single) {
    event.target.value = single
  }
  descriptionDraft.value = single
  descriptionFocused.value = true
  // 每个字母都立刻改文档时，文档回写会赶在下一个字母之前把输入框盖掉。
  // 同一帧里的按键合成一次再写入。
  scheduleDescriptionCommit()
}

function onDescriptionBlur(event: FocusEvent): void {
  descriptionCommitQueued = false
  descriptionDraft.value = descriptionValue(event.target)
  commitDescription()
  void nextTick(() => {
    if (descriptionEl.value && document.activeElement === descriptionEl.value) return
    descriptionFocused.value = false
    mirrorDescription(frontmatterFields.value.description)
  })
}

/** 侧栏改摘要：只替换 frontmatter 里 description 那一行，经编辑器事务写入 */
function commitDescription(): void {
  if (session.value?.document.readOnly) return
  const view = markdownEditor.value?.getView?.()
  const current = view?.state.doc.toString() ?? session.value?.content ?? ''
  const change = frontmatterDescriptionChange(current, descriptionDraft.value)
  lastCommittedDescription = descriptionDraft.value
  if (!change) return
  if (view) {
    const field = descriptionEl.value
    const keepFocus = document.activeElement === field
    view.dispatch({ changes: change, scrollIntoView: false })
    if (keepFocus && field && document.activeElement !== field) field.focus({ preventScroll: true })
    const after = view.state.doc.toString()
    if (after === current) {
      workspace.error = '描述未能写入 frontmatter，请在源码中手动添加'
    }
    return
  }
  workspace.updateDocumentContent(
    key.value,
    current.slice(0, change.from) + change.insert + current.slice(change.to)
  )
}

/** 资源面板：把已有资源一键插入当前笔记（初版只图片，走与粘贴同一条插入路径） */
function insertAssetReference(relPath: string): void {
  if (session.value?.document.readOnly) return
  const noteRelPath = session.value?.document.relPath ?? ''
  const markdown = insertableImageMarkdown(noteRelPath, relPath)
  if (!markdown) {
    workspace.error = `该类型暂不支持一键插入：${relPath}`
    return
  }
  markdownEditor.value?.insertTextAt(`${markdown}\n`)
}

/** 资源面板：定位笔记里的引用（选中源码里的那一段） */
function locateAssetReference(rawPath: string): void {
  const found = markdownEditor.value?.revealReference?.(rawPath) ?? false
  if (!found) workspace.status = `没有在正文里找到这处引用：${rawPath}`
}

async function pasteImage(file: File, insertAt: number[]): Promise<void> {
  const targetEditor = markdownEditor.value
  const label =
    workspace.settings?.imageUpload.defaultTarget === 'github' ? '正在上传到图床' : '正在保存图片'
  const uploadIds = insertAt.map(
    (position) => targetEditor?.beginImageUpload?.(position, label) ?? -1
  )
  try {
    const attachment = await workspace.uploadImage(
      props.tab.knowledgeBaseId,
      props.tab.noteUuid,
      file
    )
    const markdown = await pastedImageMarkdown(file, attachment.markdownPath)
    const placed = targetEditor?.finishImageUploads?.(
      uploadIds.filter((id) => id >= 0),
      markdown
    )
    if (!placed) {
      for (const position of [...insertAt].reverse()) targetEditor?.insertTextAt(markdown, position)
    }
  } catch (cause) {
    for (const id of uploadIds) {
      if (id >= 0) targetEditor?.cancelImageUpload?.(id)
    }
    workspace.error = cause instanceof Error ? cause.message : String(cause)
  }
}

function openLink(url: string): void {
  try {
    editor.openWeb(url)
  } catch (cause) {
    workspace.error = cause instanceof Error ? cause.message : String(cause)
  }
}
</script>

<template>
  <div v-if="session" class="note-pane" @mousedown="activate">
    <div v-if="session.externalConflict" class="conflict-banner">
      <span>磁盘内容已经变化，Desk 没有覆盖你的编辑。</span>
      <button type="button" @click="workspace.reloadCurrentDocument">载入磁盘</button>
      <button type="button" @click="workspace.keepEditorAgainstDisk">保留编辑内容</button>
    </div>

    <div class="document-toolbar">
      <div class="document-path">
        <KbPathBreadcrumb
          v-if="workspace.settings?.showPathBreadcrumb !== false"
          :knowledge-base-id="tab.knowledgeBaseId"
          :rel-path="session.document.relPath"
          :fallback-name="tab.knowledgeBaseName"
        />
      </div>

      <NoteFormatToolbar
        :editor="markdownEditor"
        :disabled="formatDisabled"
        :active="active"
        :heading-level="headingLevel"
        @insert-canvas="insertCanvas"
      />
      <div class="layout-toggles">
        <NoteViewToggle :view-mode="tab.viewMode" @toggle="toggleMode" />
        <UiTooltip label="更多" align="end">
          <button
            type="button"
            class="layout-more"
            data-testid="note-layout-menu"
            aria-label="更多"
            aria-haspopup="menu"
            :class="{ active: propertiesOpen }"
            @click="showLayoutMenu"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="5" cy="12" r="1.35" />
              <circle cx="12" cy="12" r="1.35" />
              <circle cx="19" cy="12" r="1.35" />
            </svg>
          </button>
        </UiTooltip>
      </div>
    </div>

    <div class="note-body">
      <div class="note-editor-area">
        <LivePreviewEditor
          :key="key"
          ref="markdownEditor"
          class="editor-surface"
          :document-head="docHeadEl"
          :content="session.content"
          :mode="tab.viewMode"
          :read-only="session.document.readOnly"
          :knowledge-base-id="tab.knowledgeBaseId"
          :note-uuid="tab.noteUuid"
          :line-breaks="lineBreaks"
          :note-rel-path="session.document.relPath"
          :active="active"
          :page-width="tab.pageWidth"
          :outline-visible="outlineVisible"
          @change="updateContent"
          @open-link="openLink"
          @open-note="workspace.openNoteByUuid(tab.knowledgeBaseId, $event)"
          @paste-image="pasteImage"
          @insert-canvas="insertCanvas"
          @heading-level-change="headingLevel = $event"
          @selection-change="handleEditorSelection"
        />
      </div>
      <aside
        v-if="propertiesOpen"
        class="note-properties-sidebar"
        data-testid="note-properties-panel"
        aria-label="文档属性"
      >
        <header v-if="sideTab === 'settings'" class="properties-head">
          <span class="properties-title">设置</span>
          <button
            type="button"
            class="properties-close"
            aria-label="关闭文档属性"
            @click="closeProperties"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </header>
        <div v-if="sideTab === 'settings'" class="properties-scroll">
          <section class="properties-section">
            <label class="properties-label" for="note-description-input">描述</label>
            <textarea
              id="note-description-input"
              ref="descriptionEl"
              class="properties-description"
              rows="1"
              :disabled="session.document.readOnly"
              placeholder="描述信息"
              @focus="onDescriptionFocus"
              @blur="onDescriptionBlur"
              @keydown.enter.prevent
              @input="onDescriptionInput"
            />
            <label class="properties-label">ID</label>
            <div class="properties-id" :title="frontmatterFields.id || '无'">
              {{ frontmatterFields.id || '—' }}
            </div>
          </section>
        </div>
        <NoteAssetsPanel
          v-else
          class="note-assets-embedded"
          :knowledge-base-id="tab.knowledgeBaseId"
          :note-uuid="tab.noteUuid"
          :note-rel-path="session.document.relPath"
          :note-index="session.document.index"
          :source="session.content"
          :read-only="session.document.readOnly"
          @insert="insertAssetReference"
          @locate="locateAssetReference"
          @close="closeProperties"
        />
      </aside>
    </div>
    <footer class="note-status-bar" data-testid="note-status-bar">
      <span class="note-status-item" data-testid="note-status-chars"
        >{{ noteCharCount.toLocaleString() }} 字符</span
      >
      <span class="note-status-item" data-testid="note-status-commit"
        >最近提交 {{ lastCommitText }}</span
      >
    </footer>
    <Teleport :to="docHeadEl">
      <div v-if="showNoteTitle" class="note-doc-title">
        <NoteDoneToggle :done="noteDone" :disabled="noteDoneDisabled" @toggle="toggleNoteDone" />
        <span class="note-index">{{ session.document.index }}.</span>
        <input
          v-if="editingTitle"
          ref="titleInput"
          v-model="titleDraft"
          class="note-title-input"
          aria-label="笔记名称"
          autocomplete="off"
          @blur="commitTitle"
          @keydown="onTitleKeydown"
        />
        <button
          v-else
          type="button"
          class="note-title-button"
          aria-label="重命名笔记"
          :disabled="session.document.readOnly || renaming"
          @click="editTitle"
        >
          {{ session.document.title }}
        </button>
        <span v-if="session.document.readOnly" class="read-only">只读</span>
      </div>
    </Teleport>
  </div>
  <div v-else class="loading-note">正在读取笔记…</div>
</template>

<style scoped>
.note-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  container-type: inline-size;
  container-name: desk-note-pane;
}

.note-status-bar {
  flex: none;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 16px;
  padding: 0 12px;
  border-top: 1px solid var(--border);
  background: var(--editor-bg);
  color: var(--muted);
  font-size: 11px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  user-select: none;
}

.note-status-item {
  white-space: nowrap;
}

.document-toolbar {
  position: relative;
  height: 40px;
  flex: none;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 12px;
  padding: 0 12px;
  border-bottom: 1px solid var(--border);
  background: var(--editor-bg);
}

.layout-toggles {
  justify-self: end;
  display: flex;
  align-items: center;
  gap: 1px;
}

.document-path {
  min-width: 0;
  display: flex;
  align-items: center;
  overflow: hidden;
  color: var(--muted);
}

.document-path :deep(.kb-path-breadcrumb) {
  font-size: 12px;
}

.note-doc-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin: 12px 0 8px;
  color: var(--editor-text);
  font-size: 28px;
  font-weight: 650;
  line-height: 1.3;
}

.note-index,
.read-only {
  flex: none;
}

.note-doc-title .note-index {
  color: var(--muted);
  font-size: 22px;
  font-weight: 550;
}

.note-title-button,
.note-title-input {
  min-width: 0;
  flex: 1;
  height: auto;
  min-height: 40px;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 0 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: inherit;
}

.note-title-button {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
  cursor: text;
}

.note-title-button:hover:not(:disabled) {
  background: var(--hover);
  color: var(--text);
}

.note-title-button:disabled {
  cursor: default;
}

.note-title-input {
  flex: 1;
  outline: none;
  border-color: transparent;
  background: transparent;
  color: var(--text);
}

.read-only {
  margin-left: 6px;
  border-radius: 4px;
  background: var(--warning-soft);
  color: var(--warning);
  padding: 2px 5px;
}

.layout-toggles button,
.conflict-banner button {
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  font-size: 10px;
}

.layout-toggles button {
  width: 27px;
  height: 25px;
  display: grid;
  place-items: center;
  border-radius: 5px;
  padding: 0;
}

.layout-toggles svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.layout-more.active {
  color: var(--accent-strong);
  background: var(--selected);
}

.layout-more svg {
  fill: currentColor;
  stroke: none;
}

.conflict-banner {
  min-height: 35px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  background: var(--warning-soft);
  color: var(--warning);
  font-size: 10px;
}

.conflict-banner span {
  flex: 1;
}

.conflict-banner button {
  border: 1px solid color-mix(in srgb, var(--warning) 45%, transparent);
  border-radius: 5px;
  color: var(--warning);
  padding: 4px 7px;
}

.editor-surface {
  flex: 1;
  min-height: 0;
}

/* 复制预览用 absolute 覆盖在整块笔记面板上 */
.note-pane {
  position: relative;
}

.note-body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  align-items: stretch;
}

.note-editor-area {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.note-properties-sidebar {
  flex: none;
  width: 320px;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--border);
  background: var(--editor-bg);
}

.properties-head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 44px;
  padding: 8px 8px 8px 12px;
  border-bottom: 1px solid var(--border);
}

.properties-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.2;
}

.properties-close {
  width: 27px;
  height: 25px;
  display: grid;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  padding: 0;
  border-radius: 5px;
}

.properties-close svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}

.properties-close:hover {
  background: var(--hover);
  color: var(--text);
}

.properties-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
}

.properties-section {
  flex: none;
  padding: 12px;
}

.properties-label,
.properties-subhead {
  display: block;
  margin: 0 0 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
}

.properties-label + .properties-label,
.properties-description + .properties-label {
  margin-top: 12px;
}

.properties-description {
  display: block;
  width: 100%;
  box-sizing: border-box;
  /* 5 行字：行盒 1.5em，上下各留 6px，再加 1px 边框 */
  height: calc(5 * 1.5em + 14px);
  min-height: calc(5 * 1.5em + 14px);
  max-height: calc(5 * 1.5em + 14px);
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--panel-bg, var(--bg));
  color: var(--text);
  font: inherit;
  font-size: 12px;
  line-height: 1.5;
  resize: none;
  overflow-x: hidden;
  overflow-y: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.properties-description:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.properties-id {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--muted);
  opacity: 0.55;
  word-break: break-all;
  user-select: text;
}

.note-assets-embedded {
  flex: 1;
  min-height: 0;
  border: 0;
}

/* 窄面板放不下侧栏：收窄一些，仍然可用 */
@container desk-note-pane (max-width: 900px) {
  .note-properties-sidebar {
    width: 260px;
  }
}

.loading-note {
  flex: 1;
  display: grid;
  place-items: center;
  color: var(--muted);
  font-size: 11px;
}
</style>
