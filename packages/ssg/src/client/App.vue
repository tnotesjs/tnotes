<template>
  <div
    class="tn-site"
    :class="{ 'sidebar-hidden': sidebarHidden, 'is-wide': articleWide }"
    :style="{ '--sidebar-width': `${sidebarWidth}px` }"
  >
    <header class="tn-site-header" :inert="mobileOpen || searchOpen">
      <a class="tn-site-brand" :href="site.base" title="回到首页">{{ site.title }}</a>
      <div class="tn-site-actions">
        <a
          v-if="site.repositoryUrl"
          class="tn-site-repo-link"
          :href="site.repositoryUrl"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="在 GitHub 上打开这个知识库"
          title="在 GitHub 上打开这个知识库"
        >
          <SiteIcon name="github" />
        </a>
        <button
          type="button"
          class="tn-site-search-button"
          aria-label="搜索"
          title="搜索"
          @click="searchOpen = true"
        >
          <SiteIcon name="search" />
        </button>
        <button type="button" aria-label="切换主题" @click="toggleTheme">◐</button>
        <button
          type="button"
          class="tn-site-drawer-button"
          aria-controls="site-sidebar"
          :aria-expanded="mobileOpen"
          aria-label="显示目录"
          title="显示目录"
          @click="mobileOpen = true"
        >
          <SiteIcon name="outline" />
        </button>
      </div>
    </header>

    <div class="tn-site-body" :inert="searchOpen">
      <div v-if="mobileOpen" class="tn-sidebar-mask" @click="mobileOpen = false" />
      <SidebarNav
        v-if="showSidebarTree"
        :items="site.sidebar"
        :active-route="activeRoute"
        :base="site.base"
        :mobile-open="mobileOpen"
        :desktop-hidden="sidebarHidden"
        :width="sidebarWidth"
        @resize="sidebarWidth = $event"
        @click="closeDrawerOnPick"
      />
      <aside v-else id="site-sidebar" class="tn-site-sidebar" aria-label="笔记目录">
        <a class="tn-site-sidebar-link" :href="site.base">查看完整笔记目录</a>
      </aside>
      <button
        type="button"
        class="tn-sidebar-handle"
        aria-controls="site-sidebar"
        :aria-expanded="sidebarVisible"
        :aria-label="sidebarVisible ? '隐藏目录' : '显示目录'"
        :title="sidebarVisible ? '隐藏目录' : '显示目录'"
        @click="toggleSidebar"
      >
        <SiteIcon name="sidebarCollapse" />
      </button>
      <main :inert="mobileOpen" class="tn-site-main">
        <h1 v-if="isHome" class="tn-home-title">{{ site.title }}</h1>
        <p v-if="isHome" class="tn-home-stats">
          <span>{{ site.corpus.noteCount }} 篇</span>
          <span>{{ charCountLabel }}</span>
        </p>
        <ContributionHeatmap
          v-if="isHome && site.completionStats?.byYear"
          class="tn-home-heatmap"
          :by-year="site.completionStats.byYear"
          title="完成热力图"
        />
        <ArticleTools
          v-if="showArticleTools"
          :desk-url="deskUrl"
          :desk-fallback="page.relativePath.startsWith('notes/') && !deskUrl"
          :source="page.source ?? ''"
          :folded="headingsFolded"
          :can-fold="hasArticleHeadings"
          :wide="articleWide"
          @toggle-fold="headingControls?.toggleAll()"
          @toggle-width="toggleArticleWidth"
        />
        <h1 v-if="showArticleTools" class="tn-article-title">
          <a
            v-if="noteRepoUrl"
            :href="noteRepoUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="tn-article-title-link"
            title="在 GitHub 中打开这篇笔记"
          >
            <span v-if="activeNoteIndex" class="tn-article-title-index"
              >{{ activeNoteIndex }}. </span
            ><span>{{ page.title }}</span>
          </a>
          <span v-else>
            <span v-if="activeNoteIndex" class="tn-article-title-index"
              >{{ activeNoteIndex }}. </span
            ><span>{{ page.title }}</span>
          </span>
        </h1>
        <div class="tn-site-article" ref="article" v-html="pageHtml"></div>
        <div v-if="showArticleTools && page.lastUpdated" class="tn-article-updated">
          <span>最近更新：{{ page.lastUpdated }}</span>
        </div>
        <nav
          v-if="showArticleTools && (pager.prev || pager.next)"
          class="tn-article-pager"
          aria-label="笔记翻页"
        >
          <div class="tn-article-pager-slot">
            <a
              v-if="pager.prev?.link"
              class="tn-article-pager-link is-prev"
              :href="navHref(pager.prev.link)"
            >
              <span class="tn-article-pager-desc">上一篇</span>
              <span class="tn-article-pager-title">
                <span v-if="pager.prev.index" class="tn-pager-index">{{ pager.prev.index }}. </span
                >{{ pager.prev.text }}
              </span>
            </a>
          </div>
          <div class="tn-article-pager-slot">
            <a
              v-if="pager.next?.link"
              class="tn-article-pager-link is-next"
              :href="navHref(pager.next.link)"
            >
              <span class="tn-article-pager-desc">下一篇</span>
              <span class="tn-article-pager-title">
                <span v-if="pager.next.index" class="tn-pager-index">{{ pager.next.index }}. </span
                >{{ pager.next.text }}
              </span>
            </a>
          </div>
        </nav>
        <Discussions v-if="site.discussions && page.noteId" :id="page.noteId" :key="page.noteId" />
      </main>
      <nav
        v-if="visibleOutlineRows.length"
        :inert="mobileOpen"
        class="tn-site-outline"
        aria-label="本页目录"
      >
        <div class="tn-site-outline-header">
          <strong>本页目录</strong>
          <PageOutlineToggle
            :all-collapsed="outlineAllCollapsed"
            :disabled="!outlineCanToggleAll"
            @toggle="toggleOutlineAll"
          />
        </div>
        <ul>
          <li
            v-for="{ heading, depth, hasChildren } in visibleOutlineRows"
            :key="heading.id"
            :style="{ '--outline-indent': depth - 1 }"
          >
            <button
              v-if="hasChildren"
              type="button"
              class="tn-site-outline-fold"
              :aria-expanded="outlineCollapsed.has(heading.id) ? 'false' : 'true'"
              :aria-label="`${outlineCollapsed.has(heading.id) ? '展开' : '折叠'} ${heading.text}`"
              @click="toggleOutline(heading.id)"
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
            <span v-else class="tn-site-outline-fold-spacer" aria-hidden="true"></span>
            <a :href="`#${heading.id}`" @click.prevent="jumpToHeading(heading.id)">{{
              heading.text
            }}</a>
          </li>
        </ul>
      </nav>
    </div>

    <div v-if="searchOpen" class="tn-search-mask" @click.self="searchOpen = false">
      <section
        ref="searchDialog"
        class="tn-search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="搜索笔记"
      >
        <button type="button" class="tn-search-close" @click="searchOpen = false">关闭搜索</button>
        <input
          ref="searchInput"
          v-model="query"
          autofocus
          placeholder="搜索题号、标题和正文"
          role="combobox"
          aria-label="搜索笔记"
          aria-autocomplete="list"
          aria-controls="search-results"
          :aria-expanded="results.length > 0"
          :aria-activedescendant="results.length ? `search-result-${selectedResult}` : undefined"
          @keydown.down.prevent="moveResult(1)"
          @keydown.up.prevent="moveResult(-1)"
          @keydown.enter.prevent="openSelected"
          @keydown.escape="searchOpen = false"
        />
        <p v-if="searchError" role="alert">
          {{ searchError }} <button @click="loadSearch">重试</button>
        </p>
        <p v-else-if="searching">正在载入索引…</p>
        <p v-else-if="query.trim() && !results.length" role="status">没有找到相关笔记</p>
        <ul v-else id="search-results" role="listbox" aria-label="搜索结果">
          <li
            v-for="(result, i) in results"
            :key="result.route"
            :id="`search-result-${i}`"
            role="option"
            :aria-selected="i === selectedResult"
          >
            <a
              :href="navHref(result.route)"
              tabindex="-1"
              :class="{ 'is-selected': i === selectedResult }"
            >
              <strong
                >{{ noteNumber(result.route) ? `${noteNumber(result.route)}. ` : ''
                }}{{ result.title }}</strong
              >
              <small>{{ result.text.slice(0, 120) }}</small>
            </a>
          </li>
        </ul>
      </section>
    </div>

    <ImagePreview v-if="mounted" />
  </div>
