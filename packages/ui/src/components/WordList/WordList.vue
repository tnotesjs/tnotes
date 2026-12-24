<script setup>
import { marked } from 'marked'
import { computed, ref, onMounted, onUnmounted, nextTick, watch } from 'vue'

import RightClickMenu from './RightClickMenu.vue'
import WordListHeader from './WordListHeader.vue'
import WordListHint from './WordListHint.vue'
import { WORD_LIST_FEATURES_FULL, resolveWordListFeatures } from './wordListFeatures'
import { rewriteWordMarkdownImages } from './wordListImages'
import { splitWordPages } from './wordListPages'
import { wordListStorageKey } from './wordListStorage'

const DEFAULT_WORDS_BASE_URL = 'https://github.com/tnotesjs/en-words/blob/main/'
const DEFAULT_WORDS_RAW_BASE_URL =
  'https://raw.githubusercontent.com/tnotesjs/en-words/refs/heads/main/'
const SNAP_WIDTH = 104
const MIN_DETAIL_WIDTH = 36

const props = defineProps({
  words: {
    type: Array,
    default: () => []
  },
  needSort: {
    type: Boolean,
    default: false
  },
  wordsBaseUrl: {
    type: String,
    default: DEFAULT_WORDS_BASE_URL
  },
  wordsRawBaseUrl: {
    type: String,
    default: DEFAULT_WORDS_RAW_BASE_URL
  },
  /** Capability overrides; omit for full web/core behavior. */
  features: {
    type: Object,
    default: () => ({ ...WORD_LIST_FEATURES_FULL })
  },
  /**
   * 勾选态 localStorage 键的作用域。不传时用 `window.location.pathname`（SSG 一页一路径）；
   * Desk 单页承载多篇笔记，需注入知识库 + 笔记维度，避免勾选态跨笔记串用。
   */
  storageScope: {
    type: String,
    default: ''
  }
})

const features = computed(() => resolveWordListFeatures(props.features))

const isMobile = computed(() => {
  if (typeof navigator === 'undefined') return false
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
})

const ready = ref(false)
const pathname = typeof window !== 'undefined' ? window.location.pathname : ''
const sortedWords = computed(() => {
  const words = [...(props.words ?? [])]
  if (!props.needSort) return words
  return words.sort((a, b) => a.toLowerCase().charCodeAt(0) - b.toLowerCase().charCodeAt(0))
})
const islandWords = computed(() => encodeURIComponent(JSON.stringify(sortedWords.value)))
const checkedStates = ref({})

const storageKey = (word) => wordListStorageKey(props.storageScope, pathname, word)

const loadCheckedStates = () => {
  const next = {}
  sortedWords.value.forEach((word) => {
    next[word] = localStorage.getItem(storageKey(word)) === 'true'
  })
  checkedStates.value = next
}

const updateCheckedState = (word, isChecked) => {
  const key = storageKey(word)
  checkedStates.value[word] = isChecked
  localStorage.setItem(key, isChecked)
}

const checkAll = () => {
  Object.keys(checkedStates.value).forEach((word) => {
    updateCheckedState(word, true)
  })
  hideContextMenu()
}

const reset = () => {
  sortedWords.value.forEach((word) => {
    localStorage.removeItem(storageKey(word))
    checkedStates.value[word] = false
  })
  hideContextMenu()
}

const wordCache = new Map()
const pendingWords = new Map()

const panelOpen = ref(false)
const selectedWord = ref('')
const selectedIndex = ref(-1)
const selectedWordChecked = computed(() => checkedStates.value[selectedWord.value] === true)
const panelDetail = ref(null)
const panelError = ref('')
const panelLoading = ref(false)
const heldPagerPages = ref(0)
const paginationEnabled = ref(true)
const pageIndex = ref(0)
const fullscreen = ref(false)
const fixedHeight = ref(null)
const resizing = ref(false)
let heightDrag = null
const root = ref(null)
const listWidth = ref(280)
const listPane = ref(null)
const detailPane = ref(null)
const listCollapsed = ref(false)
const snapPreview = ref(false)
let savedListScroll = 0
const scrolling = ref({ list: false, detail: false })
const scrollTimers = new Map()
let selection = 0

const contextMenuVisible = ref(false)
const contextMenuX = ref(0)
const contextMenuY = ref(0)
let currentWordForContextMenu = null

function wordSlug(word) {
  return encodeURIComponent(word.toLowerCase().replaceAll(/\s/g, '_'))
}

function wordGithubUrl(word) {
  return `${props.wordsBaseUrl}${wordSlug(word)}.md`
}

