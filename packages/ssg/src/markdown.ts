/**
 * src/markdown.ts
 *
 * The TNotes markdown pipeline: markdown-it + Vue SFC, shared code blocks,
 * custom containers, and the TNotes block set (mermaid / mindmap / footprints
 * / swiper). All content lives inside the note file.
 */

import path from 'node:path'
import { componentPlugin } from '@mdit-vue/plugin-component'
import { frontmatterPlugin } from '@mdit-vue/plugin-frontmatter'
import { sfcPlugin } from '@mdit-vue/plugin-sfc'
import { highlightCodeSync, prepareCodeHighlighter } from '@tnotesjs/ui/code'
import { parseImageAttrs, type ImageAlign } from '@tnotesjs/ui/image-markdown'
import { parseFootprintsDatetime, parseFootprintsSource } from '@tnotesjs/ui/footprints-parse'
import { normalizeMindmapMarkdown, parseMindmapFence } from '@tnotesjs/ui/mindmap-parse'
import { emptySwiperMarkup } from '@tnotesjs/ui/swiper'
import { useLineBreaks, VISUAL_BLOCK_ATTR } from '@tnotesjs/ui/line-breaks'
import { alertIcon, ALERT_LABELS, isAlertType } from '@tnotesjs/ui/alerts'
import GithubSlugger from 'github-slugger'
import matter from 'gray-matter'
import MarkdownIt from 'markdown-it'
import anchor from 'markdown-it-anchor'
import markdownItContainer from 'markdown-it-container'
import { full as emoji } from 'markdown-it-emoji'
import markdownItMathjax from 'markdown-it-mathjax3'
import markdownItTaskLists from 'markdown-it-task-lists'

import { jsonScript } from './jsonScript'
import { resolveNoteSlug, type NoteRef } from './noteRoute'
import type { PageData, ResolvedSsgConfig } from './types'

interface MarkdownEnvironment {
  frontmatter?: Record<string, unknown>
  sfcBlocks?: {
    scripts: Array<{ content: string }>
    styles: Array<{ content: string }>
    customBlocks: Array<{ content: string }>
  }
  source?: string
}

export interface CompiledMarkdown {
  vueSource: string
  html: string
  data: PageData
  links: string[]
  /** User `<script>` / `<style>` blocks — needs a Vite page module to SSR. */
  hasUserSfc: boolean
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => {
    const values: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }
    return values[character]
  })

/**
 * Markdown body is a document, not a Vue template. `{{` / `}}` in prose,
 * inline code, and raw HTML must render as literals (same as Desk / GitHub).
 * Live interpolations belong in sibling `.vue` files or component props.
 *
 * Encode as numeric entities so Vue's compiler does not treat them as
 * mustaches; the browser still displays `{{ }}`.
 */
export function escapeVueMustaches(html: string): string {
  return html.replaceAll('{{', '&#123;&#123;').replaceAll('}}', '&#125;&#125;')
}

const bindJson = (value: unknown) =>
  `JSON.parse(decodeURIComponent('${encodeURIComponent(JSON.stringify(value)).replace(/'/g, '%27')}'))`

const toAbsoluteSpecifier = (specifier: string, fromFile: string) =>
  path.resolve(path.dirname(fromFile), specifier).replaceAll('\\', '/')

