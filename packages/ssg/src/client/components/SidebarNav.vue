<template>
  <aside
    id="site-sidebar"
    class="tn-site-sidebar"
    :class="{ 'is-drawer-open': mobileOpen }"
    :role="mobileOpen ? 'dialog' : undefined"
    :aria-modal="mobileOpen || undefined"
    aria-label="笔记目录"
  >
    <div class="tn-sidebar-tools">
      <div class="tn-sidebar-filter">
        <input
          ref="filterInput"
          v-model="filter"
          aria-label="筛选目录"
          placeholder="筛选标题或题号"
        /><button v-if="filter" type="button" @click="filter = ''">清空</button>
        <div
          ref="moreControls"
          class="tn-sidebar-more"
          @focusout="onMoreFocusOut"
          @keydown.esc="onMoreEscape"
        >
          <button
            ref="moreButton"
            type="button"
            class="tn-sidebar-icon-button"
            aria-controls="site-sidebar-more"
            :aria-expanded="moreOpen"
            aria-label="更多目录操作"
            title="更多目录操作"
            @click="toggleMore"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <g fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="4" cy="12" r="1" />
                <circle cx="12" cy="12" r="1" />
                <circle cx="20" cy="12" r="1" />
              </g>
            </svg>
          </button>
          <div
            v-show="moreOpen"
            id="site-sidebar-more"
            class="tn-sidebar-more-menu"
            role="group"
            aria-label="目录操作"
          >
            <button
              type="button"
              title="切换笔记标题前的编号"
              @click="selectMoreAction(toggleNoteIndex)"
            >
              {{ showIndex ? '隐藏编号' : '显示编号' }}
            </button>
            <hr class="tn-sidebar-more-separator" />
            <button
              type="button"
              :disabled="Boolean(filter.trim()) || groupKeys.length === 0"
              @click="selectMoreAction(toggleAllCollapsed)"
            >
              {{ allCollapsed ? '展开全部' : '折叠全部' }}
            </button>
          </div>
        </div>
      </div>
      <p v-if="visibleKeys?.size === 0" role="status">没有匹配的笔记</p>
    </div>
    <div ref="scrollRef" class="tn-site-sidebar-scroll">
      <SidebarTree
        :items="items"
        :active-route="activeRoute"
        :base="base"
        :visible-keys="visibleKeys"
      />
    </div>

    <div
      class="tn-sidebar-resizer"
      role="separator"
      tabindex="0"
      aria-label="调整目录宽度"
      aria-orientation="vertical"
      :aria-valuenow="width"
      :aria-valuemin="220"
      :aria-valuemax="420"
      @pointerdown="startResize"
      @pointermove="moveResize"
      @pointerup="stopResize"
      @pointercancel="stopResize"
      @keydown="resizeKey"
    />
  </aside>
</template>

<script setup lang="ts">
/**
 * Sidebar shell: owns the scroll container, the collapse context, and the
 * session state that has to outlive a full document load.
 *
 * No `<!-- -->` comments in the template: Vue SSR emits them verbatim into
 * every generated page.
 */
import { nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, computed, watch } from 'vue'

import {
  filterSidebarKeys,
  clampSidebarWidth,
  collapsedByDefaultKeys,
  sidebarGroupKeys
} from '../navigation'
import SidebarTree from './SidebarTree.vue'
import { SIDEBAR_COLLAPSE_KEY, type SidebarCollapseContext } from '../sidebarContext'
import {
  centredScrollTop,
  readShowNoteIndex,
  readSidebarState,
  SIDEBAR_INDEX_CLASS,
  releaseSidebarRestoreGate,
  sidebarAncestorKeys,
  writeShowNoteIndex,
  writeSidebarState
} from '../sidebarState'
import type { SidebarItem } from '../../types'

const props = defineProps<{
  items: SidebarItem[]
  activeRoute: string
  base: string
  desktopHidden?: boolean
  mobileOpen?: boolean
  width?: number
}>()

const emit = defineEmits<{ resize: [width: number] }>()
const filter = ref('')
/** Matches the server render: numbers are visible until stored preference says otherwise. */
const showIndex = ref(true)

const moreOpen = ref(false)
const moreControls = ref<HTMLElement>()
const moreButton = ref<HTMLButtonElement>()

function toggleMore() {
  moreOpen.value = !moreOpen.value
  if (moreOpen.value) moreButton.value?.focus({ preventScroll: true })
}