</template>

<script setup lang="ts">
import MiniSearch from 'minisearch'
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { ContributionHeatmap } from '@tnotesjs/ui'
import ImagePreview from '@tnotesjs/ui/image-preview'
import { PageOutlineToggle, usePageOutline } from '@tnotesjs/ui/page-outline'
import site from 'virtual:tnotes-site'

import { setupHeadingFolds } from './headingFolds'
import { hydrateIslands } from './hydrateIslands'
import { sidebarNotes, prevNextNotes, noteNumber, clampSidebarWidth } from './navigation'
import { useModalFocus } from './useModalFocus'
import { fetchNotePage, isPlainNoteClick, noteTarget, type NotePagePayload } from './noteNavigation'
// The comments belong to *this* app, not to the article: the article is rendered
// in its own app and injected as HTML, so nothing inside it ever hydrates.
import ArticleTools from './components/ArticleTools.vue'
import Discussions from './components/Discussions.vue'
import SidebarNav from './components/SidebarNav.vue'
import SiteIcon from './components/SiteIcon.vue'
import { canonicalNoteRoute, parseNoteSlug } from './noteRoute'
import { normalizeSearchTerm, tokenizeSearch } from './search'
import type { PageData } from '../types'

const props = defineProps<{
  route: string
  data: PageData
  articleHtml: string
}>()