/** Anchor relative import/export specifiers to the note file's directory. */
const resolveRelativeSpecifiers = (source: string, fromFile: string) =>
  source.replace(
    /(\bfrom\s*|^\s*import\s*|\bimport\s*\(\s*)(['"])(\.{1,2}\/[^'"]+)\2/gm,
    (whole, prefix: string, quote: string, specifier: string) =>
      `${prefix}${quote}${toAbsoluteSpecifier(specifier, fromFile)}${quote}`
  )

const slugger = new GithubSlugger()
/** GitHub-style heading anchors. */
function slugify(value: string) {
  slugger.reset()
  return slugger.slug(value)
}

function plainInline(value: string) {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .trim()
}

export function collectCodeLanguages(sources: string[]) {
  const values = new Set<string>()
  for (const source of sources) {
    for (const match of source.matchAll(/^\s*```([^\s{[]+)/gm)) {
      values.add(match[1].toLowerCase())
    }
  }
  return [...values]
}

/** Prose markdown links only — fenced and inline code must not fail the build. */
export function extractMarkdownLinks(raw: string): string[] {
  const withoutCode = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]+`/g, ' ')
  return [...withoutCode.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)/g)].map(
    (match) => match[1]
  )
}

/* ------------------------------ containers ------------------------------ */

/** Custom render rules own their root element, not markdown-it's renderer. */
const visualBlockAttr = (token: { attrGet(name: string): string | null }) =>
  token.attrGet(VISUAL_BLOCK_ATTR) === null ? '' : ` ${VISUAL_BLOCK_ATTR}=""`

function configureContainers(md: MarkdownIt) {
  for (const name of ['quote', 'tip', 'warning', 'danger', 'details']) {
    md.use(markdownItContainer, name, {
      render(tokens: any[], index: number) {
        const token = tokens[index]
        if (token.nesting === -1) {
          return name === 'details' ? '</details>\n' : '</div>\n'
        }
        const rawTitle = String(token.info || '')
          .replace(name, '')
          .trim()
        const title = escapeHtml(
          rawTitle || (isAlertType(name) ? ALERT_LABELS[name] : name.toUpperCase())
        )
        const icon = `<span class="tn-alert-icon">${alertIcon(name)}</span>`
        const layout = visualBlockAttr(token)
        return name === 'details'
          ? `<details class="tn-custom-block details"${layout}><summary><span class="tn-details-fold" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="m4 2 4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" /></svg></span>${icon}<span class="tn-alert-label">${title}</span></summary>\n`
          : `<div class="tn-custom-block ${name}"${layout}><p class="tn-custom-block-title">${icon}<span class="tn-alert-label">${title}</span></p>\n`
      }
    })
  }

  md.use(markdownItContainer, 'code-group', {
    render(tokens: any[], index: number) {
      if (tokens[index].nesting === -1) return '</CodeGroup>\n'
      const items: Array<{ info: string }> = []
      let itemIndex = 0
      for (let i = index + 1; i < tokens.length; i++) {
        if (tokens[i].type === 'container_code-group_close') break
        if (tokens[i].type !== 'fence') continue
        tokens[i].meta ??= {}
        tokens[i].meta.tnCodeGroupIndex = itemIndex++
        items.push({ info: tokens[i].info })
      }
      return `<CodeGroup :items="${bindJson(items)}"${visualBlockAttr(tokens[index])}>\n`
    }
  })
}

/**
 * 容器里再写 `:::` 不再解析成内层容器（与 Desk 一致），整段按源码露出。
 * `code-group` 仍走自己的容器规则。
 */
function installPlainNestedContainers(md: MarkdownIt): void {
  md.renderer.rules.tn_container_source = (tokens, index) => {
    const token = tokens[index]
    return renderContainerSource(token.content, visualBlockAttr(token))
  }
  md.block.ruler.before(
    'container_quote',
    'tn_plain_nested_container',
    (state, startLine, endLine, silent) => {
      // markdown-it 的 ParentType 没有 container，容器插件在运行时仍会写成这个值。
      if ((state.parentType as string) !== 'container') return false
      if (state.sCount[startLine] - state.blkIndent >= 4) return false
      const start = state.bMarks[startLine] + state.tShift[startLine]
      const max = state.eMarks[startLine]
      if (state.src.charCodeAt(start) !== 58) return false
      let pos = start
      while (pos < max && state.src.charCodeAt(pos) === 58) pos += 1
      const markerCount = pos - start
      if (markerCount < 3) return false
      const params = state.src.slice(pos, max).trim()
      const name = params.split(/\s+/)[0]?.toLowerCase() ?? ''
      if (!name || name === 'code-group') return false
      if (silent) return true

      let nextLine = startLine
      let closed = false
      for (;;) {
        nextLine += 1
        if (nextLine >= endLine) break
        if (state.sCount[nextLine] - state.blkIndent >= 4) continue
        const lineStart = state.bMarks[nextLine] + state.tShift[nextLine]
        const lineMax = state.eMarks[nextLine]
        if (state.src.charCodeAt(lineStart) !== 58) continue
        let endPos = lineStart
        while (endPos < lineMax && state.src.charCodeAt(endPos) === 58) endPos += 1
        if (endPos - lineStart < markerCount) continue
        if (state.skipSpaces(endPos) < lineMax) continue
        closed = true
        break
      }
      const to = closed ? nextLine + 1 : endLine
      const token = state.push('tn_container_source', 'pre', 0)
      token.content = state.getLines(startLine, to, 0, false).replace(/\n$/, '')
      token.map = [startLine, to]
      state.line = to
      return true
    }
  )
}

function markTokensInsideContainers(md: MarkdownIt): void {
  md.core.ruler.push('tn_mark_inside_container', (state) => {
    let depth = 0
    for (const token of state.tokens) {
      if (token.type.startsWith('container_') && token.type.endsWith('_open')) {
        depth += 1
        continue
      }
      if (token.type.startsWith('container_') && token.type.endsWith('_close')) {
        depth = Math.max(0, depth - 1)
        continue
      }
      if (depth > 0) {
        token.meta ??= {}
        token.meta.tnInsideContainer = true
      }
    }
    return true
  })
}

const SPECIAL_FENCE = /^(mermaid|mindmap|mmd)$/i

function fenceSourceText(token: { markup: string; info: string; content: string }): string {
  const mark = token.markup || '```'
  const info = token.info.trim()
  const body = token.content.endsWith('\n') ? token.content : `${token.content}\n`
  return `${mark}${info ? ` ${info}` : ''}\n${body}${mark}`
}

function renderContainerSource(source: string, layout: string): string {
  return `<pre class="tn-container-source"${layout}>${escapeHtml(source)}</pre>\n`
}

/** 容器内的 mermaid / mindmap 不挂特殊块，把围栏原文露出来。 */
function configureContainerFenceSource(md: MarkdownIt): void {
  const fence = md.renderer.rules.fence!.bind(md.renderer.rules)
  md.renderer.rules.fence = (tokens, index, options, env, self) => {
    const token = tokens[index]
    const lang = token.info.trim().split(/\s+/)[0] ?? ''
    if (token.meta?.tnInsideContainer && SPECIAL_FENCE.test(lang)) {
      return renderContainerSource(fenceSourceText(token), visualBlockAttr(token))
    }
    return fence(tokens, index, options, env, self)
  }
}

const SWIPER_OPEN = '<!--tn-swiper-open-->'
const SWIPER_EMPTY = '<!--tn-swiper-empty-->'

/** 没有图片幻灯片的轮播换成空状态，去掉围栏里的非图片文字。 */
export function fillEmptySwipers(html: string): string {
  const pattern = new RegExp(`${SWIPER_OPEN}(?:(?!${SWIPER_OPEN})[\\s\\S])*?${SWIPER_EMPTY}`, 'g')
  let next = html
  let prev = ''
  while (next !== prev) {
    prev = next
    next = next.replace(pattern, (match) => {
      const empty = emptySwiperMarkup()
      return match.includes(` ${VISUAL_BLOCK_ATTR}=""`)
        ? empty.replace('<div ', `<div ${VISUAL_BLOCK_ATTR}="" `)
        : empty
    })
  }
  return next.replaceAll(SWIPER_OPEN, '')
}

/** 幻灯片上的宽度和对齐。没写 `align=` 时不返回对齐，展示层默认居中。 */
function swiperImageAttrs(
  image: { attrGet?: (name: string) => string | null },
  next?: { type?: string; content?: string }
): { width: string; align?: ImageAlign } {
  const markedWidth = image.attrGet?.('data-tn-w') || ''
  const markedAlign = image.attrGet?.('data-tn-align') || ''
  if (markedWidth || markedAlign) {
    return {
      width: markedWidth,
      align:
        markedAlign === 'left' || markedAlign === 'center' || markedAlign === 'right'
          ? markedAlign
          : undefined
    }
  }
  const raw = next?.type === 'text' ? next.content || '' : ''
  const parsed = parseImageAttrs(raw)
  if (!raw.includes('{') || parsed.rest !== '') return { width: '' }
  const explicit = /(?:^|[\s,{])(?:align|a)\s*=/i.test(raw)
  return { width: parsed.width, align: explicit ? parsed.align : undefined }
}

/** Swiper container: image-only paragraphs become slides. */
function configureSwiperContainer(md: MarkdownIt, base: string) {
  let uid = 0
  interface RuleStackItem {
    image: any
    text: any
    paragraphOpen: any
    paragraphClose: any
    slides: number
  }
  let stack: RuleStackItem[] = []

  md.core.ruler.before('block', 'tn_swiper_reset', () => {
    uid = 0
    stack = []
    return true
  })

  md.use(markdownItContainer, 'swiper', {
    render(tokens: any[], index: number) {
      if (tokens[index].nesting === 1) {
        stack.push({
          image: md.renderer.rules.image,
          text: md.renderer.rules.text,
          paragraphOpen: md.renderer.rules.paragraph_open,
          paragraphClose: md.renderer.rules.paragraph_close,
          slides: 0
        })
        md.renderer.rules.paragraph_open = () => ''
        md.renderer.rules.paragraph_close = () => ''
        md.renderer.rules.text = () => ''
        md.renderer.rules.image = (tokens: any[], i: number) => {
          const current = stack[stack.length - 1]
          if (current) current.slides += 1
          const token = tokens[i]
          const src = rewriteAssetSrc(token.attrGet('src') || '', base)
          const alt = token.content || ''
          const title = alt && alt.trim() ? alt : 'img'
          const attrs = swiperImageAttrs(token, tokens[i + 1])
          const alignClass =
            attrs.align === 'left' || attrs.align === 'right' ? ` is-align-${attrs.align}` : ''
          const style = attrs.width ? ` style="width:${escapeHtml(attrs.width)}"` : ''
          return `<div class="swiper-slide${alignClass}" data-title="${escapeHtml(title)}"><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${style}></div>`
        }
        const id = `tn-swiper-${++uid}`
        return `${SWIPER_OPEN}\n<div class="tn-swiper" data-swiper-id="${id}"${visualBlockAttr(tokens[index])}>\n  <div class="tn-swiper-tabs"></div>\n  <div class="swiper-container">\n    <div class="swiper-wrapper">\n`
      }
      const previous = stack.pop()
      md.renderer.rules.image = previous?.image
      md.renderer.rules.text = previous?.text
      md.renderer.rules.paragraph_open = previous?.paragraphOpen
      md.renderer.rules.paragraph_close = previous?.paragraphClose
      const close = `\n    </div>\n  </div>\n</div>\n`
      return previous && previous.slides === 0 ? `${close}${SWIPER_EMPTY}` : close
    }
  })
}

/** `::: footprints 2025-01-22 23:47` → Footprints Vue block. */
function extractFootprintsPayload(tokens: any[], index: number) {
  const meta = String(tokens[index].info || '')
    .trim()
    .replace(/^footprints\s*/i, '')
  const times = parseFootprintsDatetime(meta)
  const paragraphs: string[] = []
  const images: string[] = []
  let otherInfo = ''
  let inOther = false

  for (let i = index + 1; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.type === 'container_footprints_close') break
    if (token.type !== 'inline') continue

    const childImages: string[] = []
    if (Array.isArray(token.children)) {
      for (const child of token.children) {
        if (child.type === 'image') {
          const src =
            child.attrGet?.('src') ?? child.attrs?.find((a: string[]) => a[0] === 'src')?.[1]
          if (src) childImages.push(src)
        }
      }
    }

    const content = String(token.content || '').trim()
    if (content === '---') {
      inOther = true
      continue
    }
    if (childImages.length) {
      const withoutImages = content.replace(/!\[[^\]]*\]\([^)]+\)/g, '').trim()
      if (!withoutImages) {
        images.push(...childImages)
        continue
      }
    }
    const imageOnly = content.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/)
    if (imageOnly) {
      images.push(imageOnly[2])
      continue
    }
    if (!content) continue
    if (inOther) otherInfo = otherInfo ? `${otherInfo}\n${content}` : content
    else paragraphs.push(content)
  }

  return { times, paragraphs, images, otherInfo }
}

