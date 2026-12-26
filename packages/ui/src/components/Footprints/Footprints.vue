<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useSlots, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    /** ISO-ish datetime parts: [y, m, d?, h?, min?, s?] */
    times?: number[]
    /** Text paragraphs when not using `#text-area` slot. */
    paragraphs?: string[]
    /** Image URLs when not using `#image-list` slot. */
    images?: string[]
    /** Footer / other info plain text when not using `#other-info` slot. */
    otherInfo?: string
  }>(),
  {
    times: () => [],
    paragraphs: () => [],
    images: () => [],
    otherInfo: ''
  }
)

const slots = useSlots()
const textEl = ref<HTMLElement | null>(null)
const imageEl = ref<HTMLElement | null>(null)

const isCollapsed = ref(true)
const isExpandable = ref(false)
const isModalVisible = ref(false)
const currentIndex = ref(0)
const slottedImages = ref<string[]>([])

const useTextSlot = computed(() => !!slots['text-area'])
const useImageSlot = computed(() => !!slots['image-list'])
const useOtherSlot = computed(() => !!slots['other-info'])

// SSR cannot inspect slot DOM, so fall back to the `images` prop that the
// markdown compiler also passes. After mount, slotted <img> srcs take over.
const resolvedImages = computed(() => {
  if (!useImageSlot.value) return props.images ?? []
  return slottedImages.value.length > 0 ? slottedImages.value : (props.images ?? [])
})
const currentImage = computed(() => resolvedImages.value[currentIndex.value] ?? '')

const imageLayoutClass = computed(() => {
  const n = resolvedImages.value.length
  if (n === 1) return 'fp-layout-1'
  if (n === 2) return 'fp-layout-2'
  if (n === 4) return 'fp-layout-4'
  if (n >= 3) return 'fp-layout-grid'
  return ''
})

const formattedTime = computed(() => {
  const times = props.times ?? []
  if (times.length < 2) return ''
  const [year, month, day, hour, minute, second] = times
  const datePart = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`
  const dayPart = day !== undefined ? `-${String(day).padStart(2, '0')}` : ''
  let timePart = ''
  if (hour !== undefined && minute !== undefined && second !== undefined) {
    timePart = ` ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`
  } else if (hour !== undefined && minute !== undefined) {
    timePart = ` ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  }
  let daysSinceBirthday = ''
  if (day !== undefined) {
    const birthday = new Date(Date.UTC(1999, 5, 29))
    const currentDate = new Date(Date.UTC(year, month - 1, day))
    const diffInDays =
      Math.floor((currentDate.getTime() - birthday.getTime()) / (1000 * 60 * 60 * 24)) + 1
    daysSinceBirthday = `👣 ${diffInDays} | `
  }
  return daysSinceBirthday + datePart + dayPart + timePart
})

function openModal(index: number) {
  currentIndex.value = index
  isModalVisible.value = true
}
function closeModal() {
  isModalVisible.value = false
}
function toggleCollapse() {
  isCollapsed.value = !isCollapsed.value
}

function refreshTextExpandable() {
  if (useTextSlot.value) {
    isExpandable.value = (textEl.value?.children.length ?? 0) > 2
    return
  }
  isExpandable.value = (props.paragraphs?.length ?? 0) > 2
}

function refreshSlottedImages() {
  if (!useImageSlot.value || !imageEl.value) {
    slottedImages.value = []
    return
  }
  const imgs = imageEl.value.querySelectorAll('img')
  slottedImages.value = Array.from(imgs).map((img) => img.currentSrc || img.src)
}

function handleKeyDown(event: KeyboardEvent) {
  if (!isModalVisible.value) return
  if (event.key === 'ArrowLeft' && currentIndex.value > 0) currentIndex.value -= 1
  if (event.key === 'ArrowRight' && currentIndex.value < resolvedImages.value.length - 1)
    currentIndex.value += 1
  if (event.key === 'Escape') closeModal()
}

function refresh() {
  nextTick(() => {
    refreshTextExpandable()
    refreshSlottedImages()
  })
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
  refresh()
})
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeyDown))

watch(
  () => [props.paragraphs, props.images, slots['text-area'], slots['image-list']],
  () => {
    isCollapsed.value = true
    refresh()
  }
)

// First paint (SSR / Desk mount) should already know whether the 全文 button
// belongs on the card. Slot text still waits for onMounted DOM measurement.
if (!slots['text-area']) {
  isExpandable.value = (props.paragraphs?.length ?? 0) > 2
}
</script>

<template>
  <!-- tn-preview-ignore: opt out of Layout ImagePreview so only the in-component modal opens -->
  <div class="tn-footprints tn-preview-ignore">
    <div class="tn-footprints__text">
      <div ref="textEl" class="tn-footprints__text-body" :class="{ 'is-collapsed': isCollapsed }">
        <slot name="text-area">
          <p v-for="(line, i) in paragraphs" :key="i">{{ line }}</p>
        </slot>
      </div>
      <button
        v-if="isExpandable"
        type="button"
        class="tn-footprints__toggle"
        @click="toggleCollapse"
      >
        {{ isCollapsed ? '全文' : '收起' }}
      </button>
    </div>

    <div
      v-if="useImageSlot || images.length"
      ref="imageEl"
      class="tn-footprints__images"
      :class="imageLayoutClass"
    >
      <slot name="image-list" :open-modal="openModal">
        <button
          v-for="(src, index) in images"
          :key="`${src}-${index}`"
          type="button"
          class="tn-footprints__image-btn"
          @click="openModal(index)"
        >
          <img :src="src" alt="" />
        </button>
      </slot>
    </div>

    <div v-show="isModalVisible" class="tn-footprints__modal" @click.self="closeModal">
      <button type="button" class="tn-footprints__modal-close" @click="closeModal">&times;</button>
      <img class="tn-footprints__modal-img" :src="currentImage" alt="Preview" />
    </div>

    <div v-if="formattedTime" class="tn-footprints__time">
      <p>{{ formattedTime }}</p>
    </div>
    <div v-if="useOtherSlot || otherInfo" class="tn-footprints__other">
      <slot name="other-info">
        <p>{{ otherInfo }}</p>
      </slot>
    </div>
  </div>
</template>

<style src="../../styles/footprints.css"></style>
