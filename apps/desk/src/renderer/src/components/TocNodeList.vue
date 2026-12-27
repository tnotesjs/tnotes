<script setup lang="ts">
import { computed, inject, nextTick, provide, ref, watch } from 'vue'

import { useAgentStore } from '../agent/agentStore'
import { useEditorStore } from '../stores/editor'
import { useWorkspaceStore } from '../stores/workspace'
import { resultValue } from '../stores/workspace/helpers'
import { batchCheckState, batchTargetIds, type BatchCheckState } from './batchDeleteSelection'
import { TOC_DRAG_TYPE } from '../../../shared/tocDrag'

const PIN_DRAG_TYPE = 'application/x-tnotes-pin'
import NoteDoneToggle from './NoteDoneToggle.vue'
import { showNoteIndex } from './tocNoteIndex'
import { noteGithubFileUrl, notePageUrl } from '../../../shared/noteLinks'
import type { ContextMenuAction, EditorTab, DeskTocNode } from '../../../shared/contracts'
import type { InjectionKey, Ref } from 'vue'

defineOptions({ name: 'TocNodeList' })

const props = withDefaults(
  defineProps<{
    nodes: DeskTocNode[]
    selectedNoteUuid: string | null
    depth?: number
    focusRequestId?: number
    batchDeleting?: boolean
    batchSelected?: ReadonlySet<string>
    /** 置顶分组里的行不参与目录拖拽排序。 */
    allowReorder?: boolean
    /** 多项置顶之间可以换位，不改目录。 */
    pinReorder?: boolean
    /** 指针正停在置顶组上，用来标出整组可放下。 */
    pinDropActive?: boolean
    /** 主目录记住收起状态。置顶列表不传，保持全展开。 */
    persistCollapse?: boolean
    /** 搜索时忽略收起，让匹配到的子节点露出来。 */
    forceExpand?: boolean
  }>(),
  { allowReorder: true, pinReorder: false }
)

const emit = defineEmits<{
  select: [node: Extract<DeskTocNode, { type: 'note' }>]
  selectPermanent: [node: Extract<DeskTocNode, { type: 'note' }>]
  selectSplit: [node: Extract<DeskTocNode, { type: 'note' }>]
  toggleDone: [node: Extract<DeskTocNode, { type: 'note' }>]
  requestCreate: [node: DeskTocNode, placement: 'before' | 'after' | 'inside']
  requestRename: [node: DeskTocNode]
  requestReindex: [node: Extract<DeskTocNode, { type: 'note' }>]
  requestDelete: [node: DeskTocNode]
  toggleBatchNote: [noteUuid: string]
  toggleBatchGroup: [node: Extract<DeskTocNode, { type: 'group' }>]
  move: [source: DeskTocNode, target: DeskTocNode, placement: 'before' | 'after' | 'inside']
  dragNote: [node: DeskTocNode | null]
}>()

const collapsedKey: InjectionKey<Ref<Set<string>>> = Symbol.for('tnotes-desk-toc-collapsed')
const inheritedCollapsed = inject(collapsedKey, null)
const collapsed = inheritedCollapsed ?? ref(new Set<string>())
if (!inheritedCollapsed) provide(collapsedKey, collapsed)
const store = useWorkspaceStore()

function collapseStorageKey(kbId: string): string {
  return `desk-toc-collapsed:${kbId}`
}