function configureFootprintsContainer(md: MarkdownIt, base: string) {
  md.use(markdownItContainer, 'footprints', {
    validate: (params: string) => /^footprints(\s|$)/i.test(params.trim()),
    render(tokens: any[], index: number, _options: unknown, env: any) {
      if (tokens[index].nesting !== 1) return ''

      let payload = extractFootprintsPayload(tokens, index)

      // Enrich from the raw source slice when token extraction missed content.
      const startLine = tokens[index].map?.[0] ?? 0
      let endLine = startLine
      for (let i = index + 1; i < tokens.length; i++) {
        if (tokens[i].type === 'container_footprints_close') {
          endLine = tokens[i].map?.[0] ?? endLine
          break
        }
      }
      const raw = String(env?.src ?? env?.source ?? '')
      if (raw && endLine > startLine) {
        const slice = raw
          .split(/\r?\n/)
          .slice(startLine, endLine + 1)
          .join('\n')
        const fromSource = parseFootprintsSource(
          slice.includes(':::') ? slice : `::: ${tokens[index].info}\n${slice}\n:::`
        )
        if (!payload.paragraphs.length && fromSource.paragraphs.length) {
          payload = { ...payload, paragraphs: fromSource.paragraphs }
        }
        if (!payload.images.length && fromSource.images.length) {
          payload = { ...payload, images: fromSource.images }
        }
        if (!payload.otherInfo && fromSource.otherInfo) {
          payload = { ...payload, otherInfo: fromSource.otherInfo }
        }
        if (!payload.times.length && fromSource.times.length) {
          payload = { ...payload, times: fromSource.times }
        }
      }

      for (let i = index + 1; i < tokens.length; i++) {
        if (tokens[i].type === 'container_footprints_close') break
        tokens[i].hidden = true
        tokens[i].content = ''
        if (Array.isArray(tokens[i].children)) {
          for (const child of tokens[i].children) {
            child.hidden = true
            child.content = ''
          }
          tokens[i].children = []
        }
      }

      const images = payload.images.map((src) => rewriteAssetSrc(src, base))
      // Same island host pattern as mermaid: SSR paints Footprints, the client
      // remounts it so collapse / grid / preview come back after v-html.
      const island = [
        `data-tn-island="footprints"`,
        `data-times="${escapeHtml(encodeURIComponent(JSON.stringify(payload.times)))}"`,
        `data-paragraphs="${escapeHtml(encodeURIComponent(JSON.stringify(payload.paragraphs)))}"`,
        `data-images="${escapeHtml(encodeURIComponent(JSON.stringify(images)))}"`,
        `data-other-info="${escapeHtml(encodeURIComponent(JSON.stringify(payload.otherInfo)))}"`
      ].join(' ')
      const openTag = `<div ${island}${visualBlockAttr(tokens[index])}><Footprints :times="${bindJson(payload.times)}" :paragraphs="${bindJson(payload.paragraphs)}" :images="${bindJson(images)}" :other-info="${bindJson(payload.otherInfo)}">`
      if (!images.length) return `${openTag}</Footprints></div>\n`
      const imageSlot = images
        .map((src, i) => `<img src="${escapeHtml(src)}" @click="openModal(${i})" />`)
        .join('\n')
      return `${openTag}\n<template #image-list="{ openModal }">\n${imageSlot}\n</template>\n</Footprints></div>\n`
    }
  })
}