const routeState = ref(props.route)
const page = ref(props.data)
const pageHtml = ref(props.articleHtml)

const hasArticleHeadings = computed(() => /<h[1-6](?:\s|>)/i.test(pageHtml.value))
const headingsFolded = ref(false)
const article = ref<HTMLElement>()
let headingControls: ReturnType<typeof setupHeadingFolds> | undefined
onBeforeUnmount(() => headingControls?.destroy())
async function jumpToHeading(id: string) {
  const target = document.getElementById(id)
  if (target) {
    headingControls?.reveal(target)
    await nextTick()
    window.history.pushState(null, '', `#${encodeURIComponent(id)}`)
    target.scrollIntoView({ block: 'start' })
  }
}
function formatCharCount(count: number): string {
  if (count < 10000) return `${count} 字`
  const wan = Math.round((count / 10000) * 10) / 10
  const text = Number.isInteger(wan) ? String(wan) : wan.toFixed(1)
  return `${text} 万字`
}

/** 笔记和库根 README 共用顶栏；404 这类生成页没有原文可复制。 */
function isArticlePage(relativePath: string): boolean {
  return relativePath.startsWith('notes/') || relativePath === 'README.md'
}

const isHome = computed(() => routeState.value === '/')
const charCountLabel = computed(() => formatCharCount(site.corpus?.charCount ?? 0))
const showArticleTools = computed(
  () => !isHome.value && page.value.source !== undefined && isArticlePage(page.value.relativePath)
)
const deskUrl = computed(() => {
  if (!isArticlePage(page.value.relativePath) || page.value.relativePath === 'README.md') return ''
  if (!site.kbId || !page.value.noteId) return ''
  const params = new URLSearchParams({ kb: site.kbId, note: page.value.noteId })
  return `tnotes-desk://open?${params.toString()}`
})
const noteRepoUrl = computed(() => {
  const repository = site.repositoryUrl?.replace(/\/+$/, '')
  if (!repository || !isArticlePage(page.value.relativePath)) return ''
  return `${repository}/blob/main/${page.value.relativePath.split('/').map(encodeURIComponent).join('/')}`
})

