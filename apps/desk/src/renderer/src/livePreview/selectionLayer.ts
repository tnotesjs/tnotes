import { RectangleMarker, ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view'

import { codeLineTextViewport } from './codeLines'

/**
 * 选区背景只盖住选中的字：`drawSelection` 会把跨行选区的行尾一直铺到内容区右缘，
 * 这里按 DOM 里实际选中的文字（和不可编辑的部件）逐个取矩形，同一视觉行内相邻的并成一块。
 * 选中的空行只画一小格，表示这一行也在选区里。
 * 画在文字上面：代码块的行有不透明底色，画在下面会被挡住；高亮色是半透明的，词法颜色仍然透得出来。
 */
export const glyphSelectionLayer = ViewPlugin.fromClass(
  class {
    private readonly dom: HTMLElement
    private drawn: readonly RectangleMarker[] = []
    private readonly measure = {
      read: selectionMarkers,
      write: (markers: RectangleMarker[], view: EditorView): void => {
        if (this.dom.parentNode !== view.scrollDOM) return
        this.dom.style.transform = `scale(${1 / view.scaleX}, ${1 / view.scaleY})`
        for (let index = 0; index < markers.length; index += 1) {
          const next = markers[index]
          const prev = this.drawn[index]
          if (!prev) this.dom.append(next.draw())
          else if (!next.eq(prev)) next.update(this.dom.children[index] as HTMLElement, prev)
        }
        while (this.dom.children.length > markers.length) this.dom.lastElementChild?.remove()
        this.drawn = markers
      }
    }

    constructor(private readonly view: EditorView) {
      this.dom = view.scrollDOM.ownerDocument.createElement('div')
      this.dom.className = 'cm-layer cm-layer-above cm-lp-selection-layer'
      this.dom.setAttribute('aria-hidden', 'true')
      // Above the code lines, below CodeMirror's cursor layer.
      this.dom.style.zIndex = '148'
      view.scrollDOM.append(this.dom)
      view.requestMeasure(this.measure)
    }

    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        update.geometryChanged
      )
        this.view.requestMeasure(this.measure)
    }

    docViewUpdate(): void {
      this.view.requestMeasure(this.measure)
    }

    refreshAfterCodeScroll(): void {
      // 块内滚动不会触发 ViewUpdate；直接排一次测量，不发空的编辑器事务。
      if (this.view.state.selection.ranges.some((range) => !range.empty))
        this.view.requestMeasure(this.measure)
    }

    destroy(): void {
      this.dom.remove()
    }
  }
)

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

const EMPTY_LINE_WIDTH = 6

function selectionMarkers(view: EditorView): RectangleMarker[] {
  const ranges = view.state.selection.ranges.filter((range) => !range.empty)
  if (!ranges.length) return []
  const { scrollDOM, scaleX, scaleY } = view
  const scrollRect = scrollDOM.getBoundingClientRect()
  const baseLeft = scrollRect.left - scrollDOM.scrollLeft * scaleX
  const baseTop = scrollRect.top - scrollDOM.scrollTop * scaleY
  const codeViewports = new Map<HTMLElement, Box>()
  const clipFor = (node: Node): Box | undefined => {
    const element = node instanceof HTMLElement ? node : node.parentElement
    const line = element?.closest<HTMLElement>('.cm-line[data-code-scroll]')
    if (!line || line.parentElement !== view.contentDOM) return undefined
    let clip = codeViewports.get(line)
    if (!clip) {
      clip = codeLineTextViewport(line, scaleX, scaleY)
      codeViewports.set(line, clip)
    }
    return clip
  }
  const markers: RectangleMarker[] = []
  for (const range of ranges) {
    const from = Math.max(range.from, view.viewport.from)
    const to = Math.min(range.to, view.viewport.to)
    if (from >= to) continue
    for (const box of mergeRows(collectBoxes(view, from, to, clipFor))) {
      markers.push(
        new RectangleMarker(
          'cm-lp-selection',
          box.left - baseLeft,
          box.top - baseTop,
          box.right - box.left,
          box.bottom - box.top
        )
      )
    }
  }
  return markers
}