/* -------------------------------- fences --------------------------------- */

function configureCodeBlocks(md: MarkdownIt, lineNumbers: boolean) {
  md.renderer.rules.fence = (tokens, index) => {
    const token = tokens[index]
    const highlighted = highlightCodeSync(token.content, token.info)
    const block = `<div data-tn-code="${escapeHtml(encodeURIComponent(token.content))}"${visualBlockAttr(token)}><CodeBlock :code="${bindJson(token.content)}" :info="${bindJson(token.info)}" :line-numbers="${lineNumbers}" :highlighted-html="${bindJson(highlighted)}" /></div>`
    const groupIndex = token.meta?.tnCodeGroupIndex
    if (groupIndex === undefined) return `${block}\n`
    // SSR must emit the initial tab state: without it every panel paints
    // stacked until hydrateIslands runs — a visible flash on each navigation,
    // worst in dev where the client bundle loads slowly.
    return groupIndex === 0
      ? `<div class="tn-code-group__panel active" role="tabpanel">${block}</div>\n`
      : `<div class="tn-code-group__panel" role="tabpanel" hidden style="display:none">${block}</div>\n`
  }
}

/** `mermaid` fence (with optional `center`); `mmd` shows the source. */
function configureMermaidFence(md: MarkdownIt) {
  const fence = md.renderer.rules.fence!.bind(md.renderer.rules)
  let uid = 0
  md.core.ruler.before('block', 'tn_mermaid_reset', () => {
    uid = 0
    return true
  })
  md.renderer.rules.fence = (tokens, index, options, env, self) => {
    const token = tokens[index]
    const parts = token.info.trim().split(/\s+/).filter(Boolean)
    if (parts[0] === 'mermaid') {
      const centered = parts.slice(1).some((p) => p.toLowerCase() === 'center')
      const id = `mermaid-${++uid}`
      const graph = encodeURIComponent(token.content)
      const centerAttr = centered ? ' :center="true"' : ''
      const island = [
        `data-tn-island="mermaid"`,
        `data-graph="${escapeHtml(graph)}"`,
        `data-id="${escapeHtml(id)}"`,
        centered ? `data-center="true"` : ''
      ]
        .filter(Boolean)
        .join(' ')
      return `<div ${island}${visualBlockAttr(token)}><Mermaid id="${id}" graph="${graph}"${centerAttr} /></div>`
    }
    if (token.info.trim() === 'mmd') {
      tokens[index].info = 'mermaid'
    }
    return fence(tokens, index, options, env, self)
  }
}

