<script setup lang="ts">
import WordListHint from './WordListHint.vue'

defineProps<{
  showExpand: boolean
  canNavigate: boolean
}>()

const emit = defineEmits<{
  expand: []
  github: []
  previous: []
  next: []
  close: []
}>()
</script>

<template>
  <header class="word-detail-tools" :class="{ 'has-expand': showExpand }">
    <div class="word-detail-actions">
      <button
        v-if="showExpand"
        type="button"
        class="word-tool word-list-expand"
        aria-label="展开词表"
        title="展开词表"
        @click.stop="emit('expand')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M9 5v14m4-10 3 3-3 3" />
        </svg>
      </button>
      <button
        type="button"
        class="word-tool word-detail-github"
        aria-label="在 GitHub 打开"
        title="在 GitHub 打开"
        @click.stop="emit('github')"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path
            fill="currentColor"
            stroke="none"
            d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8"
          />
        </svg>
      </button>
    </div>

    <div class="word-detail-switcher">
      <WordListHint class="word-detail-flip" text="上一词（← 或 ↑）">
        <button
          type="button"
          class="word-tool"
          :disabled="!canNavigate"
          aria-label="上一词"
          aria-keyshortcuts="ArrowLeft ArrowUp"
          @click.stop="emit('previous')"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg>
        </button>
      </WordListHint>
      <slot name="word-title" />
      <WordListHint class="word-detail-flip" text="下一词（→ 或 ↓）">
        <button
          type="button"
          class="word-tool"
          :disabled="!canNavigate"
          aria-label="下一词"
          aria-keyshortcuts="ArrowRight ArrowDown"
          @click.stop="emit('next')"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>
        </button>
      </WordListHint>
    </div>

    <span class="word-detail-check-status" role="status"><slot name="check-status" /></span>

    <button
      type="button"
      class="word-tool word-detail-close"
      aria-label="关闭详情"
      title="关闭详情"
      @click.stop="emit('close')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
    </button>
  </header>
</template>

<style scoped>
.word-detail-tools {
  --side-width: 24px;
  position: relative;
  z-index: 2;
  display: grid;
  flex: none;
  min-width: 0;
  grid-template-columns: var(--side-width) minmax(0, 1fr) var(--side-width);
  align-items: center;
  gap: 4px;
  padding: 4px var(--word-detail-action-inset, 6px);
  border-bottom: 1px solid var(--tn-c-divider);
  background: var(--tn-c-bg);
}

.word-detail-tools.has-expand {
  --side-width: 52px;
}

.word-detail-actions {
  display: flex;
  min-width: 0;
  gap: 4px;
}

.word-detail-switcher {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) 24px;
  align-items: center;
  gap: 2px;
}

.word-detail-check-status {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.word-tool {
  display: inline-grid;
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--tn-c-text-2);
  cursor: pointer;
}

.word-tool svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.word-tool:hover:not(:disabled) {
  background: var(--tn-c-hover);
  color: var(--tn-c-text);
}

.word-tool:disabled {
  opacity: 0.45;
  cursor: default;
}

.word-detail-flip .word-tool:disabled {
  pointer-events: none;
}

.word-detail-close {
  justify-self: end;
}

@media (hover: hover) {
  /* Keep the same slots while hidden, so neither the label nor click targets jump. */
  .word-detail-tools .word-detail-flip {
    opacity: 0;
    pointer-events: none;
  }

  .word-detail-tools:is(:hover, :has(:focus-visible)) .word-detail-flip {
    opacity: 1;
    pointer-events: auto;
  }
}

/* Use the actual pane width, keeping both sides equal so the word never drifts. */
@container word-detail (max-width: 260px) {
  .word-detail-flip {
    display: none;
  }

  .word-detail-switcher {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container word-detail (max-width: 210px) {
  .word-list-expand {
    display: none;
  }

  .word-detail-tools.has-expand {
    --side-width: 24px;
  }
}

@container word-detail (max-width: 165px) {
  .word-detail-github {
    display: none;
  }
}

@container word-detail (max-width: 82px) {
  .word-detail-tools {
    display: flex;
    justify-content: flex-end;
    padding-inline: 2px;
  }

  .word-detail-actions,
  .word-detail-switcher {
    display: none;
  }
}
</style>