function collectBoxes(
  view: EditorView,
  from: number,
  to: number,
  clipFor: (node: Node) => Box | undefined
): Box[] {
  const boxes: Box[] = []
  let domRange: Range
  try {
    const start = view.domAtPos(from)
    const end = view.domAtPos(to)
    domRange = document.createRange()
    domRange.setStart(start.node, start.offset)
    domRange.setEnd(end.node, end.offset)
  } catch {
    return boxes
  }
  const root = view.contentDOM
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (!domRange.intersectsNode(node)) return NodeFilter.FILTER_REJECT
      // 标题/列表折叠按钮、代码块横向滚动条等操作控件不参与选区底色。
      if (
        node instanceof HTMLElement &&
        node.closest(
          '.cm-lp-heading-toggle, .cm-lp-list-toggle, .cm-lp-code-hscroll, .cm-lp-code-fold-slot'
        )
      ) {
        return NodeFilter.FILTER_REJECT
      }
      if (node instanceof HTMLElement && node.contentEditable === 'false') {
        return NodeFilter.FILTER_ACCEPT
      }
      return node.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
    }
  })
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof HTMLElement) {
      if (!fullyInside(domRange, node)) continue
      pushRects(boxes, node.getClientRects(), clipFor(node))
      continue
    }
    const text = node as Text
    if (!text.data.length || text.parentElement?.closest('[contenteditable="false"]')) continue
    const piece = document.createRange()
    piece.selectNodeContents(text)
    if (text === domRange.startContainer) piece.setStart(text, domRange.startOffset)
    if (text === domRange.endContainer) piece.setEnd(text, domRange.endOffset)
    if (piece.collapsed) continue
    pushRects(boxes, piece.getClientRects(), clipFor(text))
  }
  addEmptyLines(view, from, to, boxes, clipFor)
  return boxes
}

function fullyInside(range: Range, node: Node): boolean {
  const probe = document.createRange()
  probe.selectNode(node)
  return (
    range.compareBoundaryPoints(Range.START_TO_START, probe) <= 0 &&
    range.compareBoundaryPoints(Range.END_TO_END, probe) >= 0
  )
}

function pushBox(boxes: Box[], rect: Box, clip?: Box): void {
  const left = clip ? Math.max(rect.left, clip.left) : rect.left
  const right = clip ? Math.min(rect.right, clip.right) : rect.right
  const top = clip ? Math.max(rect.top, clip.top) : rect.top
  const bottom = clip ? Math.min(rect.bottom, clip.bottom) : rect.bottom
  if (left < right && top < bottom) boxes.push({ left, right, top, bottom })
}

function pushRects(boxes: Box[], rects: DOMRectList, clip?: Box): void {
  for (const rect of rects) pushBox(boxes, rect, clip)
}

/** 选区完整跨过的空行没有字可盖，在行首画一小格。 */
function addEmptyLines(
  view: EditorView,
  from: number,
  to: number,
  boxes: Box[],
  clipFor: (node: Node) => Box | undefined
): void {
  const doc = view.state.doc
  for (let pos = from; pos <= to;) {
    const line = doc.lineAt(pos)
    if (line.length === 0 && line.from >= from && line.from < to) {
      const coords = view.coordsAtPos(line.from, 1)
      if (coords) {
        pushBox(
          boxes,
          { ...coords, right: coords.left + EMPTY_LINE_WIDTH },
          clipFor(view.domAtPos(line.from).node)
        )
      }
    }
    if (line.to >= to) break
    pos = line.to + 1
  }
}

/** 同一视觉行（竖向大体重叠）里水平相接的矩形并成一块，避免逐个文字节点之间露出细缝。 */
function mergeRows(boxes: Box[]): Box[] {
  const center = (box: Box): number => Math.round((box.top + box.bottom) / 2)
  const sorted = [...boxes].sort((a, b) => center(a) - center(b) || a.left - b.left)
  const merged: Box[] = []
  for (const box of sorted) {
    const row = merged.find(
      (other) =>
        Math.min(other.bottom, box.bottom) - Math.max(other.top, box.top) >
          0.5 * Math.min(other.bottom - other.top, box.bottom - box.top) &&
        box.left <= other.right + 2 &&
        box.right >= other.left - 2
    )
    if (row) {
      row.left = Math.min(row.left, box.left)
      row.right = Math.max(row.right, box.right)
      row.top = Math.min(row.top, box.top)
      row.bottom = Math.max(row.bottom, box.bottom)
    } else {
      merged.push({ ...box })
    }
  }
  return merged
}