function configureMindmapFence(md: MarkdownIt) {
  const fence = md.renderer.rules.fence!.bind(md.renderer.rules)
  md.renderer.rules.fence = (tokens, index, options, env, self) => {
    const token = tokens[index]
    const fenceOptions = parseMindmapFence(token.info.trim())
    if (!fenceOptions) return fence(tokens, index, options, env, self)
    const content = normalizeMindmapMarkdown(token.content, {
      title: fenceOptions.title
    })
    const encoded = encodeURIComponent(content.trim())
    const props = [
      `content="${encoded}"`,
      fenceOptions.initialExpandLevel === undefined
        ? ''
        : `:initialExpandLevel="${fenceOptions.initialExpandLevel}"`,
      fenceOptions.height === undefined ? '' : `:height="${fenceOptions.height}"`,
      // Rendered at build time as well, so the 「层」 control is in the first
      // paint instead of appearing once the island hydrates (and so the
      // hydration markup matches what the client mounts).
      `:expandLevelControl="true"`
    ]
      .filter(Boolean)
      .join(' ')
    const island = [
      `data-tn-island="mindmap"`,
      `data-content="${escapeHtml(encoded)}"`,
      fenceOptions.initialExpandLevel === undefined
        ? ''
        : `data-expand="${fenceOptions.initialExpandLevel}"`,
      fenceOptions.height === undefined ? '' : `data-height="${fenceOptions.height}"`
    ]
      .filter(Boolean)
      .join(' ')
    return `<div ${island}${visualBlockAttr(token)}><Mindmap ${props}></Mindmap></div>\n`
  }
}

/* -------------------------------- sections ------------------------------- */

/** Heading level of a top-level heading token, or 0 for anything else. */
function sectionLevel(token: { type: string; level: number; tag: string }): number {
  return token.type === 'heading_open' && token.level === 0 ? Number(token.tag.slice(1)) : 0
}

/**
 * Wraps every heading's section in a `<div class="tn-heading-body">`, nested by
 * heading level.
 *
 * The site's article is static markup, so 折叠所有标题 has to work on HTML that
 * was rendered here at build time: wrapping at render gives the client stable section boundaries for individual
 * and bulk folding,
 * and the first paint cannot disagree with the markup — nothing is folded until
 * the reader asks for it.
 *
 * Nesting is the outline's: an `h3` body sits inside the `h2` body around it, so
 * hiding a section hides its subsections with it, and a heading with nothing
 * under it gets no wrapper at all. Headings inside a container (blockquote,
 * `::: details`) are left alone: the section enclosing them carries them along.
 */
