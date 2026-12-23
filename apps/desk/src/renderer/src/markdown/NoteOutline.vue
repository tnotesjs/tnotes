<script setup lang="ts">
import { PageOutlineDepth, usePageOutline } from '@tnotesjs/ui/page-outline'
import { computed } from 'vue'
import type { NoteOutlineHeading } from './noteOutline'

const props = defineProps<{
  headings: NoteOutlineHeading[]
  activeId: string | null
}>()

const emit = defineEmits<{
  select: [id: string]
}>()

const { depth, maxDepth, visibleRows, setDepth, visibleActiveId } = usePageOutline(
  () => props.headings,
  'tnotes-desk:page-outline-depth'
)
const active = computed(() => visibleActiveId(props.activeId))
</script>

<template>
  <nav v-if="headings.length > 0" class="note-outline" aria-label="本页目录">
    <div class="note-outline__header">
      <p class="note-outline__title">本页目录</p>
      <PageOutlineDepth :depth="depth" :max-depth="maxDepth" @change="setDepth" />
    </div>
    <ol class="note-outline__list">
      <li
        v-for="{ heading, depth: rowDepth } in visibleRows"
        :key="heading.id"
        class="note-outline__item"
        :style="{ '--outline-indent': rowDepth - 1 }"
      >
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
  margin: 0;
}

.note-outline__link {
  display: block;
  width: 100%;
  margin: 0;
  padding: 4px 8px;
  padding-inline-start: calc(8px + var(--outline-indent) * 8px);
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
