<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import PageOutlineToggle from './PageOutlineToggle.vue'
import Tooltip from './PageOutlineTooltip.vue'
import { usePageOutline } from './pageOutline'

const props = defineProps<{
  headings: readonly { id: string; level: number; text: string }[]
  activeId: string | null
  pinned: boolean
  pinUnavailableReason?: string | null
  linkHeadings?: boolean
}>()

const emit = defineEmits<{
  select: [id: string]
  layoutChange: []
  togglePin: []
}>()

const { rows, visibleRows, collapsed, allCollapsed, toggle, toggleAll, visibleActiveId } =
  usePageOutline(() => props.headings)
const active = computed(() => visibleActiveId(props.activeId))
const canToggleAll = computed(() => rows.value.some((row) => row.hasChildren))
const panelId = useId()
const rail = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const pinControl = ref<HTMLButtonElement | null>(null)
const tickViewport = ref<HTMLElement | null>(null)
const list = ref<HTMLOListElement | null>(null)
const hovered = ref(false)
const activated = ref(false)
const docked = computed(
  () => props.pinned && !props.pinUnavailableReason && props.headings.length > 0
)
const expanded = computed(() => docked.value || hovered.value || activated.value)
const floating = computed(() => expanded.value && !docked.value)
const pinLabel = computed(() => (docked.value ? '隐藏大纲' : '显示大纲'))

function enter(event: PointerEvent): void {
  if (event.pointerType === 'mouse') hovered.value = true
}

function leave(): void {
  hovered.value = false
}

async function openFromRail(): Promise<void> {
  activated.value = true
  await nextTick()
  pinControl.value?.focus({ preventScroll: true })
}

function onFocusIn(event: FocusEvent): void {
  const target = event.target
  if (
    target instanceof HTMLElement &&
    panel.value?.contains(target) &&
    target.matches(':focus-visible')
  ) {
    activated.value = true
  }
}

function onFocusOut(event: FocusEvent): void {
  const next = event.relatedTarget
  if (!(next instanceof Node) || !(event.currentTarget as HTMLElement).contains(next)) {
    activated.value = false
  }
}

async function dismiss(event: KeyboardEvent): Promise<void> {
  if (docked.value || !expanded.value) return
  event.preventDefault()
  event.stopPropagation()
  leave()
  activated.value = false
  await nextTick()
  rail.value?.focus({ preventScroll: true })
}

function togglePin(): void {
  if (!props.pinUnavailableReason) emit('togglePin')
}

function selectHeading(event: MouseEvent, id: string): void {
  if (props.linkHeadings) {
    // Keep native link actions (open in new tab, copy, etc.) on static sites.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return
    event.preventDefault()
  }
  if (!docked.value) {
    leave()
    activated.value = false
  }
  emit('select', id)
}

watch(docked, async (isDocked) => {
  if (isDocked) return
  const restoreFocus = panel.value?.contains(document.activeElement)
  leave()
  activated.value = false
  if (restoreFocus) {
    await nextTick()
    rail.value?.focus({ preventScroll: true })
  }
})
watch(docked, () => emit('layoutChange'), { flush: 'post' })

function revealWithin(scroller: HTMLElement | null, selector: string, centered = false): void {
  const current = scroller?.querySelector(selector)
  if (!scroller || !current) return
  const top = scroller.getBoundingClientRect().top + scroller.clientTop
  const height = scroller.clientHeight
  if (!height) return
  const row = current.getBoundingClientRect()
  if (centered) scroller.scrollTop += row.top - top + (row.height - height) / 2
  else if (row.top < top) scroller.scrollTop += row.top - top
  else if (row.bottom > top + height) scroller.scrollTop += row.bottom - top - height
}

function centerCurrentHeading(): void {
  revealWithin(list.value, '[aria-current="location"]', true)
}

watch(
  [floating, list],
  async ([open]) => {
    if (!open) return
    // Wait for v-show before measuring; pinning and body scroll don't move the list.
    await nextTick()
    if (floating.value) centerCurrentHeading()
  },
  { flush: 'post' }
)