function configureHeadingSections(md: MarkdownIt) {
  md.core.ruler.push('tn-heading-sections', (state) => {
    const tokens = state.tokens
    const wrapped: typeof tokens = []
    /** Levels with an open body, outermost first. */
    const open: number[] = []
    const bodyToken = (content: string) => {
      const token = new state.Token('html_block', '', 0)
      token.content = content
      token.block = true
      return token
    }

    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index]!
      const level = sectionLevel(token)
      if (level < 1) {
        wrapped.push(token)
        continue
      }
      // A heading closes every section it is not nested under.
      while (open.length > 0 && open[open.length - 1]! >= level) {
        wrapped.push(bodyToken('</div>'))
        open.pop()
      }
      const inline = tokens[index + 1]
      const headingClose = tokens[index + 2]
      wrapped.push(token)
      if (inline && headingClose) {
        wrapped.push(inline, headingClose)
        index += 2
      }
      const next = tokens[index + 1]
      if (next && sectionLevel(next) === 0) {
        wrapped.push(bodyToken('<div class="tn-heading-body">'))
        open.push(level)
      }
    }
    while (open.length > 0) {
      wrapped.push(bodyToken('</div>'))
      open.pop()
    }
    state.tokens = wrapped
    return true
  })
}

/* ------------------------------ links/images ----------------------------- */

/** `../assets/x.png` / `./assets/x.png` → `<base>assets/x.png` (copied verbatim). */
function rewriteAssetSrc(src: string, base: string): string {
  const match = src.match(/^(?:\.\.\/|\.\/)assets\/(.+)$/)
  return match ? `${base}assets/${match[1]}` : src
}

