<script setup lang="ts">
defineProps<{ text: string }>()
</script>

<template>
  <span class="word-list-hinted">
    <slot />
    <span class="word-list-hint" aria-hidden="true">{{ text }}</span>
  </span>
</template>

<style scoped>
.word-list-hinted {
  position: relative;
  display: grid;
  min-width: 0;
}

.word-list-hint {
  position: absolute;
  z-index: 1;
  inset-block-start: calc(100% + 6px);
  inset-inline-start: 50%;
  display: none;
  width: max-content;
  max-width: min(230px, calc(100cqw - 16px));
  padding: 5px 8px;
  transform: translateX(-50%);
  border: 1px solid var(--tn-c-divider);
  border-radius: 6px;
  background: var(--tn-c-bg-elv);
  box-shadow: var(--tn-shadow-2);
  color: var(--tn-c-text);
  font-size: 12px;
  line-height: 1.4;
  text-align: start;
  overflow-wrap: anywhere;
  white-space: pre-line;
  pointer-events: none;
}

.word-list-hinted:is(:hover, :has(:focus-visible)) > .word-list-hint {
  display: block;
}
</style>
