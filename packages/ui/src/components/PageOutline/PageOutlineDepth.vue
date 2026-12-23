<script setup lang="ts">
defineProps<{ depth: number; maxDepth: number }>()
const emit = defineEmits<{ change: [depth: number] }>()

function change(event: Event) {
  emit('change', Number((event.target as HTMLSelectElement).value))
}
</script>

<template>
  <label v-if="maxDepth > 1" class="tn-outline-depth">
    <span>层级</span>
    <select aria-label="目录显示层级" :value="depth <= maxDepth ? depth : 0" @change="change">
      <option :value="0">全部</option>
      <option v-for="level in maxDepth" :key="level" :value="level">{{ level }} 层</option>
    </select>
  </label>
</template>

<style scoped>
.tn-outline-depth {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  white-space: nowrap;
}

.tn-outline-depth select {
  min-height: 24px;
  margin: 0;
  padding-inline: 4px;
  border: 1px solid var(--tn-c-divider, var(--border));
  border-radius: 4px;
  background: var(--tn-c-bg, Canvas);
  color: inherit;
  font: inherit;
}
</style>