function rewriteNoteHref(href: string, notes: readonly NoteRef[], base: string) {
  const queryAt = href.search(/[?#]/)
  const pathPart = queryAt < 0 ? href : href.slice(0, queryAt)
  const suffix = queryAt < 0 ? '' : href.slice(queryAt)
  const slug = pathPart.replace(/\.md$/i, '').split('/').filter(Boolean).pop()
  if (!slug) return null
  const route = resolveNoteSlug(slug, notes)
  return route ? `${base}${route.slice(1)}${suffix}` : null
}

function configureLinks(md: MarkdownIt, base: string, notes: readonly NoteRef[]) {
  const fallback = md.renderer.rules.link_open
  md.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const token = tokens[index]
    const hrefIndex = token.attrIndex('href')
    if (hrefIndex >= 0) {
      const href = token.attrs![hrefIndex][1]
      const canonical = rewriteNoteHref(href, notes, base)
      if (canonical) {
        token.attrs![hrefIndex][1] = canonical
      } else if (href.startsWith('/') && !href.startsWith('//')) {
        token.attrs![hrefIndex][1] = `${base}${href.slice(1)}`.replace(/\.md(?=([?#]|$))/i, '')
      } else if (/^https?:\/\//.test(href)) {
        token.attrSet('target', '_blank')
        token.attrSet('rel', 'noreferrer')
      } else {
        token.attrs![hrefIndex][1] = href.replace(/\.md(?=([?#]|$))/i, '')
      }
    }
    return fallback
      ? fallback(tokens, index, options, env, self)
      : self.renderToken(tokens, index, options)
  }
}

function configureImages(md: MarkdownIt, base: string, lazy: boolean) {
  const fallback = md.renderer.rules.image
  md.core.ruler.after('inline', 'tn-image-figure', (state) => {
    const tokens = state.tokens
    // 先消化所有 inline 里紧跟图片的 `{w=…}`（表格单元格等没有 paragraph 包裹）
    for (const token of tokens) {
      if (token.type === 'inline') consumeInlineImageAttrs(token)
    }
    for (let index = 0; index < tokens.length; index += 1) {
      if (tokens[index].type !== 'paragraph_open') continue
      const inline = tokens[index + 1]
      const close = tokens[index + 2]
      if (inline?.type !== 'inline' || close?.type !== 'paragraph_close') continue
      const marked = markStandaloneImage(inline)
      if (!marked) continue
      tokens[index].tag = 'figure'
      tokens[index].hidden = false
      tokens[index].attrJoin('class', 'tn-image')
      if (marked.align !== 'left') {
        tokens[index].attrJoin('class', `tn-image--${marked.align}`)
      }
      if (marked.width) {
        tokens[index].attrSet('style', `width:${marked.width};max-width:100%`)
      }
      close.tag = 'figure'
      close.hidden = false
    }
    return true
  })
  md.renderer.rules.image = (tokens, index, options, env, self) => {
    const token = tokens[index]
    const srcIndex = token.attrIndex('src')
    if (srcIndex >= 0) {
      token.attrs![srcIndex][1] = rewriteAssetSrc(token.attrs![srcIndex][1], base)
    }
    if (lazy) token.attrSet('loading', 'lazy')
    const width = token.attrGet('data-tn-w')
    const align = token.attrGet('data-tn-align')
    if (token.attrGet('data-tn-figure') === '1') {
      if (width) token.attrSet('style', 'width:100%;max-width:100%;height:auto')
    } else {
      const styles: string[] = []
      if (width) styles.push(`width:${width}`, 'max-width:100%', 'height:auto')
      if (align === 'center') styles.push('display:block', 'margin-left:auto', 'margin-right:auto')
      else if (align === 'right') styles.push('display:block', 'margin-left:auto')
      if (styles.length) token.attrSet('style', styles.join(';'))
    }
    const html = fallback
      ? fallback(tokens, index, options, env, self)
      : self.renderToken(tokens, index, options)
    const caption = token.content.trim()
    if (token.attrGet('data-tn-figure') === '1' && caption) {
      return `${html}<figcaption>${escapeHtml(caption)}</figcaption>`
    }
    return html
  }
}

type InlineChild = {
  type: string
  content: string
  hidden?: boolean
  attrGet?: (name: string) => string | null
  attrSet?: (name: string, value: string) => void
}

/** 消化紧跟图片的 `{w=… align=…}` 文本节点（表格单元格、列表、段落共用）。 */
function consumeInlineImageAttrs(inline: { children?: InlineChild[] | null }): void {
  const children = inline.children ?? []
  for (let index = 0; index < children.length; index += 1) {
    const image = children[index]
    if (image.type !== 'image') continue
    const next = children[index + 1]
    if (!next || next.type !== 'text') continue
    const raw = next.content
    if (!raw.includes('{')) continue
    const parsed = parseImageAttrs(raw)
    if (parsed.rest !== '') continue
    if (parsed.width) image.attrSet?.('data-tn-w', parsed.width)
    if (/(?:^|[\s,{])(?:align|a)\s*=/i.test(raw)) image.attrSet?.('data-tn-align', parsed.align)
    next.hidden = true
    next.content = ''
  }
}

function markStandaloneImage(inline: {
  children?: InlineChild[] | null
}): { align: ImageAlign; width: string } | false {
  const children = inline.children ?? []
  const meaningful = children.filter(
    (token) => token.type === 'image' || (token.type === 'text' && token.content.trim())
  )
  if (meaningful[0]?.type !== 'image') return false
  const image = meaningful[0]
  // `{w=…}` 已由 consumeInlineImageAttrs 吃掉；若仍残留非属性文本则不是独立图
  if (meaningful.length !== 1) return false
  const width = image.attrGet?.('data-tn-w') || ''
  const markedAlign = image.attrGet?.('data-tn-align') || ''
  const align: ImageAlign =
    markedAlign === 'center' || markedAlign === 'right' ? markedAlign : 'left'
  image.attrSet?.('data-tn-figure', '1')
  if (width) image.attrSet?.('data-tn-w', width)
  return { align, width }
}

/**
 * Source lines that count as the note outline. Fenced code and `:::` containers
 * are opaque: a `##` inside either is layout or an example, not a page heading.
 * A fence closes only on the same character with at least the opening length
 * and no info string, so ```` can wrap ``` examples. A container closes on a
 * colon-only line at least as long as the line that opened it. Fences inside
 * a container do not close it.
 */
function linesOutsideFences(raw: string): string[] {
  const kept: string[] = []
  let fence: { char: string; length: number } | null = null
  const containers: number[] = []
  let containerFence: string | null = null
  for (const line of raw.split(/\r?\n/)) {
    const fenceMatch = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (
        fenceMatch &&
        fenceMatch[1][0] === fence.char &&
        fenceMatch[1].length >= fence.length &&
        !fenceMatch[2].trim()
      ) {
        fence = null
      }
      continue
    }
    if (containers.length > 0) {
      if (containerFence) {
        if (line.trimEnd().startsWith(containerFence) && line.trim().replace(/[`~]/g, '') === '') {
          containerFence = null
        }
        continue
      }
      if (fenceMatch && !(fenceMatch[1][0] === '`' && fenceMatch[2].includes('`'))) {
        containerFence = fenceMatch[1]
        continue
      }
      const mark = /^( {0,3})(:{3,})[ \t]*(.*)$/.exec(line)
      if (mark && !mark[3].trim() && mark[2].length >= containers[containers.length - 1]) {
        containers.pop()
      } else if (mark?.[3].trim()) {
        containers.push(mark[2].length)
      }
      continue
    }
    if (fenceMatch && !(fenceMatch[1][0] === '`' && fenceMatch[2].includes('`'))) {
      fence = { char: fenceMatch[1][0], length: fenceMatch[1].length }
      continue
    }
    const containerOpen = /^( {0,3})(:{3,})[ \t]*(.*)$/.exec(line)
    if (containerOpen?.[3].trim()) {
      containers.push(containerOpen[2].length)
      continue
    }
    kept.push(line)
  }
  return kept
}

/**
 * Title/description/headings/text for search and <head>. Pure frontmatter +
 * regex extraction — deliberately independent of md.render so the dev server
 * can build a search index without paying for rendering (or Shiki).
 */
export function extractPageData(
  config: ResolvedSsgConfig,
  raw: string,
  file: string,
  route: string,
  titleHint?: string
): PageData {
  const parsed = matter(raw)
  const prose = linesOutsideFences(raw)
  const titleMatch = prose.map((line) => /^#\s+(.+)$/.exec(line)).find(Boolean)
  const title = plainInline(String(titleHint || parsed.data.title || titleMatch?.[1] || route))
  const description = String(parsed.data.description ?? '')
  const headings = prose.flatMap((line) => {
    const match = /^(#{2,6})\s+(.+)$/.exec(line)
    if (!match) return []
    const level = match[1].length
    const text = plainInline(match[2] ?? '')
    return [{ text, level, id: slugify(text) }]
  })
  const text = parsed.content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`[\]()!-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const relativePath = path.relative(config.root, file).replaceAll('\\', '/')
  const noteId = typeof parsed.data.id === 'string' ? parsed.data.id.trim() || undefined : undefined
  // The note exactly as it is written, for the copy button. The article HTML is
  // a rendering of this, and nothing downstream can put the source back together.
  const source = raw.trim() ? raw : undefined
  return {
    route,
    relativePath,
    title,
    description,
    noteId,
    source,
    headings,
    text,
    frontmatter: parsed.data
  }
}

/* ------------------------------- compiler -------------------------------- */

export async function createMarkdownCompiler(
  config: ResolvedSsgConfig,
  notes: readonly NoteRef[] = []
) {
  const md = new MarkdownIt({ html: true, linkify: true, typographer: false })
  md.disable('blockquote')
  // Save the raw source for container fallbacks (footprints).
  md.core.ruler.before('normalize', 'save-source', (state) => {
    ;(state.env as MarkdownEnvironment).source = state.src
    return true
  })
  md.use(componentPlugin)
  md.use(frontmatterPlugin)
  md.use(sfcPlugin)
  md.use(anchor, { slugify })
  md.use(emoji)
  md.use(markdownItTaskLists, { enabled: true, label: true })
  if (config.markdown.math) md.use(markdownItMathjax)
  configureContainers(md)
  configureSwiperContainer(md, config.base)
  configureFootprintsContainer(md, config.base)
  installPlainNestedContainers(md)
  markTokensInsideContainers(md)
  configureLinks(md, config.base, notes)
  configureImages(md, config.base, config.markdown.imageLazyLoading)
  configureCodeBlocks(md, config.markdown.lineNumbers)
  configureMermaidFence(md)
  configureMindmapFence(md)
  configureContainerFenceSource(md)
  const visual = config.markdown.lineBreaks === 'visual'
  if (visual) useLineBreaks(md, 'visual', { headingSections: true })
  else configureHeadingSections(md)
  const proseClass = visual ? 'tn-prose tn-prose-visual' : 'tn-prose'

  return {
    async prepare(sources: string[]) {
      await prepareCodeHighlighter(collectCodeLanguages(sources))
    },
    compile(raw: string, file: string, route: string, titleHint?: string): CompiledMarkdown {
      const env: MarkdownEnvironment = { source: raw }
      const html = escapeVueMustaches(fillEmptySwipers(md.render(raw, env)))
      const data = extractPageData(config, raw, file, route, titleHint)
      // Page modules are virtual (see vitePlugin), so relative specifiers in
      // hoisted SFC blocks must be anchored to the note file's directory.
      const scripts =
        env.sfcBlocks?.scripts.map((item) => resolveRelativeSpecifiers(item.content, file)) ?? []
      const styles =
        env.sfcBlocks?.styles.map((item) =>
          item.content.replace(
            /@import\s+(['"])(\.{1,2}\/[^'"]+)\1/g,
            (whole, quote: string, specifier: string) =>
              `@import ${quote}${toAbsoluteSpecifier(specifier, file)}${quote}`
          )
        ) ?? []
      const customBlocks = env.sfcBlocks?.customBlocks.map((item) => item.content) ?? []
      const hasUserSfc = scripts.length > 0 || styles.length > 0 || customBlocks.length > 0
      const vueSource = hasUserSfc
        ? [
            // jsonScript, not JSON.stringify: `data` now carries the note's own
            // text, and a note may well contain `</script>`.
            `<script>export const __pageData = ${jsonScript(data)}; export default { name: ${JSON.stringify(data.relativePath)} }</script>`,
            ...scripts,
            `<template><div class="${proseClass}">${html}</div></template>`,
            ...styles,
            ...customBlocks
          ].join('\n')
        : ''
      const links = extractMarkdownLinks(raw)
      return { vueSource, html, data, links, hasUserSfc }
    }
  }
}
