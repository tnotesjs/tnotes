<script setup lang="ts">
defineProps<{ allCollapsed: boolean; disabled?: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <button
    v-if="!disabled"
    type="button"
    class="tn-outline-toggle"
    :aria-label="allCollapsed ? '全部展开' : '全部折叠'"
    :title="allCollapsed ? '全部展开' : '全部折叠'"
    @click="emit('toggle')"
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        :d="
          allCollapsed
            ? 'M2 4h20v2H2zm0 5.57L5.887 12L2 14.43zM7 11h15v2H7zm-5 7h20v2H2z'
            : 'M2 4h20v2H2zm0 5.57L5.887 12L2 14.43zM7 11h15v2H7zm-5 7h20v2H2z'
        "
      />
    </svg>
  </button>
</template>

<style scoped>
.tn-outline-toggle {
  display: inline-grid;
  width: 24px;
  height: 24px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.tn-outline-toggle:hover,
.tn-outline-toggle:focus-visible {
  background: color-mix(in srgb, currentColor 12%, transparent);
}

.tn-outline-toggle svg {
  width: 16px;
  height: 16px;
}
</style>
