<script setup lang="ts">
import { PageOutlineToggle, usePageOutline } from '@tnotesjs/ui/page-outline'
import { computed } from 'vue'
import type { NoteOutlineHeading } from './noteOutline'

const props = defineProps<{
  headings: NoteOutlineHeading[]
  activeId: string | null
}>()

const emit = defineEmits<{
  select: [id: string]
}>()

const { visibleRows, collapsed, allCollapsed, toggle, toggleAll, visibleActiveId } = usePageOutline(
  () => props.headings
)
const active = computed(() => visibleActiveId(props.activeId))
const canToggleAll = computed(
  () =>
    props.headings.length > 0 &&
    (visibleRows.value.some((row) => row.hasChildren) || collapsed.value.size > 0)
)
</script>

<template>
  <nav v-if="headings.length > 0" class="note-outline" aria-label="本页目录">
    <div class="note-outline__header">
      <p class="note-outline__title">本页目录</p>
      <PageOutlineToggle
        :all-collapsed="allCollapsed"
        :disabled="!canToggleAll"
        @toggle="toggleAll"
      />
    </div>
    <ol class="note-outline__list">
      <li
        v-for="{ heading, depth: rowDepth, hasChildren } in visibleRows"
        :key="heading.id"
        class="note-outline__item"
        :style="{ '--outline-indent': rowDepth - 1 }"
      >
        <button
          v-if="hasChildren"
          type="button"
          class="note-outline__fold"
          :aria-expanded="collapsed.has(heading.id) ? 'false' : 'true'"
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
        <button
          type="button"
          class="note-outline__link"
          :class="{ 'is-active': heading.id === active }"
          :aria-current="heading.id === active ? 'location' : undefined"
          :title="heading.text"
          @click="emit('select', heading.id)"
        >
          {{ heading.text }}
        </button>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.note-outline {
  box-sizing: border-box;
  flex: none;
  width: 208px;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  padding: 28px 16px 32px 12px;
  border-left: 1px solid var(--border);
  color: var(--muted);
}

.note-outline__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  padding-inline: 8px;
}

.note-outline__title {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
}

.note-outline__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.note-outline__item {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  align-items: center;
  margin: 0;
  padding-inline-start: calc(var(--outline-indent) * 8px);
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
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-outline__link:hover {
  background: var(--hover);
  color: var(--editor-text);
}

.note-outline__link.is-active {
  color: var(--accent-strong);
  font-weight: 600;
}
</style>