watch(
  [expanded, () => props.activeId, tickViewport],
  async ([open, , viewport]) => {
    if (open) return
    await nextTick()
    if (!expanded.value) revealWithin(viewport, '.is-active')
  },
  { flush: 'post' }
)
</script>

<template>
  <div
    v-if="headings.length > 0"
    class="note-outline-frame"
    :data-mode="docked ? 'pinned' : floating ? 'floating' : 'rail'"
    @pointerenter="enter"
    @pointerleave="leave"
    @focusin="onFocusIn"
    @focusout="onFocusOut"
    @keydown.esc="dismiss"
  >
    <button
      v-show="!expanded"
      ref="rail"
      type="button"
      class="note-outline__rail"
      aria-label="打开大纲"
      aria-expanded="false"
      :aria-controls="panelId"
      @click="openFromRail"
    >
      <span ref="tickViewport" class="note-outline__tick-viewport" aria-hidden="true">
        <span
          v-for="{ heading } in rows"
          :key="heading.id"
          class="note-outline__tick"
          :class="{ 'is-active': heading.id === activeId }"
          :style="{ '--outline-level': heading.level }"
        />
      </span>
    </button>
    <nav v-show="expanded" :id="panelId" ref="panel" class="note-outline" aria-label="大纲">
      <div class="note-outline__header">
        <Tooltip class="note-outline__title-group" label="点击定位到当前章节" align="start">
          <button
            type="button"
            class="note-outline__title"
            aria-label="大纲：定位到当前章节"
            @click="centerCurrentHeading"
          >
            大纲
          </button>
        </Tooltip>
        <Tooltip v-if="canToggleAll" :label="allCollapsed ? '点击展开' : '点击折叠'" align="end">
          <PageOutlineToggle
            :all-collapsed="allCollapsed"
            :aria-label="allCollapsed ? '展开大纲' : '折叠大纲'"
            :title="undefined"
            @toggle="toggleAll"
          />
        </Tooltip>
        <Tooltip :label="pinUnavailableReason ?? pinLabel" align="end">
          <button
            ref="pinControl"
            type="button"
            class="note-outline__pin"
            :aria-label="pinUnavailableReason ?? pinLabel"
            :aria-pressed="docked"
            :aria-disabled="Boolean(pinUnavailableReason)"
            @click="togglePin"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="M15 5v14" />
              <path v-if="!docked" d="M3 3l18 18" />
            </svg>
          </button>
        </Tooltip>
      </div>
      <ol ref="list" class="note-outline__list">
        <li
          v-for="{ heading, depth, hasChildren } in visibleRows"
          :key="heading.id"
          class="note-outline__item"
          :style="{ '--outline-indent': depth - 1 }"
        >
          <button
            v-if="hasChildren"
            type="button"
            class="note-outline__fold"
            :aria-expanded="!collapsed.has(heading.id)"
            :aria-label="`${collapsed.has(heading.id) ? '展开' : '折叠'} ${heading.text}`"
            @click="toggle(heading.id)"
          >
            <svg viewBox="0 0 12 12" aria-hidden="true">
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
          <span v-else class="note-outline__fold-spacer" aria-hidden="true"></span>
          <component
            :is="linkHeadings ? 'a' : 'button'"
            :type="linkHeadings ? undefined : 'button'"
            :href="linkHeadings ? `#${encodeURIComponent(heading.id)}` : undefined"
            class="note-outline__link"
            :class="{ 'is-active': heading.id === active }"
            :aria-current="heading.id === active ? 'location' : undefined"
            :title="heading.text"
            @click="selectHeading($event, heading.id)"
          >
            <span class="note-outline__link-label">{{ heading.text }}</span>
          </component>
        </li>
      </ol>
    </nav>
  </div>
</template>

<style scoped>
.note-outline-frame {
  display: flex;
  min-width: 0;
  min-height: 0;
}