function closeMoreAndFocus() {
  moreOpen.value = false
  moreButton.value?.focus({ preventScroll: true })
}

function selectMoreAction(action: () => void) {
  closeMoreAndFocus()
  action()
}

function onMoreFocusOut(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && !moreControls.value?.contains(event.relatedTarget)) {
    moreOpen.value = false
  }
}

function onMoreEscape(event: KeyboardEvent) {
  if (!moreOpen.value) return
  event.preventDefault()
  event.stopPropagation()
  closeMoreAndFocus()
}

watch(moreOpen, (open, _previous, onCleanup) => {
  if (!open) return
  function onOutsidePointerDown(event: PointerEvent) {
    if (event.target instanceof Node && !moreControls.value?.contains(event.target)) {
      moreOpen.value = false
    }
  }
  document.addEventListener('pointerdown', onOutsidePointerDown, true)
  onCleanup(() => document.removeEventListener('pointerdown', onOutsidePointerDown, true))
})

function toggleNoteIndex() {
  showIndex.value = !showIndex.value
  writeShowNoteIndex(props.base, showIndex.value)
}
const filterInput = ref<HTMLInputElement>()
const visibleKeys = computed(() => filterSidebarKeys(props.items, filter.value))
let filterScroll = 0
watch(filter, async (value, previous) => {
  if (!previous.trim() && value.trim()) {
    filterScroll = scrollRef.value?.scrollTop ?? 0
    clearTimeout(persistTimer)
  }
  await nextTick()
  if (scrollRef.value) scrollRef.value.scrollTop = value.trim() ? 0 : filterScroll
})
watch(
  () => [props.mobileOpen, props.desktopHidden],
  async () => {
    moreOpen.value = false
    const scroller = scrollRef.value
    if (scroller?.clientHeight) lastVisibleScroll = scroller.scrollTop
    await nextTick()
    if (!scroller?.clientHeight) return
    scroller.scrollTop = filter.value.trim() ? scroller.scrollTop : lastVisibleScroll
    if (!userBrowsed && storedScrollTop === null && !filter.value.trim()) scrollActiveIntoView()
  }
)

let resizing = false
let resizeLeft = 0
function startResize(event: PointerEvent) {
  if (event.button !== 0) return
  resizing = true
  const handle = event.currentTarget as HTMLElement
  resizeLeft = handle.parentElement!.getBoundingClientRect().left
  handle.setPointerCapture(event.pointerId)
  event.preventDefault()
}
function moveResize(event: PointerEvent) {
  if (resizing) emit('resize', clampSidebarWidth(event.clientX - resizeLeft))
}
function stopResize() {
  resizing = false
}
function resizeKey(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  emit(
    'resize',
    event.key === 'Home'
      ? 220
      : event.key === 'End'
        ? 420
        : clampSidebarWidth((props.width ?? 272) + (event.key === 'ArrowRight' ? 16 : -16))
  )
}

/** Inputs that mean the reader moved the sidebar, as opposed to us doing it. */
const USER_SCROLL_EVENTS = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const

const scrollRef = ref<HTMLElement>()

// Read once, before any listener can rewrite it. A saved collapse set can
// exist even when the reader hasn't scrolled.
const stored = readSidebarState(props.base)
const storedScrollTop = stored?.scrollTop ?? null

/**
 * Seeded with the default view — every group but the current note's branch.
 *
 * The same set is computed on the server, so the markup the server renders and
 * the vdom the client hydrates agree, and the tree is already folded on the
 * first paint. Seeding the *stored* set here is what the comment above used to
 * warn about: hydration only checks class mismatches, so a vdom that agreed with
 * itself would leave the tree stuck on the default. The stored set is applied in
 * `onMounted`, where a real re-render happens.
 */
const collapsed = reactive(new Set(collapsedByDefaultKeys(props.items, props.activeRoute)))
const groupKeys = computed(() => sidebarGroupKeys(props.items))
const allCollapsed = computed(() => {
  // Track the whole set so clearing or changing a branch refreshes the label.
  const keys = new Set(collapsed)
  return groupKeys.value.length > 0 && groupKeys.value.every((key) => keys.has(key))
})

function toggleAllCollapsed() {
  if (allCollapsed.value) {
    collapsed.clear()
  } else {
    for (const key of groupKeys.value) collapsed.add(key)
  }
  persist()
}

/**
 * Only a scroll the reader performed themselves is worth restoring. A scroll we
 * caused — locating the current note — must not masquerade as a chosen
 * position, or every later page would restore it instead of revealing where the
 * reader actually is.
 */