function readStoredCollapse(kbId: string): string[] | null {
  try {
    const raw = sessionStorage.getItem(collapseStorageKey(kbId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return null
    return parsed.filter((key): key is string => typeof key === 'string')
  } catch {
    return null
  }
}

function writeStoredCollapse(kbId: string, ids: ReadonlySet<string>): void {
  sessionStorage.setItem(collapseStorageKey(kbId), JSON.stringify([...ids]))
}

/** 通向当前笔记的分支，含当前笔记自己（它有子节点时子列表要露出来）。 */
function openKeysForNote(
  nodes: DeskTocNode[],
  noteUuid: string,
  parents: string[] = []
): string[] | null {
  for (const node of nodes) {
    if (node.type === 'note' && node.uuid === noteUuid) {
      return node.children.length ? [...parents, node.nodeId] : [...parents]
    }
    const match = openKeysForNote(node.children, noteUuid, [...parents, node.nodeId])
    if (match) return match
  }
  return null
}

function revealNote(target: Set<string>, nodes: DeskTocNode[], noteUuid: string | null): void {
  if (!noteUuid) return
  const open = openKeysForNote(nodes, noteUuid)
  if (!open) return
  for (const id of open) target.delete(id)
}

function defaultCollapsedIds(nodes: DeskTocNode[], noteUuid: string | null): Set<string> {
  const open = new Set(noteUuid ? (openKeysForNote(nodes, noteUuid) ?? []) : [])
  return new Set(collectBranchIds(nodes).filter((id) => !open.has(id)))
}

function isCollapsed(nodeId: string): boolean {
  return !props.forceExpand && collapsed.value.has(nodeId)
}

let seededKbId: string | null = null
let writingCollapse = false
let seedGeneration = 0

watch(
  () => [props.persistCollapse, store.selectedKnowledgeBaseId, props.nodes] as const,
  async ([persist, kbId]) => {
    if (!persist || inheritedCollapsed) return
    const generation = ++seedGeneration
    await nextTick()
    if (generation !== seedGeneration || store.selectedKnowledgeBaseId !== kbId) return
    if (!kbId) {
      seededKbId = null
      return
    }
    if (props.nodes.length === 0 || seededKbId === kbId) return
    const stored = readStoredCollapse(kbId)
    const next = stored ? new Set(stored) : defaultCollapsedIds(props.nodes, props.selectedNoteUuid)
    revealNote(next, props.nodes, props.selectedNoteUuid)
    writingCollapse = true
    collapsed.value = next
    writingCollapse = false
    seededKbId = kbId
    writeStoredCollapse(kbId, next)
  },
  { flush: 'post', immediate: true }
)

watch(collapsed, (value) => {
  if (writingCollapse || !props.persistCollapse || inheritedCollapsed) return
  const kbId = store.selectedKnowledgeBaseId
  if (!kbId || seededKbId !== kbId) return
  writeStoredCollapse(kbId, value)
})

watch(
  () => props.selectedNoteUuid,
  (noteUuid) => {
    if (!props.persistCollapse || inheritedCollapsed || !noteUuid) return
    if (seededKbId !== store.selectedKnowledgeBaseId) return
    const next = new Set(collapsed.value)
    const size = next.size
    revealNote(next, props.nodes, noteUuid)
    if (next.size !== size) collapsed.value = next
  }
)
const listHost = ref<HTMLElement | null>(null)
const focusedNoteUuid = ref<string | null>(null)
const dropTarget = ref<{ nodeId: string; placement: 'before' | 'after' | 'inside' } | null>(null)
const draggingNodeId = ref<string | null>(null)
let expandTimer: ReturnType<typeof setTimeout> | null = null

const editor = useEditorStore()
const agent = useAgentStore()

function agentPending(noteUuid: string): boolean {
  const kb = store.knowledgeBase
  return Boolean(kb && agent.pendingNoteKeys.has(`${kb.id}:${noteUuid}`))
}
const tocShowIndex = showNoteIndex

/**
 * 找出某篇笔记已打开的标签页**及其所在分组**。
 *
 * 带上分组是因为「显示本笔记资源」这类命令光改标签页状态不够 —— 标签页可能在另一个
 * 分组里、或不是该分组当前的活跃标签，得先切过去才看得见效果。
 */
function findNoteTabLocation(
  knowledgeBaseId: string,
  noteUuid: string
): { groupId: string; tab: EditorTab } | null {
  for (const group of editor.groups) {
    const tab = group.tabs.find(
      (item) =>
        item.type === 'note' &&
        item.knowledgeBaseId === knowledgeBaseId &&
        item.noteUuid === noteUuid
    )
    if (tab) return { groupId: group.id, tab }
  }
  return null
}

function findNoteTab(knowledgeBaseId: string, noteUuid: string): EditorTab | null {
  return findNoteTabLocation(knowledgeBaseId, noteUuid)?.tab ?? null
}

function parentPathToNote(
  nodes: DeskTocNode[],
  noteUuid: string,
  parents: string[] = []
): string[] | null {
  for (const node of nodes) {
    if (node.type === 'note' && node.uuid === noteUuid) return parents
    const match = parentPathToNote(node.children, noteUuid, [...parents, node.nodeId])
    if (match) return match
  }
  return null
}

watch(
  () => props.focusRequestId,
  async (requestId) => {
    if (inheritedCollapsed || !requestId || !props.selectedNoteUuid) return
    const parents = parentPathToNote(props.nodes, props.selectedNoteUuid)
    if (!parents) return
    const next = new Set(collapsed.value)
    for (const nodeId of parents) next.delete(nodeId)
    collapsed.value = next
    focusedNoteUuid.value = props.selectedNoteUuid
    await nextTick()
    requestAnimationFrame(() => {
      const row = [...(listHost.value?.querySelectorAll<HTMLElement>('.toc-row') ?? [])].find(
        (candidate) => candidate.dataset.noteUuid === props.selectedNoteUuid
      )
      row?.scrollIntoView?.({ block: 'nearest' })
      window.setTimeout(() => {
        if (focusedNoteUuid.value === props.selectedNoteUuid) focusedNoteUuid.value = null
      }, 900)
    })
  }
)

function toggle(nodeId: string): void {
  const next = new Set(collapsed.value)
  if (next.has(nodeId)) next.delete(nodeId)
  else next.add(nodeId)
  collapsed.value = next
}

const EMPTY_BATCH: ReadonlySet<string> = new Set()

function batchSelection(): ReadonlySet<string> {
  return props.batchSelected ?? EMPTY_BATCH
}

function rowCheckState(node: DeskTocNode): BatchCheckState {
  return batchCheckState(batchTargetIds(node), batchSelection())
}

function onBatchToggle(node: DeskTocNode): void {
  if (node.type === 'note') emit('toggleBatchNote', node.uuid)
  else emit('toggleBatchGroup', node)
}

function onGroupLabelClick(node: Extract<DeskTocNode, { type: 'group' }>): void {
  if (props.batchDeleting) {
    emit('toggleBatchGroup', node)
    return
  }
  toggle(node.nodeId)
}

function onNoteClick(node: Extract<DeskTocNode, { type: 'note' }>): void {
  if (props.batchDeleting) {
    emit('toggleBatchNote', node.uuid)
    return
  }
  emit('select', node)
}

function onNoteDoubleClick(node: Extract<DeskTocNode, { type: 'note' }>): void {
  if (props.batchDeleting) return
  emit('selectPermanent', node)
}

function onDoneToggle(node: Extract<DeskTocNode, { type: 'note' }>): void {
  if (props.batchDeleting) {
    emit('toggleBatchNote', node.uuid)
    return
  }
  emit('toggleDone', node)
}

function setDragGhost(event: DragEvent, label: string): void {
  if (!event.dataTransfer) return
  const ghost = document.createElement('div')
  ghost.className = 'toc-drag-ghost'
  ghost.textContent = label
  document.body.append(ghost)
  event.dataTransfer.setDragImage(ghost, 18, 16)
  requestAnimationFrame(() => ghost.remove())
}

function rowDraggable(node: DeskTocNode): boolean {
  if (props.batchDeleting) return false
  if (props.allowReorder) return true
  return props.pinReorder && props.nodes.length > 1 && node.type === 'note'
}

function dragStart(event: DragEvent, node: DeskTocNode): void {
  const target = event.target as HTMLElement
  if (target.closest('.row-action, .pin-mark')) {
    event.preventDefault()
    return
  }
  if (!rowDraggable(node) || !event.dataTransfer) {
    event.preventDefault()
    return
  }
  draggingNodeId.value = node.nodeId
  event.dataTransfer.effectAllowed = 'move'
  const label = node.type === 'note' ? `${node.noteIndex}  ${node.title}` : node.title
  if (props.pinReorder && !props.allowReorder && node.type === 'note') {
    event.dataTransfer.setData(PIN_DRAG_TYPE, node.uuid)
    setDragGhost(event, label)
    return
  }
  event.dataTransfer.setData(TOC_DRAG_TYPE, JSON.stringify(node))
  event.dataTransfer.setData('text/plain', node.title)
  emit('dragNote', node)
  setDragGhost(event, label)
}

function dragPlacement(event: DragEvent): 'before' | 'after' | 'inside' {
  const row = event.currentTarget as HTMLElement
  const ratio = (event.clientY - row.getBoundingClientRect().top) / row.offsetHeight
  if (ratio < 0.28) return 'before'
  if (ratio > 0.72) return 'after'
  return 'inside'
}

let dragScrollQueued = false

function queueDragScroll(event: DragEvent): void {
  if (dragScrollQueued) return
  const scroller = (event.currentTarget as HTMLElement).closest<HTMLElement>('.navigator-body')
  if (!scroller) return
  const bounds = scroller.getBoundingClientRect()
  const delta = event.clientY < bounds.top + 44 ? -12 : event.clientY > bounds.bottom - 44 ? 12 : 0
  if (!delta) return
  dragScrollQueued = true
  const top = scroller.scrollTop + delta
  requestAnimationFrame(() => {
    dragScrollQueued = false
    scroller.scrollTop = top
  })
}

function pinPlacement(event: DragEvent): 'before' | 'after' {
  const row = event.currentTarget as HTMLElement
  const ratio = (event.clientY - row.getBoundingClientRect().top) / row.offsetHeight
  return ratio < 0.5 ? 'before' : 'after'
}

function dragOver(event: DragEvent, node: DeskTocNode): void {
  if (props.pinReorder && event.dataTransfer?.types.includes(PIN_DRAG_TYPE)) {
    if (node.type !== 'note') return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    const placement = pinPlacement(event)
    if (dropTarget.value?.nodeId !== node.nodeId || dropTarget.value.placement !== placement) {
      dropTarget.value = { nodeId: node.nodeId, placement }
    }
    return
  }
  if (!event.dataTransfer?.types.includes(TOC_DRAG_TYPE)) return
  // 置顶区的放下由外层处理。这里如果继续改滚动位置，拖到顶部时会同步重入 dragover，把界面卡死。
  if ((event.currentTarget as HTMLElement).closest('[data-pin-group="notes"]')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  const placement = dragPlacement(event)
  if (dropTarget.value?.nodeId !== node.nodeId || dropTarget.value.placement !== placement) {
    dropTarget.value = { nodeId: node.nodeId, placement }
  }
  if (expandTimer) clearTimeout(expandTimer)
  expandTimer = null
  if (placement === 'inside' && node.children.length && collapsed.value.has(node.nodeId)) {
    expandTimer = setTimeout(() => toggle(node.nodeId), 520)
  }
  queueDragScroll(event)
}

function dragLeave(event: DragEvent, node: DeskTocNode): void {
  const row = event.currentTarget as HTMLElement
  if (event.relatedTarget instanceof Node && row.contains(event.relatedTarget)) return
  if (dropTarget.value?.nodeId === node.nodeId) dropTarget.value = null
  if (expandTimer) clearTimeout(expandTimer)
  expandTimer = null
}

function containsNode(node: DeskTocNode, nodeId: string): boolean {
  return node.children.some((child) => child.nodeId === nodeId || containsNode(child, nodeId))
}

function dragEnd(): void {
  draggingNodeId.value = null
  dropTarget.value = null
  if (expandTimer) clearTimeout(expandTimer)
  expandTimer = null
  emit('dragNote', null)
}

function drop(event: DragEvent, target: DeskTocNode): void {
  if (props.pinReorder && event.dataTransfer?.types.includes(PIN_DRAG_TYPE)) {
    event.preventDefault()
    event.stopPropagation()
    const sourceId = event.dataTransfer.getData(PIN_DRAG_TYPE)
    const placement = dropTarget.value?.placement === 'before' ? 'before' : 'after'
    dropTarget.value = null
    draggingNodeId.value = null
    if (target.type === 'note' && sourceId && sourceId !== target.uuid) {
      const knowledgeBaseId = store.knowledgeBase?.id
      if (knowledgeBaseId)
        store.reorderPinnedNote(knowledgeBaseId, sourceId, target.uuid, placement)
    }
    return
  }
  event.preventDefault()
  const raw = event.dataTransfer?.getData(TOC_DRAG_TYPE)
  const placement = dropTarget.value?.placement ?? dragPlacement(event)
  dropTarget.value = null
  if (!raw) return
  try {
    const source = JSON.parse(raw) as DeskTocNode
    if (source.nodeId !== target.nodeId && !containsNode(source, target.nodeId)) {
      emit('move', source, target, placement)
    }
  } catch {
    // Ignore drags originating outside the TNotes tree.
  } finally {
    dragEnd()
  }
}

async function showNodeContextMenu(event: MouseEvent, node: DeskTocNode): Promise<void> {
  event.stopPropagation()
  if (props.batchDeleting) return
  const knowledgeBaseId = store.selectedKnowledgeBaseId
  if (!knowledgeBaseId) return
  try {
    const knowledgeBase = store.overview.allKnowledgeBases.find(
      (item) => item.id === knowledgeBaseId
    )
    const siteUrl =
      node.type === 'note' ? notePageUrl(knowledgeBase?.pageUrl, node.noteIndex) : null
    const githubUrl =
      node.type === 'note' ? noteGithubFileUrl(knowledgeBase?.repositoryUrl, node.dirName) : null
    const action = resultValue(
      await window.desk.app.showContextMenu(
        node.type === 'note'
          ? {
              kind: 'note',
              pinned: Boolean(findNoteTab(knowledgeBaseId, node.uuid)?.pinned),
              tocPinned: Boolean(
                store.settings?.pinnedNoteUuids?.[knowledgeBaseId]?.includes(node.uuid)
              ),
              completed: node.completed,
              ...(siteUrl ? { siteUrl } : {}),
              ...(githubUrl ? { githubUrl } : {})
            }
          : { kind: 'group' }
      )
    )
    if (action && store.selectedKnowledgeBaseId === knowledgeBaseId) {
      await runNodeContextAction(action, node, knowledgeBaseId)
    }
  } catch (cause) {
    store.error = cause instanceof Error ? cause.message : String(cause)
  }
}

async function runNodeContextAction(
  action: ContextMenuAction,
  node: DeskTocNode,
  knowledgeBaseId: string
): Promise<void> {
  if (action === 'rename') return emit('requestRename', node)
  if (action === 'reindex') {
    if (node.type === 'note') emit('requestReindex', node)
    return
  }
  if (action === 'add-before') return emit('requestCreate', node, 'before')
  if (action === 'add-after') return emit('requestCreate', node, 'after')
  // Keep deletion behind the existing preview/confirmation dialog.
  if (action === 'request-delete') return emit('requestDelete', node)
  if (node.type !== 'note') return
  if (action === 'add-to-agent') {
    await agent.addNoteToChat(knowledgeBaseId, node.uuid)
    return
  }
  if (action === 'open-split') return emit('selectSplit', node)
  if (action === 'toggle-done') return emit('toggleDone', node)
  const existingTab = findNoteTab(knowledgeBaseId, node.uuid)
  const target = { knowledgeBaseId, noteUuid: node.uuid }
  if (action === 'copy-path') {
    await store.copyNoteDirectoryPath(target)
    return
  }
  if (action === 'reveal-file') {
    await store.revealNoteInFileManager(target)
    return
  }
  if (action === 'show-history') {
    // 浏览历史不需要 flush：先取最新相关提交作为初始选中版本
    const list = await window.desk.history.list({
      knowledgeBaseId,
      noteIndex: node.noteIndex,
      limit: 1
    })
    if (!list.ok) {
      store.error = list.error.message
      return
    }
    const commit = list.value.commits[0]?.oid
    if (!commit) {
      store.error = `编号 ${node.noteIndex} 还没有历史提交`
      return
    }
    const descriptor = store.overview.allKnowledgeBases.find((item) => item.id === knowledgeBaseId)
    if (!descriptor) {
      store.error = '知识库已关闭，无法打开历史版本'
      return
    }
    editor.openNoteHistory(descriptor, {
      noteIndex: node.noteIndex,
      commit,
      noteUuid: node.uuid,
      title: `历史 · ${node.title}`
    })
    return
  }
  if (action === 'show-note-assets') {
    // 「显示本笔记资源」是命令不是切换：已经显示着就保持显示（toggle 是工具栏那个图标的行为）。
    // 笔记没开着就先按「永久打开」打开它 —— 命令不该建出一个随后被下一次单击顶掉的预览标签。
    const opened = findNoteTabLocation(knowledgeBaseId, node.uuid)
    if (opened) {
      // 已开着：可能藏在别的分组 / 不是活跃标签，先切过去，否则面板打开了也看不见
      editor.activate(opened.groupId, opened.tab.id)
      editor.setNoteAssetsVisible(opened.tab.id, true)
      return
    }
    const tabId = await store.selectNote(node, undefined, true)
    if (tabId) editor.setNoteAssetsVisible(tabId, true)
    return
  }
  if (action === 'toggle-toc-pin') {
    if (node.type === 'note') store.togglePinnedNote(knowledgeBaseId, node.uuid)
    return
  }
  if (action === 'open-ide') {
    const result = await window.desk.ide.openNote(knowledgeBaseId, node.uuid)
    if (!result.ok) store.error = result.error.message
    return
  }
  if (action === 'open-deployed-site' || action === 'open-github-file') {
    if (node.type !== 'note') return
    const knowledgeBase = store.overview.allKnowledgeBases.find(
      (item) => item.id === knowledgeBaseId
    )
    const url =
      action === 'open-deployed-site'
        ? notePageUrl(knowledgeBase?.pageUrl, node.noteIndex)
        : noteGithubFileUrl(knowledgeBase?.repositoryUrl, node.dirName)
    if (!url) return
    const opened = await window.desk.web.openExternal(url)
    if (!opened.ok) store.error = opened.error.message
    return
  }
  if (action !== 'toggle-pin') return
  if (existingTab) {
    editor.setPinned(existingTab.id, !existingTab.pinned)
    return
  }
  const openedTab = await store.selectNote(node, undefined, true)
  if (openedTab) editor.setPinned(openedTab, true)
}

function collectBranchIds(nodes: DeskTocNode[]): string[] {
  const ids: string[] = []
  for (const node of nodes) {
    if (node.children.length) {
      ids.push(node.nodeId)
      ids.push(...collectBranchIds(node.children))
    }
  }
  return ids
}

const branchIds = computed(() => collectBranchIds(props.nodes))
const allCollapsed = computed(
  () => branchIds.value.length > 0 && branchIds.value.every((id) => collapsed.value.has(id))
)

function toggleAllCollapsed(): void {
  collapsed.value = allCollapsed.value ? new Set<string>() : new Set(branchIds.value)
}

defineExpose({ allCollapsed, toggleAllCollapsed })
</script>

<template>
  <ul
    ref="listHost"
    class="toc-nodes"
    :class="{ 'is-pin-drop': pinDropActive, 'is-nested': (depth ?? 0) > 0 }"
  >
    <li v-for="node in nodes" :key="node.nodeId">
      <div
        class="toc-row"
        :class="{
          active: !batchDeleting && node.type === 'note' && node.uuid === selectedNoteUuid,
          'batch-on': batchDeleting && rowCheckState(node) === 'all',
          focused: node.type === 'note' && node.uuid === focusedNoteUuid,
          dragging: draggingNodeId === node.nodeId,
          [`drop-${dropTarget?.placement}`]: dropTarget?.nodeId === node.nodeId
        }"
        :data-note-uuid="node.type === 'note' ? node.uuid : undefined"
        :draggable="rowDraggable(node) ? 'true' : 'false'"
        @dragstart.stop="dragStart($event, node)"
        @dragend.stop="dragEnd"
        @dragover.stop="dragOver($event, node)"
        @dragleave="dragLeave($event, node)"
        @drop.stop="drop($event, node)"
        @contextmenu.prevent="showNodeContextMenu($event, node)"
      >
        <button
          v-if="node.children.length"
          type="button"
          class="disclosure"
          :class="{ 'is-collapsed': isCollapsed(node.nodeId) }"
          :aria-expanded="isCollapsed(node.nodeId) ? 'false' : 'true'"
          :aria-label="isCollapsed(node.nodeId) ? '展开' : '折叠'"
          :data-tooltip="isCollapsed(node.nodeId) ? '展开' : '折叠'"
          @click="toggle(node.nodeId)"
        >
          <svg class="toc-chevron" viewBox="0 0 12 12" aria-hidden="true">
            <path
              d="M4.5 2.5 8 6l-3.5 3.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <span v-else-if="allowReorder || node.type !== 'note'" class="disclosure spacer" />

        <button
          v-if="batchDeleting"
          type="button"
          class="batch-check"
          :data-state="rowCheckState(node)"
          role="checkbox"
          :aria-checked="
            rowCheckState(node) === 'all'
              ? 'true'
              : rowCheckState(node) === 'some'
                ? 'mixed'
                : 'false'
          "
          :disabled="rowCheckState(node) === 'empty'"
          :aria-label="
            node.type === 'note' ? `选择 ${node.title}` : `选择「${node.title}」里的笔记`
          "
          @click.stop="onBatchToggle(node)"
        >
          <svg v-if="rowCheckState(node) === 'all'" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2.5 6.2 5 8.5 9.5 3.5" />
          </svg>
          <svg v-else-if="rowCheckState(node) === 'some'" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3 6h6" />
          </svg>
        </button>

        <template v-if="node.type === 'group'">
          <button type="button" class="node-label group" @click="onGroupLabelClick(node)">
            {{ node.title }}
          </button>
        </template>
        <template v-else>
          <NoteDoneToggle :done="node.completed" @toggle="onDoneToggle(node)" />
          <button
            type="button"
            class="node-label"
            @click="onNoteClick(node)"
            @dblclick.stop="onNoteDoubleClick(node)"
          >
            <span v-if="tocShowIndex" class="note-index">{{ node.noteIndex }}</span>
            <span class="note-title">{{ node.title }}</span>
            <span
              v-if="agentPending(node.uuid)"
              class="agent-pending-dot"
              title="有 Agent 改动待确认"
              aria-label="有 Agent 改动待确认"
            />
          </button>
        </template>

        <button
          v-if="!batchDeleting && !allowReorder && node.type === 'note'"
          type="button"
          class="row-action pin-mark"
          aria-label="取消置顶"
          data-tooltip="取消置顶"
          @click.stop="store.togglePinnedNote(store.knowledgeBase!.id, node.uuid)"
        >
          <svg class="pin-icon" viewBox="0 0 16 16" aria-hidden="true">
            <path
              fill="currentColor"
              d="M4.146.146A.5.5 0 0 1 4.5 0h7a.5.5 0 0 1 .5.5c0 .68-.342 1.174-.646 1.479c-.126.125-.25.224-.354.298v4.431l.078.048c.203.127.476.314.751.555C12.36 7.775 13 8.527 13 9.5a.5.5 0 0 1-.5.5h-4v4.5c0 .276-.224 1.5-.5 1.5s-.5-1.224-.5-1.5V10h-4a.5.5 0 0 1-.5-.5c0-.973.64-1.725 1.17-2.189A6 6 0 0 1 5 6.708V2.277a3 3 0 0 1-.354-.298C4.342 1.674 4 1.179 4 .5a.5.5 0 0 1 .146-.354m1.58 1.408l-.002-.001zm-.002-.001l.002.001A.5.5 0 0 1 6 2v5a.5.5 0 0 1-.276.447h-.002l-.012.007l-.054.03a5 5 0 0 0-.827.58c-.318.278-.585.596-.725.936h7.792c-.14-.34-.407-.658-.725-.936a5 5 0 0 0-.881-.61l-.012-.006h-.002A.5.5 0 0 1 10 7V2a.5.5 0 0 1 .295-.458a1.8 1.8 0 0 0 .351-.271c.08-.08.155-.17.214-.271H5.14q.091.15.214.271a1.8 1.8 0 0 0 .37.282"
            />
          </svg>
        </button>
        <button
          v-else-if="!batchDeleting"
          type="button"
          class="row-action add-note-action"
          aria-label="添加子笔记"
          data-tooltip="添加子笔记"
          @click="emit('requestCreate', node, 'inside')"
        >
          +
        </button>
      </div>

      <TocNodeList
        v-if="node.children.length && !isCollapsed(node.nodeId)"
        :nodes="node.children"
        :selected-note-uuid="selectedNoteUuid"
        :focus-request-id="focusRequestId"
        :force-expand="forceExpand"
        :depth="(depth ?? 0) + 1"
        :batch-deleting="batchDeleting"
        :batch-selected="batchSelected"
        :allow-reorder="allowReorder"
        :pin-reorder="pinReorder"
        :pin-drop-active="pinDropActive"
        @select="emit('select', $event)"
        @select-permanent="emit('selectPermanent', $event)"
        @select-split="emit('selectSplit', $event)"
        @toggle-done="emit('toggleDone', $event)"
        @request-create="(child, placement) => emit('requestCreate', child, placement)"
        @request-rename="emit('requestRename', $event)"
        @request-reindex="emit('requestReindex', $event)"
        @request-delete="emit('requestDelete', $event)"
        @toggle-batch-note="emit('toggleBatchNote', $event)"
        @toggle-batch-group="emit('toggleBatchGroup', $event)"
        @move="(source, target, placement) => emit('move', source, target, placement)"
        @drag-note="emit('dragNote', $event)"
      />
    </li>
  </ul>
</template>

<style scoped>
.toc-nodes.is-pin-drop {
  border-radius: 6px;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}

.toc-nodes {
  margin: 0;
  padding: 0;
  list-style: none;
}

.toc-nodes.is-nested {
  margin: 0 0 0 7px;
  padding: 0 0 0 5px;
  border-left: 1px solid var(--tn-c-divider);
}

.toc-row {
  position: relative;
  min-height: 28px;
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 2px 5px;
  border-radius: 5px;
  color: var(--text);
}

.toc-row:hover {
  background: var(--hover);
}

.toc-row.active {
  background: var(--selected);
  color: var(--accent-strong);
}

.toc-row.batch-on {
  background: color-mix(in srgb, var(--danger) 14%, transparent);
}

.batch-check {
  width: 14px;
  height: 14px;
  flex: none;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--muted);
  border-radius: 3px;
  background: transparent;
  color: white;
  cursor: pointer;
}

.batch-check[data-state='all'] {
  border-color: var(--danger);
  background: var(--danger);
}

.batch-check[data-state='some'] {
  border-color: var(--danger);
  background: color-mix(in srgb, var(--danger) 55%, transparent);
}

.batch-check:disabled {
  opacity: 0.35;
  cursor: default;
}

.batch-check svg {
  width: 10px;
  height: 10px;
  overflow: visible;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.toc-row.focused {
  animation: toc-focus-pulse 0.9s ease-out;
}

@keyframes toc-focus-pulse {
  0%,
  45% {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 80%, transparent);
  }
  100% {
    box-shadow: inset 0 0 0 1px transparent;
  }
}

.toc-row.dragging {
  opacity: 0.38;
}

.toc-row.drop-before {
  box-shadow: none;
}

.toc-row.drop-after {
  box-shadow: none;
}

.toc-row.drop-before::before,
.toc-row.drop-after::after {
  content: '';
  position: absolute;
  z-index: 2;
  right: 4px;
  left: 18px;
  height: 2px;
  border-radius: 2px;
  background: var(--accent);
  box-shadow: -3px 0 0 1px var(--accent);
}

.pin-notes .toc-row.drop-before::before,
.pin-notes .toc-row.drop-after::after {
  left: 4px;
}

.toc-row.drop-before::before {
  top: -1px;
}

.toc-row.drop-after::after {
  bottom: -1px;
}

.toc-row.drop-inside {
  outline: 1px solid var(--accent);
  outline-offset: -1px;
  background: color-mix(in srgb, var(--selected) 86%, transparent);
}

.disclosure,
.row-action,
.node-label {
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.disclosure {
  width: 18px;
  height: 20px;
  display: grid;
  place-items: center;
  padding: 0;
  flex: none;
  color: var(--muted);
}

.disclosure svg {
  width: 12px;
  height: 12px;
  overflow: visible;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  transform: rotate(90deg);
  transition: transform 0.15s ease;
}

.disclosure.is-collapsed svg {
  transform: rotate(0deg);
}

.disclosure.spacer {
  display: inline-block;
}

.row-action.pin-mark {
  display: grid;
  place-items: center;
  padding: 0;
}

.row-action.pin-mark svg {
  width: 12px;
  height: 12px;
  display: block;
}

.node-label {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 3px 0;
  overflow: hidden;
  text-align: left;
  font-size: 12px;
}

.node-label > .note-title,
.node-label.group {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agent-pending-dot {
  flex: none;
  align-self: center;
  width: 6px;
  height: 6px;
  margin-left: auto;
  margin-right: 4px;
  border-radius: 50%;
  background: var(--accent, #3b82f6);
}

.node-label.group {
  font-weight: 650;
  color: var(--muted);
}

.note-index {
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 9px;
}

.row-action {
  width: 20px;
  height: 20px;
  flex: none;
  display: none;
  border-radius: 4px;
  color: var(--muted);
}

.toc-row:hover > .row-action:not(.pin-mark) {
  display: block;
}

.row-action:hover {
  background: var(--selected);
  color: var(--accent);
}

:global(.toc-drag-ghost) {
  position: fixed;
  z-index: 9999;
  top: -100px;
  left: -100px;
  max-width: 260px;
  overflow: hidden;
  border: 1px solid var(--accent);
  border-radius: 7px;
  background: var(--raised);
  padding: 7px 12px;
  color: var(--text);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.3);
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
}
</style>