.note-outline-frame:not([data-mode='pinned']) {
  position: absolute;
  z-index: 4;
  inset-block: 16px;
  inset-inline-end: var(--note-outline-offset, 6px);
  align-items: flex-start;
}

.note-outline-frame[data-mode='rail'] {
  width: 28px;
  align-items: center;
  pointer-events: none;
}

.note-outline-frame[data-mode='floating'] {
  width: var(--note-outline-floating-width, 224px);
}

.note-outline-frame[data-mode='pinned'] {
  flex: none;
  width: var(--note-outline-width, 224px);
  padding-block: 16px;
}

.note-outline__rail {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  width: 100%;
  min-height: 24px;
  max-height: 100%;
  overflow: hidden;
  padding: 6px 5px;
  border: 0;
  background: transparent;
  color: var(--tn-c-text-2);
  cursor: pointer;
  pointer-events: auto;
}

.note-outline__tick-viewport {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.note-outline__tick {
  position: relative;
  flex: 0 0 10px;
}

.note-outline__tick::before {
  position: absolute;
  inset-block-start: 50%;
  inset-inline-end: 0;
  width: max(4px, calc(21px - var(--outline-level) * 3px));
  height: min(1px, 100%);
  background: currentColor;
  transform: translateY(-50%);
  content: '';
  opacity: 0.45;
}

.note-outline__tick.is-active::before {
  height: min(2px, 100%);
  color: var(--tn-c-brand-strong);
  opacity: 1;
}

.note-outline {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  padding: 7px 4px 8px 8px;
  color: var(--tn-c-text-2);
}

.note-outline__header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  margin-bottom: 6px;
  padding-block-end: 4px;
  padding-inline: 8px 4px;
  border-bottom: 1px solid var(--note-outline-divider, var(--tn-c-divider));
}

.note-outline__title-group {
  margin-inline-end: auto;
}

.note-outline__title {
  min-height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--tn-c-text-2);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
}

.note-outline__title:is(:hover, :focus-visible) {
  color: var(--tn-c-text);
}

.note-outline__pin {
  display: inline-grid;
  width: 24px;
  height: 24px;
  padding: 0;
  place-items: center;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.note-outline__pin svg {
  width: 16px;
  height: 16px;
}

.note-outline__pin[aria-disabled='true'] {
  opacity: 0.45;
  cursor: default;
}

.note-outline__pin:not([aria-disabled='true']):is(:hover, :focus-visible) {
  color: var(--tn-c-text);
}

.note-outline__list {
  --outline-indent-step: 16px;
  min-height: 0;
  margin: 0;
  padding: 2px 6px 2px 2px;
  overflow: hidden auto;
  overscroll-behavior-y: contain;
  list-style: none;
}

.note-outline__item {
  position: relative;
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  align-items: center;
  margin: 0;
  padding-inline-start: calc(var(--outline-indent) * var(--outline-indent-step));
}

.note-outline__item::before {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  inline-size: calc(var(--outline-indent) * var(--outline-indent-step));
  background: repeating-linear-gradient(
    to right,
    transparent 0 8px,
    var(--note-outline-divider, var(--tn-c-divider)) 8px 9px,
    transparent 9px var(--outline-indent-step)
  );
  pointer-events: none;
  content: '';
}

.note-outline__fold,
.note-outline__fold-spacer {
  width: 16px;
  height: 18px;
}

.note-outline__fold {
  display: inline-grid;
  padding: 0;
  place-items: center;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.note-outline__fold svg {
  width: 12px;
  height: 12px;
  transition: transform 0.12s;
}

.note-outline__fold[aria-expanded='true'] svg {
  transform: rotate(90deg);
}

.note-outline__link {
  display: block;
  width: 100%;
  margin: 0;
  padding: 4px 8px;
  border: 0;
  background: transparent;
  color: var(--tn-c-text-2);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: left;
  text-decoration: none;
}

.note-outline__link-label {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-outline__link:hover {
  color: var(--tn-c-text);
  text-decoration: underline;
}

.note-outline__link.is-active {
  color: var(--tn-c-brand-strong);
  font-weight: 600;
}
</style>