const articleWide = ref(false)
function toggleArticleWidth() {
  articleWide.value = !articleWide.value
}

type SearchResult = Pick<PageData, 'route' | 'title' | 'text'>

/**
 * The sidebar highlights by note. `/` is the kb home, not a note, so it stays
 * on its own route and lights the「首页」row. A note-shaped path still resolves
 * back to `/notes/{n}`.
 */
const activeRoute = computed(() => {
  if (routeState.value.startsWith('/notes/')) return routeState.value
  const slug = page.value.relativePath.split('/').pop()?.replace(/\.md$/i, '') ?? ''
  const parsed = parseNoteSlug(slug)
  return parsed?.kind === 'index' ? canonicalNoteRoute(parsed.index) : routeState.value
})

const activeNoteIndex = computed(() => noteNumber(activeRoute.value))
const pager = computed(() => prevNextNotes(site.sidebar, activeRoute.value))

const {
  visibleRows: visibleOutlineRows,
  collapsed: outlineCollapsed,
  allCollapsed: outlineAllCollapsed,
  toggle: toggleOutline,
  toggleAll: toggleOutlineAll
} = usePageOutline(() => page.value.headings)
const outlineCanToggleAll = computed(
  () => visibleOutlineRows.value.some((row) => row.hasChildren) || outlineCollapsed.value.size > 0
)

const searchOpen = ref(false)
const searching = ref(false)
const query = ref('')
const searchInput = ref<HTMLInputElement>()
const index = ref<MiniSearch<SearchResult>>()
const searchDialog = ref<HTMLElement>()
const selectedResult = ref(0)
const searchError = ref('')
const notes = sidebarNotes(site.sidebar)
const results = computed<SearchResult[]>(() => {
  const term = query.value.trim()
  if (!term) return []
  const exact = /^\d{1,4}$/.test(term)
    ? notes.find((item) => item.index && Number(item.index) === Number(term))
    : undefined
  const matches = (index.value?.search(term, { prefix: true, fuzzy: 0.2 }) ??
    []) as unknown as SearchResult[]
  const combined = exact?.link
    ? [{ route: exact.link, title: exact.text, text: '题号精确匹配' }, ...matches]
    : matches
  return combined
    .filter((item, i, all) => all.findIndex((other) => other.route === item.route) === i)
    .slice(0, 20)
})
watch(results, () => {
  selectedResult.value = 0
})
async function moveResult(delta: number) {
  if (!results.value.length) return
  selectedResult.value =
    (selectedResult.value + delta + results.value.length) % results.value.length
  await nextTick()
  const item = document.getElementById(`search-result-${selectedResult.value}`)
  const container = searchDialog.value
  if (!item || !container) return
  const box = item.getBoundingClientRect(),
    view = container.getBoundingClientRect()
  if (box.bottom > view.bottom) container.scrollTop += box.bottom - view.bottom
  else if (box.top < view.top) container.scrollTop += box.top - view.top
}
function openSelected() {
  const result = results.value[selectedResult.value]
  if (!result) return
  searchOpen.value = false
  const href = new URL(navHref(result.route), window.location.origin).href
  if (noteTarget(href, window.location, site.base, site.notes)) void navigateTo(href, 'push')
  else window.location.assign(href)
}
useModalFocus(
  searchOpen,
  () => searchDialog.value ?? null,
  () => {
    searchOpen.value = false
  }
)
const sidebarWidth = ref(272)
const sidebarHidden = ref(false)
const mobileOpen = ref(false)
const isMobile = ref(false)
const preferenceKey = `tnotes-sidebar-layout:${site.base}`
let media: MediaQueryList | undefined
function updateMedia() {
  isMobile.value = media?.matches ?? false
  if (!isMobile.value) mobileOpen.value = false
}
function toggleSidebar() {
  if (isMobile.value) mobileOpen.value = !mobileOpen.value
  else sidebarHidden.value = !sidebarHidden.value
}

