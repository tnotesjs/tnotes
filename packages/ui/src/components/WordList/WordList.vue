<script setup>
import { marked } from 'marked'
import { computed, ref, onMounted, onUnmounted, nextTick, watch } from 'vue'

import RightClickMenu from './RightClickMenu.vue'
import { WORD_LIST_FEATURES_FULL, resolveWordListFeatures } from './wordListFeatures'
import { rewriteWordMarkdownImages } from './wordListImages'
import { wordListStorageKey } from './wordListStorage'

const DEFAULT_WORDS_BASE_URL = 'https://github.com/tnotesjs/en-words/blob/main/'
const DEFAULT_WORDS_RAW_BASE_URL =
  'https://raw.githubusercontent.com/tnotesjs/en-words/refs/heads/main/'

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
const panelDetail = ref(null)
const panelError = ref('')
const panelLoading = ref(false)
const listWidth = ref(280)
const rootEl = ref(null)
const detailPane = ref(null)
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

async function ensureWord(word) {
  const url = `${props.wordsRawBaseUrl}${wordSlug(word)}.md`
  if (wordCache.has(url)) return wordCache.get(url)
  if (pendingWords.has(url)) return pendingWords.get(url)

  const request = (async () => {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Word request failed: ${response.status}`)
    const markdown = await response.text()
    const html = await marked.parse(rewriteWordMarkdownImages(markdown, url))
    const detail = { markdown, html }
    wordCache.set(url, detail)
    return detail
  })().finally(() => pendingWords.delete(url))
  pendingWords.set(url, request)
  return request
}

const copied = ref(false)
let copiedTimer = null

async function copySelectedMarkdown(event) {
  event.stopPropagation()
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
    field.select()
    document.execCommand('copy')
    field.remove()
  }
  if (current !== selection) return
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => {
    copied.value = false
  }, 1500)
}

function openSelectedOnGithub(event) {
  event.stopPropagation()
  if (!selectedWord.value) return
  window.open(wordGithubUrl(selectedWord.value), '_blank', 'noopener')
}

async function openDetail(word, index) {
  if (!features.value.enableCards || !features.value.enableWordData) return
  const current = ++selection
  selectedWord.value = word
  selectedIndex.value = index
  panelOpen.value = true
  copied.value = false
  clearTimeout(copiedTimer)
  if (detailPane.value) detailPane.value.scrollTop = 0
  panelDetail.value = null
  panelError.value = ''
  panelLoading.value = true
  try {
    const detail = await ensureWord(word)
    if (current === selection) panelDetail.value = detail
  } catch {
    if (current === selection) panelError.value = '无法加载单词内容'
  } finally {
    if (current === selection) panelLoading.value = false
  }
}

function closePanel() {
  selection += 1
  panelOpen.value = false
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

let draggingSplit = false

function clampListWidth(next) {
  const root = rootEl.value
  const total = root ? root.clientWidth : 880
  const minList = 180
  const minDetail = 240
  const maxList = Math.max(minList, Math.min(total - minDetail - 8, 520))
  return Math.min(maxList, Math.max(minList, next))
}

function onSplitMove(event) {
  if (!draggingSplit || !rootEl.value) return
  const left = event.clientX - rootEl.value.getBoundingClientRect().left
  listWidth.value = clampListWidth(left)
}

function stopSplitDrag() {
  draggingSplit = false
  document.removeEventListener('mousemove', onSplitMove)
  document.removeEventListener('mouseup', stopSplitDrag)
}

function startSplitDrag(event) {
  event.preventDefault()
  draggingSplit = true
  document.addEventListener('mousemove', onSplitMove)
  document.addEventListener('mouseup', stopSplitDrag)
}

onMounted(() => {
  loadCheckedStates()
  ready.value = true

  if (typeof document !== 'undefined') {
    document.body.addEventListener('click', hideContextMenu)
  }
})

watch(
  () => [props.storageScope, islandWords.value],
  () => loadCheckedStates()
)

onUnmounted(() => {
  selection += 1
  clearTimeout(copiedTimer)
  stopSplitDrag()
  if (typeof document !== 'undefined') {
    document.body.removeEventListener('click', hideContextMenu)
  }
})
</script>

<template>
  <div
    ref="rootEl"
    class="tn-word-list"
    data-tn-island="word-list"
    :data-words="islandWords"
    :data-need-sort="needSort ? 'true' : 'false'"
    :data-tn-ready="ready ? '1' : '0'"
    :class="{ split: ready && panelOpen && !isMobile }"
  >
    <div v-if="!ready" class="word-list-skeleton" aria-hidden="true">
      <div v-for="(_, index) in sortedWords" :key="`sk-${index}`" class="skeleton-row">
        <span class="skeleton-index"></span>
        <span class="skeleton-check"></span>
        <span class="skeleton-word"></span>
      </div>
    </div>

    <div v-else class="word-list-live" @mousedown.stop>
      <ol
        class="word-list-pane"
        :style="panelOpen && !isMobile ? { width: listWidth + 'px' } : null"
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
            :id="`wl-${index}-${word}`"
            :checked="checkedStates[word]"
            @change="(e) => updateCheckedState(word, e.target.checked)"
          />
          <label :for="`wl-${index}-${word}`">
            <a
              :href="wordGithubUrl(word)"
              :class="{ lineThrough: checkedStates[word] }"
              @contextmenu="(e) => showContextMenu(e, word)"
              @click.ctrl.exact.prevent="handlePronounce(word)"
              @click="(e) => onWordClick(e, word, index)"
            >
              {{ word }}
            </a>
          </label>
        </li>
      </ol>

      <div
        v-if="panelOpen && !isMobile"
        class="word-list-splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="调整单词列表和详情宽度"
        @mousedown="startSplitDrag"
      ></div>

      <aside v-if="panelOpen && !isMobile" ref="detailPane" class="word-detail-pane">
        <div class="word-detail-tools">
          <button
            type="button"
            class="cardTool"
            aria-label="在 GitHub 打开"
            title="在 GitHub 打开"
            @click="openSelectedOnGithub"
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path
                fill="currentColor"
                d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8"
              />
            </svg>
          </button>
          <button
            type="button"
            class="cardTool"
            :disabled="!panelDetail?.markdown"
            :aria-label="copied ? '已复制' : '复制 Markdown'"
            :title="copied ? '已复制' : '复制 Markdown'"
            @click="copySelectedMarkdown"
          >
            <svg v-if="!copied" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                d="M9 9h10v10H9zM5 15V5h10"
              />
            </svg>
            <svg v-else viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                d="m5 12 5 5L20 7"
              />
            </svg>
          </button>
          <button type="button" class="closeBtn" aria-label="关闭详情" @click="closePanel">
            ✖
          </button>
        </div>
        <div class="word-detail-title">{{ selectedWord }}</div>
        <p v-if="panelLoading" role="status">加载中……</p>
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
        <div v-else-if="panelDetail" class="wordCardContent" v-html="panelDetail.html"></div>
      </aside>
    </div>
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
  padding: 12px 16px;
  border: 1px solid var(--tn-c-divider);
  border-radius: 8px;
  max-width: 920px;

  input[type='checkbox'] {
    appearance: none;
    -webkit-appearance: none;
    position: relative;
    box-sizing: border-box;
    flex: none;
    width: 16px;
    height: 16px;
    margin: 0 8px;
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
    color: #4fc3f7;

    &:hover {
      text-decoration: underline !important;
    }

    &.lineThrough {
      color: #999;
      text-decoration: line-through;
    }
  }

  ol {
    list-style: none;
    margin: 0;
    padding-left: 0;

    li {
      display: flex;
      align-items: center;
      margin-bottom: 8px;
      border-radius: 4px;

      &.pronounced,
      &.selected {
        background-color: rgba(255, 255, 0, 0.1);
      }
    }
  }

  .index {
    margin-right: 10px;
    color: #aaa;
  }
}

.word-list-live {
  display: flex;
  align-items: stretch;
  min-width: 0;
}

.word-list-pane {
  flex: 1 1 auto;
  min-width: 0;
}

.tn-word-list.split .word-list-pane {
  flex: 0 0 auto;
  overflow: auto;
  max-height: 70vh;
}

.word-list-splitter {
  flex: 0 0 8px;
  margin: 0 4px;
  cursor: col-resize;
  border-radius: 4px;
  background: var(--tn-c-divider);
}

.word-detail-pane {
  position: relative;
  flex: 1 1 280px;
  min-width: 240px;
  max-height: 70vh;
  overflow: auto;
  padding: 8px 8px 8px 12px;
  border-left: 1px solid var(--tn-c-divider);
}

.word-detail-tools {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-bottom: 8px;
}

.word-detail-title {
  font-weight: 700;
  margin-bottom: 8px;
}

.word-list-skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skeleton-row {
  display: flex;
  align-items: center;
  min-height: 24px;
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

.cardTool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--tn-c-text-2);
  cursor: pointer;

  &:hover {
    background: var(--tn-c-hover);
    color: var(--tn-c-text);
  }

  &:disabled {
    opacity: 0.45;
    cursor: default;
  }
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

.closeBtn {
  margin-left: auto;
  background: none;
  border: none;
  font-size: 16px;
  cursor: pointer;
  color: var(--tn-c-text-2);

  &:hover {
    color: var(--tn-c-text);
  }
}

.wordCardContent {
  :deep(ul) {
    margin: 0.5rem 0;
    padding-left: 1rem;
  }

  :deep(img) {
    max-width: 100%;
    height: auto;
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