let userBrowsed = false
let lastVisibleScroll = storedScrollTop ?? 0

function persist() {
  writeSidebarState(props.base, {
    collapsed: [...collapsed],
    scrollTop: filter.value.trim()
      ? filterScroll
      : userBrowsed
        ? scrollRef.value?.clientHeight
          ? scrollRef.value.scrollTop
          : lastVisibleScroll
        : storedScrollTop
  })
}

const collapseContext: SidebarCollapseContext = {
  collapsed,
  toggle(key: string) {
    if (collapsed.has(key)) collapsed.delete(key)
    else collapsed.add(key)
    persist()
  },
  expand(keys: string[]) {
    let changed = false
    for (const key of keys) if (collapsed.delete(key)) changed = true
    if (changed) persist()
  }
}
provide(SIDEBAR_COLLAPSE_KEY, collapseContext)

const activeElement = () =>
  scrollRef.value?.querySelector<HTMLElement>('.tn-site-sidebar-link[aria-current="page"]') ?? null

/**
 * On navigation, reveal the path to the new note without changing the state
 * of any other branch.
 */
async function revealActiveAncestry() {
  const active = activeElement()
  const key = active?.closest<HTMLElement>('.tn-site-sidebar-item')?.dataset.tnKey
  if (!key) return
  collapseContext.expand(sidebarAncestorKeys(key))
  // A collapsed target measures as a zero-height box, so layout must settle
  // before anything tries to measure or scroll to it.
  await nextTick()
}

/** Moves the sidebar only — never the article beside it. */
function scrollActiveIntoView() {
  const scroller = scrollRef.value
  const active = activeElement()
  if (!scroller || !active) return
  const view = scroller.getBoundingClientRect()
  const box = active.getBoundingClientRect()
  // Don't reposition for a hidden row or one that's already in view.
  if (box.height === 0 || (box.top >= view.top && box.bottom <= view.bottom)) return
  scroller.scrollTop = centredScrollTop({
    scrollTop: scroller.scrollTop,
    clientHeight: scroller.clientHeight,
    scrollHeight: scroller.scrollHeight,
    targetTop: box.top - view.top,
    targetHeight: box.height
  })
}

let frame = 0
let persistTimer: ReturnType<typeof setTimeout> | undefined

function onScroll() {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    if (!scrollRef.value?.clientHeight) return
    lastVisibleScroll = scrollRef.value.scrollTop
    if (!userBrowsed || filter.value.trim()) return
    clearTimeout(persistTimer)
    persistTimer = setTimeout(persist, 200)
  })
}

function markUserBrowsed() {
  if (filter.value.trim()) return
  userBrowsed = true
}

function flush() {
  clearTimeout(persistTimer)
  persist()
}

onMounted(async () => {
  showIndex.value = readShowNoteIndex(props.base)
  document.documentElement.classList.toggle(SIDEBAR_INDEX_CLASS, !showIndex.value)
  const scroller = scrollRef.value
  if (scroller) {
    scroller.addEventListener('scroll', onScroll, { passive: true })
    for (const event of USER_SCROLL_EVENTS) {
      scroller.addEventListener(event, markUserBrowsed, { passive: true })
    }
    window.addEventListener('pagehide', flush)

    // Apply the stored choice after hydration, independently of scroll position.
    if (stored) {
      collapsed.clear()
      for (const key of stored.collapsed) collapsed.add(key)
    }
    await nextTick()

    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
    // A reload stays on the same note, so don't reopen a branch the reader folded.
    if (!stored || navigation?.type !== 'reload') await revealActiveAncestry()
    // Restore beats locate: a saved offset is a position the reader picked, so
    // only a page with nothing to restore may scroll itself into place.
    if (storedScrollTop !== null) scroller.scrollTop = storedScrollTop
    else scrollActiveIntoView()
  }
  // Everything above is synchronous DOM mutation, so the sidebar is already
  // correct by the time the gate makes it visible again.
  releaseSidebarRestoreGate()
})

onBeforeUnmount(() => {
  const scroller = scrollRef.value
  if (scroller) {
    scroller.removeEventListener('scroll', onScroll)
    for (const event of USER_SCROLL_EVENTS) {
      scroller.removeEventListener(event, markUserBrowsed)
    }
  }
  window.removeEventListener('pagehide', flush)
  if (frame) cancelAnimationFrame(frame)
  clearTimeout(persistTimer)
})
</script>