/**
 * One handle now stands in for the header button and the sidebar's own 收起
 * button, so it has to speak for whichever control owns the sidebar: the drawer
 * on phones, the hidden flag on desktop. `aria-expanded`, the label, and the
 * chevron's direction all read from this, which is what keeps them consistent.
 */
const sidebarVisible = computed(() => (isMobile.value ? mobileOpen.value : !sidebarHidden.value))

/**
 * Picking a note has to put the drawer away on phones. In-page navigation keeps
 * the shell mounted, so close the drawer on the click instead of waiting for a reload.
 */
function closeDrawerOnPick(event: MouseEvent) {
  if (!isMobile.value) return
  if ((event.target as Element | null)?.closest('a')) mobileOpen.value = false
}
useModalFocus(
  mobileOpen,
  () => document.getElementById('site-sidebar'),
  () => {
    mobileOpen.value = false
  }
)
watch([sidebarWidth, sidebarHidden, articleWide], () => {
  try {
    localStorage.setItem(
      preferenceKey,
      JSON.stringify({
        width: sidebarWidth.value,
        hidden: sidebarHidden.value,
        articleWide: articleWide.value
      })
    )
  } catch {
    /* optional preference */
  }
})
onBeforeUnmount(() => media?.removeEventListener('change', updateMedia))