function wordRawUrl(word) {
  return `${props.wordsRawBaseUrl}${wordSlug(word)}.md`
}

async function ensureWord(word) {
  const url = wordRawUrl(word)
  if (wordCache.has(url)) return wordCache.get(url)
  if (pendingWords.has(url)) return pendingWords.get(url)

  const request = (async () => {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Word request failed: ${response.status}`)
    const markdown = rewriteWordMarkdownImages(await response.text(), response.url || url)
    const html = await marked.parse(markdown)
    const pages = await Promise.all(
      splitWordPages(markdown).map(async (page) => ({
        markdown: page,
        html: await marked.parse(page)
      }))
    )
    const detail = { markdown, html, pages }
    wordCache.set(url, detail)
    return detail
  })().finally(() => pendingWords.delete(url))
  pendingWords.set(url, request)
  return request
}

const copied = ref(false)
let copiedTimer = null

async function copySelectedMarkdown() {
  const markdown = panelDetail.value?.markdown
  if (!markdown) return
  const current = selection
  try {
    await navigator.clipboard.writeText(markdown)
  } catch {
    const field = document.createElement('textarea')
    field.value = markdown
    field.setAttribute('readonly', '')
    field.style.position = 'fixed'
    field.style.left = '-9999px'
    document.body.append(field)
    const focused = document.activeElement
    try {
      field.select()
      if (!document.execCommand('copy')) return
    } finally {
      field.remove()
      focused?.focus({ preventScroll: true })
    }
  }
  if (current !== selection) return
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => {
    copied.value = false
  }, 1500)
}

function openSelectedOnGithub() {
  if (!selectedWord.value) return
  window.open(wordGithubUrl(selectedWord.value), '_blank', 'noopener')
}

async function openDetail(word, index) {
  if (!features.value.enableCards || !features.value.enableWordData) return
  const current = ++selection
  selectedWord.value = word
  selectedIndex.value = index
  panelOpen.value = true
  pageIndex.value = 0
  copied.value = false
  clearTimeout(copiedTimer)
  if (detailPane.value) detailPane.value.scrollTop = 0
  const cached = wordCache.get(wordRawUrl(word))
  if (cached) {
    panelDetail.value = cached
    panelError.value = ''
    panelLoading.value = false
    heldPagerPages.value = cached.pages.length
    return
  }
  heldPagerPages.value = panelDetail.value?.pages.length ?? 0
  panelDetail.value = null
  panelError.value = ''
  panelLoading.value = true
  try {
    const detail = await ensureWord(word)
    if (current === selection) {
      panelDetail.value = detail
      heldPagerPages.value = detail.pages.length
    }
  } catch {
    if (current === selection) panelError.value = '无法加载单词内容'
  } finally {
    if (current === selection) panelLoading.value = false
  }
}

function closePanel() {
  selection += 1
  panelOpen.value = false
  pageIndex.value = 0
  if (fullscreen.value) exitFullscreen()
  if (listCollapsed.value) restoreList()
  cancelSplitDrag()
  cancelHeightDrag()
  clearScrollActivity()
  void nextTick(keepFocus)
}

const detailPages = computed(() => panelDetail.value?.pages ?? [])
const pagerPageCount = computed(() =>
  panelLoading.value ? heldPagerPages.value : detailPages.value.length
)
const showPager = computed(
  () => paginationEnabled.value && panelOpen.value && pagerPageCount.value > 1
)
const canPaginate = computed(
  () => showPager.value && !panelLoading.value && detailPages.value.length > 1
)
const detailHtml = computed(() => {
  if (!panelDetail.value) return ''
  if (!(paginationEnabled.value && detailPages.value.length > 1)) return panelDetail.value.html
  return detailPages.value[pageIndex.value]?.html ?? panelDetail.value.html
})

function togglePagination() {
  paginationEnabled.value = !paginationEnabled.value
  pageIndex.value = 0
  if (detailPane.value) detailPane.value.scrollTop = 0
}

function movePage(direction) {
  if (!canPaginate.value) return
  const next = pageIndex.value + direction
  if (next < 0 || next >= detailPages.value.length) return
  pageIndex.value = next
  if (detailPane.value) detailPane.value.scrollTop = 0
}

function keepFocus() {
  if (!root.value?.contains(document.activeElement)) {
    root.value?.focus({ preventScroll: true })
  }
}

function imagePreviewOpen() {
  return typeof document !== 'undefined' && Boolean(document.querySelector('.tn-image-preview'))
}

function moveSelection(direction) {
  const count = sortedWords.value.length
  if (!count || (panelOpen.value && count === 1)) return
  const index = panelOpen.value
    ? (selectedIndex.value + direction + count) % count
    : direction > 0
      ? 0
      : count - 1
  void openDetail(sortedWords.value[index], index)
  void nextTick(() => revealSelectedRow(index))
}

function revealSelectedRow(index) {
  const pane = listPane.value
  const row = pane?.children[index]
  if (!pane || !row || listCollapsed.value || index !== selectedIndex.value) return
  // Scroll only the word list, not the surrounding note.
  const top = pane.getBoundingClientRect().top + pane.clientTop
  const bottom = top + pane.clientHeight
  const bounds = row.getBoundingClientRect()
  if (bounds.top < top) pane.scrollTop += bounds.top - top
  else if (bounds.bottom > bottom) pane.scrollTop += bounds.bottom - bottom
}

function toggleSelectedWord() {
  if (!panelOpen.value || !selectedWord.value) return
  const word = selectedWord.value
  updateCheckedState(word, !checkedStates.value[word])
}

function onWordListKeyDown(event) {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    isMobile.value ||
    !features.value.enableCards ||
    !features.value.enableWordData ||
    !sortedWords.value.length ||
    !root.value?.contains(document.activeElement) ||
    imagePreviewOpen()
  ) {
    return
  }
  if (event.key === ' ') {
    const target = event.target
    // Buttons and checkboxes already respond to Space; let them handle it once.
    if (
      !panelOpen.value ||
      !selectedWord.value ||
      target?.isContentEditable ||
      target?.closest?.(
        'button, input, select, textarea, summary, audio, video, [role="button"], [role="checkbox"]'
      )
    ) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) toggleSelectedWord()
    return
  }
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault()
    event.stopPropagation()
    moveSelection(event.key === 'ArrowUp' ? -1 : 1)
    return
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    if (!canPaginate.value) return
    event.preventDefault()
    event.stopPropagation()
    movePage(event.key === 'ArrowLeft' ? -1 : 1)
  }
}

function rowMetrics() {
  const styles = root.value ? getComputedStyle(root.value) : null
  const row = Number.parseFloat(styles?.getPropertyValue('--word-row-height') || '') || 28
  const gap = Number.parseFloat(styles?.getPropertyValue('--word-row-gap') || '') || 4
  return { row, gap }
}

function heightForRows(count) {
  const { row, gap } = rowMetrics()
  return count * row + Math.max(0, count - 1) * gap
}

function clampHeight(value) {
  return Math.round(Math.min(heightForRows(80), Math.max(heightForRows(8), value)))
}

function startHeightDrag(event) {
  if (event.button !== 0 || fullscreen.value || isMobile.value || heightDrag) return
  event.preventDefault()
  const pane = root.value?.querySelector('.word-list-live')
  const startHeight = pane?.getBoundingClientRect().height || heightForRows(40)
  heightDrag = {
    y: event.clientY,
    startHeight,
    pointerId: event.pointerId
  }
  resizing.value = true
  event.currentTarget.setPointerCapture(event.pointerId)
}

function onHeightMove(event) {
  if (!heightDrag || event.pointerId !== heightDrag.pointerId) return
  fixedHeight.value = clampHeight(heightDrag.startHeight + event.clientY - heightDrag.y)
}

function finishHeightDrag(event) {
  if (!heightDrag || event.pointerId !== heightDrag.pointerId) return
  onHeightMove(event)
  heightDrag = null
  resizing.value = false
}

function cancelHeightDrag() {
  heightDrag = null
  resizing.value = false
}

function enterFullscreen() {
  if (!panelOpen.value || isMobile.value) return
  fullscreen.value = true
}

function exitFullscreen() {
  fullscreen.value = false
}

function toggleFullscreen() {
  if (fullscreen.value) exitFullscreen()
  else enterFullscreen()
}

function onFullscreenKeydown(event) {
  if (event.key !== 'Escape' || !fullscreen.value || imagePreviewOpen()) return
  event.preventDefault()
  exitFullscreen()
}

function showScrollThumb(pane) {
  scrolling.value[pane] = true
  clearTimeout(scrollTimers.get(pane))
  scrollTimers.set(
    pane,
    setTimeout(() => {
      scrolling.value[pane] = false
      scrollTimers.delete(pane)
    }, 550)
  )
}

function clearScrollActivity() {
  for (const timer of scrollTimers.values()) clearTimeout(timer)
  scrollTimers.clear()
  scrolling.value = { list: false, detail: false }
}

function onWordClick(event, word, index) {
  if (event.ctrlKey || event.metaKey) return
  event.preventDefault()
  if (isMobile.value) {
    window.open(wordGithubUrl(word), '_blank', 'noopener')
    return
  }
  void openDetail(word, index)
}

const showContextMenu = (e, word) => {
  e.preventDefault()
  currentWordForContextMenu = word
  contextMenuX.value = e.clientX
  contextMenuY.value = e.clientY
  contextMenuVisible.value = true
}

const hideContextMenu = () => {
  contextMenuVisible.value = false
}

let currentPronounceAllIndex = ref(0)
let isPronouncingAll = ref(false)
let pronounceAllInterval = null

const handlePronounceAll = (lang) => {
  if (isPronouncingAll.value) {
    stopPronounceAll()
    return
  }

  const wordsToSpeak = sortedWords.value
  if (!wordsToSpeak.length) return

  currentPronounceAllIndex.value = 0
  isPronouncingAll.value = true

  const speakNext = async () => {
    if (!isPronouncingAll.value || currentPronounceAllIndex.value >= wordsToSpeak.length) {
      stopPronounceAll()
      return
    }

    const word = wordsToSpeak[currentPronounceAllIndex.value]
    const utterance = new SpeechSynthesisUtterance(word)
    utterance.lang = lang
    speechSynthesis.speak(utterance)

    await nextTick()
    currentPronounceAllIndex.value++
  }

  speakNext()
  pronounceAllInterval = setInterval(speakNext, 1500)
  hideContextMenu()
}

const stopPronounceAll = () => {
  isPronouncingAll.value = false
  if (pronounceAllInterval) {
    clearInterval(pronounceAllInterval)
    pronounceAllInterval = null
  }
  speechSynthesis.cancel()
}

const handlePronounce = (word, lang = 'en-GB') => {
  if ('speechSynthesis' in window) {
    stopPronounceAll()
    const utterance = new SpeechSynthesisUtterance(word)
    utterance.lang = lang
    speechSynthesis.speak(utterance)
    hideContextMenu()
  } else {
    alert('您的浏览器不支持语音功能，请尝试使用 Chrome 或 Edge 浏览器。')
  }
}

let splitDrag = null

function onSplitMove(event) {
  const total = listPane.value?.parentElement?.clientWidth
  if (!splitDrag || event.pointerId !== splitDrag.pointerId || !total) return
  const maxList = Math.max(0, total - Math.min(MIN_DETAIL_WIDTH, total / 2) - splitDrag.gutter)
  const next = splitDrag.width + event.clientX - splitDrag.x
  snapPreview.value = next <= splitDrag.threshold
  listWidth.value = Math.min(maxList, Math.max(Math.min(56, maxList), next))
}

function finishSplitDrag(event) {
  if (!splitDrag || event.pointerId !== splitDrag.pointerId) return
  onSplitMove(event)
  if (snapPreview.value) {
    savedListScroll = listPane.value?.scrollTop ?? 0
    listWidth.value = splitDrag.previousWidth
    listCollapsed.value = true
    void nextTick(keepFocus)
  }
  splitDrag = null
  snapPreview.value = false
}

function cancelSplitDrag() {
  if (!splitDrag) return
  listWidth.value = splitDrag.previousWidth
  splitDrag = null
  snapPreview.value = false
}

function restoreList() {
  listCollapsed.value = false
  void nextTick(() => {
    if (listPane.value) listPane.value.scrollTop = savedListScroll
    keepFocus()
  })
}

function startSplitDrag(event) {
  if (event.button !== 0 || splitDrag || !listPane.value) return
  event.preventDefault()
  keepFocus()
  const width = listPane.value.getBoundingClientRect().width
  splitDrag = {
    x: event.clientX,
    width,
    previousWidth: listWidth.value,
    threshold: Math.min(SNAP_WIDTH, width * 0.65),
    gutter: event.currentTarget.offsetWidth,
    pointerId: event.pointerId
  }
  event.currentTarget.setPointerCapture(event.pointerId)
}

onMounted(() => {
  loadCheckedStates()
  ready.value = true

  if (typeof document !== 'undefined') {
    document.body.addEventListener('click', hideContextMenu)
    document.addEventListener('keydown', onFullscreenKeydown)
  }
})

watch(
  () => [props.storageScope, islandWords.value],
  () => loadCheckedStates()
)

onUnmounted(() => {
  selection += 1
  clearTimeout(copiedTimer)
  clearScrollActivity()
  cancelSplitDrag()
  cancelHeightDrag()
  if (typeof document !== 'undefined') {
    document.body.removeEventListener('click', hideContextMenu)
    document.removeEventListener('keydown', onFullscreenKeydown)
  }
})
</script>

<template>
  <div
    ref="root"
    class="tn-word-list"
    data-tn-island="word-list"
    :data-words="islandWords"
    :data-need-sort="needSort ? 'true' : 'false'"
    :data-tn-ready="ready ? '1' : '0'"
    :class="{
      split: ready && panelOpen && !listCollapsed && !isMobile,
      'word-list-mobile': isMobile,
      'is-snapping': snapPreview,
      'is-fullscreen': fullscreen,
      'is-resizing': resizing
    }"
    :style="{
      '--word-index-width': `${String(sortedWords.length).length + 1}ch`,
      '--word-detail-min-width': `${MIN_DETAIL_WIDTH}px`,
      ...(fixedHeight && !fullscreen ? { '--word-fixed-height': `${fixedHeight}px` } : {})
    }"
    tabindex="-1"
    @mousedown.stop
    @click="keepFocus"
    @keydown="onWordListKeyDown"
  >
    <div v-if="!ready" class="word-list-skeleton" aria-hidden="true">
      <div v-for="(_, index) in sortedWords" :key="`sk-${index}`" class="skeleton-row">
        <span class="skeleton-index"></span>
        <span class="skeleton-check"></span>
        <span class="skeleton-word"></span>
      </div>
    </div>

    <div v-else class="word-list-live">
      <ol
        v-show="!listCollapsed"
        ref="listPane"
        class="word-list-pane"
        :class="{ 'is-scrolling': scrolling.list }"
        :style="panelOpen && !isMobile ? { width: listWidth + 'px' } : null"
        @scroll.passive="showScrollThumb('list')"
      >
        <li
          v-for="(word, index) in sortedWords"
          :key="`${index}-${word}`"
          :class="{
            pronounced: isPronouncingAll && currentPronounceAllIndex === index + 1,
            selected: panelOpen && selectedIndex === index
          }"
        >
          <span class="index">{{ index + 1 }}.</span>
          <input
            type="checkbox"
            :aria-label="word"
            :checked="checkedStates[word]"
            @change="(e) => updateCheckedState(word, e.target.checked)"
          />
          <span class="word-label">
            <a
              :href="wordGithubUrl(word)"
              :class="{ lineThrough: checkedStates[word] }"
              :aria-current="panelOpen && selectedIndex === index ? 'true' : undefined"
              :title="word"
              @contextmenu="(e) => showContextMenu(e, word)"
              @click.ctrl.exact.prevent="handlePronounce(word)"
              @click="(e) => onWordClick(e, word, index)"
            >
              {{ word }}
            </a>
          </span>
        </li>
      </ol>

      <div
        v-if="panelOpen && !isMobile && !listCollapsed"
        class="word-list-splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="调整单词列表和详情宽度"
        @pointerdown="startSplitDrag"
        @pointermove="onSplitMove"
        @pointerup="finishSplitDrag"
        @pointercancel="cancelSplitDrag"
        @lostpointercapture="cancelSplitDrag"
      >
        <span v-if="snapPreview" class="word-snap-hint">松手收起词表</span>
      </div>

      <aside v-if="panelOpen && !isMobile" class="word-detail-pane">
        <WordListHeader
          :show-expand="listCollapsed"
          :can-navigate="sortedWords.length > 1"
          @expand="restoreList"
          @github="openSelectedOnGithub"
          @previous="moveSelection(-1)"
          @next="moveSelection(1)"
          @close="closePanel"
        >
          <template #word-title>
            <WordListHint text="点击词名或按空格：勾选或取消勾选">
              <button
                type="button"
                class="word-detail-title"
                :aria-label="`勾选或取消勾选 ${selectedWord}`"
                :aria-pressed="selectedWordChecked"
                aria-keyshortcuts="Space"
                @click.stop="toggleSelectedWord"
              >
                {{ selectedWord }}
              </button>
            </WordListHint>
          </template>
          <template #check-status>{{ selectedWordChecked ? '已勾选' : '未勾选' }}</template>
        </WordListHeader>
        <div class="word-detail-body">
          <div
            ref="detailPane"
            class="word-detail-scroll"
            :class="{ 'is-scrolling': scrolling.detail }"
            @scroll.passive="showScrollThumb('detail')"
          >
            <div v-if="panelLoading" class="wordCardContent word-card-loading" role="status">
              <p><span class="word-card-slot" aria-hidden="true"></span></p>
              <span class="word-card-loading-text">加载中……</span>
            </div>
            <div v-else-if="panelError" class="word-detail-error">
              <p role="status">{{ panelError }}</p>
              <button
                type="button"
                class="word-detail-retry"
                @click="openDetail(selectedWord, selectedIndex)"
              >
                重试
              </button>
            </div>
            <div v-else-if="panelDetail" class="wordCardContent" v-html="detailHtml"></div>
          </div>
          <div v-if="showPager" class="word-detail-pager">
            <button
              type="button"
              class="word-tool"
              aria-label="上一页"
              :disabled="panelLoading || pageIndex <= 0"
              @click.stop="movePage(-1)"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg>
            </button>
            <span>{{ pageIndex + 1 }} / {{ pagerPageCount }}</span>
            <button
              type="button"
              class="word-tool"
              aria-label="下一页"
              :disabled="panelLoading || pageIndex >= pagerPageCount - 1"
              @click.stop="movePage(1)"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>
            </button>
          </div>
          <div v-if="panelDetail?.markdown" class="word-detail-float">
            <button
              type="button"
              class="word-detail-copy"
              :aria-label="copied ? '已复制' : '复制词条 Markdown'"
              :title="copied ? '已复制' : '复制词条 Markdown'"
              @click.stop="copySelectedMarkdown"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path v-if="copied" d="m5 12 5 5L20 7" />
                <path v-else d="M9 9h10v10H9zM5 15V5h10" />
              </svg>
            </button>
            <button
              type="button"
              class="word-detail-copy"
              :aria-label="paginationEnabled ? '关闭分页' : '开启分页'"
              :title="paginationEnabled ? '关闭分页' : '开启分页'"
              :aria-pressed="paginationEnabled"
              @click.stop="togglePagination"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M7 5h10M7 12h10M7 19h10" />
              </svg>
            </button>
            <button
              type="button"
              class="word-detail-copy"
              :aria-label="fullscreen ? '退出全屏' : '全屏查看'"
              :title="fullscreen ? '退出全屏' : '全屏查看'"
              @click.stop="toggleFullscreen"
            >
              <svg v-if="fullscreen" viewBox="0 0 24 24" aria-hidden="true" data-fill="true">
                <path
                  fill="currentColor"
                  stroke="none"
                  d="m10 15.4l-5.9 5.9q-.275.275-.7.275t-.7-.275t-.275-.7t.275-.7L8.6 14H5q-.425 0-.712-.288T4 13t.288-.712T5 12h6q.425 0 .713.288T12 13v6q0 .425-.288.713T11 20t-.712-.288T10 19zm5.4-5.4H19q.425 0 .713.288T20 11t-.288.713T19 12h-6q-.425 0-.712-.288T12 11V5q0-.425.288-.712T13 4t.713.288T14 5v3.6l5.9-5.9q.275-.275.7-.275t.7.275t.275.7t-.275.7z"
                />
              </svg>
              <svg v-else viewBox="0 0 24 24" aria-hidden="true" data-fill="true">
                <path
                  fill="currentColor"
                  stroke="none"
                  d="M9.793 12.793a1 1 0 0 1 1.497 1.32l-.083.094L6.414 19H9a1 1 0 0 1 .117 1.993L9 21H4a1 1 0 0 1-.993-.883L3 20v-5a1 1 0 0 1 1.993-.117L5 15v2.586zM20 3a1 1 0 0 1 .993.883L21 4v5a1 1 0 0 1-1.993.117L19 9V6.414l-4.793 4.793a1 1 0 0 1-1.497-1.32l.083-.094L17.586 5H15a1 1 0 0 1-.117-1.993L15 3z"
                />
              </svg>
            </button>
          </div>
        </div>
      </aside>
    </div>
    <div
      v-if="ready && !isMobile && !fullscreen"
      class="word-list-resize"
      title="拖动调整高度"
      aria-hidden="true"
      @pointerdown="startHeightDrag"
      @pointermove="onHeightMove"
      @pointerup="finishHeightDrag"
      @pointercancel="finishHeightDrag"
    ></div>
  </div>

  <RightClickMenu
    v-if="!isMobile"
    :show="contextMenuVisible"
    :x="contextMenuX"
    :y="contextMenuY"
    @pronounce="(lang) => handlePronounce(currentWordForContextMenu, lang)"
    @pronounceAll="(lang) => handlePronounceAll(lang)"
    @checkAll="checkAll"
    @reset="reset"
  />
</template>

<style scoped lang="scss">
.tn-word-list {
  --word-row-height: max(28px, 1.75rem);
  --word-row-gap: 4px;
  --word-card-height-limit: calc(40 * var(--word-row-height) + 39 * var(--word-row-gap));
  padding: 12px 16px;
  border: 1px solid var(--tn-c-divider);
  border-radius: 8px;
  max-width: 920px;

  &:focus-visible {
    outline: 1px solid var(--tn-c-brand);
    outline-offset: 2px;
  }

  input[type='checkbox'] {
    appearance: none;
    -webkit-appearance: none;
    position: relative;
    box-sizing: border-box;
    flex: none;
    width: 16px;
    height: 16px;
    margin: 0;
    border: 1px solid var(--tn-c-task-check-border);
    border-radius: 4px;
    background: var(--tn-c-task-check-bg);
    cursor: pointer;

    &:checked {
      border-color: var(--tn-c-task-check);
      background: var(--tn-c-task-check);
    }

    &:checked::after {
      content: '';
      position: absolute;
      left: 4.5px;
      top: 1px;
      width: 4px;
      height: 9px;
      border: solid #fff;
      border-width: 0 2px 2px 0;
      transform: rotate(45deg);
    }
  }

  a {
    text-decoration: none;
    color: var(--tn-c-link);

    &:hover {
      text-decoration: underline !important;
    }

    &.lineThrough {
      color: var(--tn-c-text-2);
      text-decoration: line-through;
    }
  }

  .word-list-pane {
    margin: 0;
    padding-left: 0;
    list-style: none;

    > li {
      display: grid;
      grid-template-columns: var(--word-index-width) 16px minmax(0, 1fr);
      align-items: center;
      column-gap: 8px;
      box-sizing: border-box;
      block-size: var(--word-row-height);
      margin: 0;
      padding: 2px 8px;
      border-radius: 6px;

      & + li {
        margin-block-start: var(--word-row-gap);
      }

      &.pronounced,
      &.selected {
        background-color: color-mix(in srgb, var(--tn-c-selection) 70%, transparent);

        a:not(.lineThrough) {
          color: var(--tn-c-text);
        }

        input:not(:checked) {
          border-color: color-mix(in srgb, var(--tn-c-task-check-border) 52%, var(--tn-c-text-2));
        }
      }
    }
  }

  .word-label {
    min-width: 0;

    a {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;

      &:focus,
      &:focus-visible {
        outline: none;
      }
    }
  }

  .index {
    color: var(--tn-c-text-2);
    font-variant-numeric: tabular-nums;
    text-align: end;
    white-space: nowrap;
  }
}

.tn-word-list:not(.word-list-mobile) :is(.word-list-live, .word-list-skeleton) {
  // Both panes share the taller intrinsic height, capped identically with or without a card.
  max-block-size: var(--word-fixed-height, var(--word-card-height-limit));
}

.tn-word-list:not(.word-list-mobile):not(.is-fullscreen) :is(.word-list-live, .word-list-skeleton) {
  block-size: var(--word-fixed-height, auto);
}

.tn-word-list.is-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  flex-direction: column;
  max-width: none;
  width: auto;
  height: auto;
  border-radius: 0;
  background: var(--tn-c-bg);
}

.tn-word-list.is-fullscreen .word-list-live {
  flex: 1 1 auto;
  min-height: 0;
  max-block-size: none;
  block-size: auto;
}

.word-list-resize {
  position: relative;
  height: 10px;
  margin: -5px -16px -12px;
  cursor: ns-resize;
  touch-action: none;
}

.word-list-resize::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 3px;
  width: 36px;
  height: 4px;
  border-radius: 2px;
  background: var(--tn-c-divider-strong, var(--tn-c-divider));
  opacity: 0;
  transform: translateX(-50%);
  transition: opacity 0.12s;
}

.tn-word-list:hover .word-list-resize::after,
.tn-word-list.is-resizing .word-list-resize::after {
  opacity: 1;
}

.tn-word-list.is-resizing {
  cursor: ns-resize;
  user-select: none;
}

.word-list-live {
  --word-splitter-width: 14px;
  display: flex;
  align-items: stretch;
  min-width: 0;
}

.word-list-pane {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden auto;
}

.tn-word-list.split .word-list-pane {
  flex: 0 0 auto;
  max-width: calc(100% - min(var(--word-detail-min-width), 50%) - var(--word-splitter-width));
  padding-inline-end: 4px;
}

.word-list-splitter {
  position: relative;
  flex: 0 0 var(--word-splitter-width);
  cursor: col-resize;
  touch-action: none;

  // A hairline divider, not a second thumb next to the list's scrollbar.
  &::after {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 50%;
    width: 1px;
    background: var(--tn-c-divider);
    content: '';
  }

  &:hover::after,
  &:active::after {
    background: var(--tn-c-brand);
  }
}

.is-snapping .word-list-pane {
  opacity: 0.55;
}

.word-snap-hint {
  position: absolute;
  z-index: 1;
  inset-block-start: 40px;
  inset-inline-start: 100%;
  padding: 4px 8px;
  border: 1px solid var(--tn-c-divider);
  border-radius: 6px;
  background: var(--tn-c-bg-elv);
  font-size: 12px;
  white-space: nowrap;
  pointer-events: none;
}

.word-detail-pane {
  --word-detail-action-inset: 6px;
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  container: word-detail / inline-size;
}

.word-detail-title {
  min-width: 0;
  overflow: hidden;
  padding: 0 4px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  font-weight: 600;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;

  &[aria-pressed='true'] {
    color: var(--tn-c-success);
  }
}

.word-detail-body {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}

.word-detail-scroll {
  position: relative;
  z-index: 0;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 8px;
  overflow-wrap: anywhere;
}

.word-detail-float {
  position: absolute;
  z-index: 1;
  inset-block-start: 6px;
  inset-inline-end: var(--word-detail-action-inset);
  display: flex;
  gap: 4px;
}

.word-detail-copy {
  // Anchor to the card, not to the scrolling content or the window.
  display: inline-grid;
  width: 24px;
  height: 24px;
  padding: 0;
  place-items: center;
  border: 1px solid var(--tn-c-divider);
  border-radius: 4px;
  background: var(--tn-c-bg-elv);
  color: var(--tn-c-text-2);
  cursor: pointer;

  &:hover,
  &:focus-visible {
    background: color-mix(in srgb, var(--tn-c-bg-elv) 86%, var(--tn-c-text));
    color: var(--tn-c-text);
  }

  svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  svg[data-fill='true'] {
    fill: currentColor;
    stroke: none;
  }
}

@media (hover: hover) {
  .word-detail-float {
    opacity: 0;
    pointer-events: none;
  }

  .word-detail-body:hover > .word-detail-float,
  .word-detail-float:focus-within {
    opacity: 1;
    pointer-events: auto;
  }
}

@container word-detail (max-width: 120px) {
  .word-detail-float {
    display: none;
  }
}

.word-detail-pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 4px 8px 8px;
  color: var(--tn-c-text-2);
  font-size: 12px;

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
}

:is(.word-list-pane, .word-detail-scroll) {
  --word-scroll-thumb: color-mix(in srgb, var(--tn-c-text-2) 65%, transparent);
  // Keep the native scroll area and its width stable, even in Desk with custom global thumbs.
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;

  &.is-scrolling {
    scrollbar-color: var(--word-scroll-thumb) transparent;
  }

  &::-webkit-scrollbar-thumb {
    background-color: transparent;
  }

  &.is-scrolling::-webkit-scrollbar-thumb {
    background-color: var(--word-scroll-thumb);
  }
}

.word-list-skeleton {
  display: flex;
  flex-direction: column;
  gap: var(--word-row-gap);
  overflow: hidden;
}

.skeleton-row {
  display: flex;
  flex: 0 0 var(--word-row-height);
  align-items: center;
}

.skeleton-index,
.skeleton-check,
.skeleton-word {
  display: block;
  background: color-mix(in srgb, var(--tn-c-text) 12%, transparent);
  border-radius: 4px;
}

.skeleton-index {
  width: 22px;
  height: 12px;
  margin-right: 10px;
}

.skeleton-check {
  width: 16px;
  height: 16px;
  margin: 0 8px;
}

.skeleton-word {
  width: 88px;
  height: 12px;
}

.word-detail-retry {
  padding: 4px 10px;
  border: 1px solid var(--tn-c-divider);
  border-radius: 4px;
  background: var(--tn-c-bg-soft);
  color: var(--tn-c-text);
  font: inherit;
  cursor: pointer;
}

.word-card-loading {
  position: relative;
}

.word-card-slot,
.wordCardContent :deep(img) {
  display: block;
  width: 100%;
  max-width: 100%;
  height: auto;
  aspect-ratio: 3 / 4;
  object-fit: contain;
  background: var(--tn-c-bg-soft);
}

.word-card-loading-text {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--tn-c-text-2);
}

.wordCardContent {
  :deep(ul) {
    margin: 0.5rem 0;
    padding-left: 1rem;
  }
}
</style>

<style lang="scss">
.tn-word-list ol {
  list-style: none;
  margin: 0;
  padding-left: 0;
}

.tn-word-list[data-tn-ready='0'] .word-list-live,
.tn-word-list:not([data-tn-ready]) ol {
  display: none;
}
</style>