const navHref = (link: string) => {
  if (/^(https?:)?\/\//.test(link)) return link
  return `${site.base}${link.replace(/^\//, '')}`
}

const toggleTheme = () => {
  const root = document.documentElement
  const next = root.classList.contains('dark') ? 'light' : 'dark'
  root.classList.toggle('dark', next === 'dark')
  localStorage.setItem('tnotes-theme', next)
}

async function loadSearch() {
  if (index.value || searching.value) return
  searching.value = true
  searchError.value = ''
  try {
    const response = await fetch(`${site.base}search-index.json`)
    if (!response.ok) throw new Error('index unavailable')
    index.value = MiniSearch.loadJSON<SearchResult>(await response.text(), {
      fields: ['title', 'headings', 'text'],
      storeFields: ['route', 'title', 'text'],
      tokenize: tokenizeSearch,
      processTerm: normalizeSearchTerm,
      searchOptions: { boost: { title: 10, headings: 5, text: 3 } }
    })
  } catch {
    searchError.value = '搜索索引加载失败，请重试。'
  } finally {
    searching.value = false
  }
}
watch(searchOpen, async (open) => {
  if (!open) return
  await nextTick()
  searchInput.value?.focus()
  await loadSearch()
})

// Teleport content is client-only; rendering it during SSR breaks hydration
// (server emits anchors, client expects a v-if comment and the walk drifts).
const mounted = ref(false)

// Deferred pages keep the full tree out of the SSR HTML. The home page still
// renders it, and every page mounts the same interactive sidebar after hydration.
// `always` restores the previous behavior of writing the tree into every page.
const showSidebarTree = computed(
  () => site.sidebarRender !== 'deferred' || isHome.value || mounted.value
)

const pageCache = new Map<string, NotePagePayload>()
let navSeq = 0

async function showLoaded(payload: NotePagePayload, hash: string): Promise<void> {
  headingControls?.destroy()
  headingControls = undefined
  headingsFolded.value = false
  routeState.value = payload.route
  page.value = payload.data
  pageHtml.value = payload.articleHtml
  if (payload.title) document.title = payload.title
  await nextTick()
  if (article.value) {
    headingControls = setupHeadingFolds(article.value, (value) => {
      headingsFolded.value = value
    })
    await hydrateIslands(article.value, { base: site.base })
  }
  const id = hash.startsWith('#') ? decodeURIComponent(hash.slice(1)) : ''
  const target = id ? document.getElementById(id) : null
  if (target) {
    headingControls?.reveal(target)
    target.scrollIntoView({ block: 'start' })
    return
  }
  document.querySelector<HTMLElement>('.tn-site-main')?.scrollTo(0, 0)
  window.scrollTo(0, 0)
}

async function navigateTo(href: string, historyMode: 'push' | 'replace' | 'pop'): Promise<void> {
  const target = noteTarget(href, window.location, site.base, site.notes)
  if (!target) {
    if (historyMode !== 'pop') window.location.assign(href)
    return
  }
  const nextUrl = new URL(target.url, window.location.origin)
  const sameDocument =
    nextUrl.pathname === window.location.pathname && nextUrl.search === window.location.search
  if (historyMode !== 'pop' && sameDocument) {
    if (nextUrl.hash && nextUrl.hash !== window.location.hash) {
      const id = decodeURIComponent(nextUrl.hash.slice(1))
      document.getElementById(id)?.scrollIntoView({ block: 'start' })
      window.history.pushState({ tnotesNav: target.route }, '', nextUrl.href)
    }
    return
  }
  const seq = ++navSeq
  const cached = pageCache.get(target.route)
  let loaded = cached ?? null
  if (!loaded) {
    try {
      loaded = await fetchNotePage(nextUrl.href.split('#')[0])
    } catch {
      loaded = null
    }
  }
  if (seq !== navSeq) return
  if (!loaded) {
    window.location.assign(nextUrl.href)
    return
  }
  pageCache.set(target.route, loaded)
  pageCache.set(loaded.route, loaded)
  if (historyMode === 'push')
    window.history.pushState({ tnotesNav: loaded.route }, '', nextUrl.href)
  else if (historyMode === 'replace')
    window.history.replaceState({ tnotesNav: loaded.route }, '', nextUrl.href)
  await showLoaded(loaded, nextUrl.hash)
}

function onDocumentClick(event: MouseEvent): void {
  if (!isPlainNoteClick(event)) return
  const anchor = (event.target as Element | null)?.closest?.('a')
  if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return
  if (!noteTarget(anchor.href, window.location, site.base, site.notes)) return
  event.preventDefault()
  void navigateTo(anchor.href, 'push')
}

function onPopState(): void {
  void navigateTo(window.location.href, 'pop')
}

onMounted(() => {
  pageCache.set(props.route, {
    route: props.route,
    data: props.data,
    articleHtml: props.articleHtml,
    title: document.title
  })
  window.addEventListener('click', onDocumentClick, true)
  window.addEventListener('popstate', onPopState)
  if (article.value)
    headingControls = setupHeadingFolds(article.value, (value) => {
      headingsFolded.value = value
    })
  mounted.value = true
  media = window.matchMedia('(max-width: 760px)')
  updateMedia()
  media.addEventListener('change', updateMedia)
  try {
    const prefs = JSON.parse(localStorage.getItem(preferenceKey) ?? 'null')
    if (prefs) {
      sidebarWidth.value = clampSidebarWidth(prefs.width)
      sidebarHidden.value = prefs.hidden === true
      articleWide.value = prefs.articleWide === true
    }
    const theme = localStorage.getItem('tnotes-theme')
    if (theme) document.documentElement.classList.toggle('dark', theme === 'dark')
  } catch {
    /* storage is optional */
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('click', onDocumentClick, true)
  window.removeEventListener('popstate', onPopState)
  media?.removeEventListener('change', updateMedia)
})
</script>
