// @vitest-environment happy-dom
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { codeBlockScrollSync } from './codeBlockScroll'
import { livePreviewField } from './decorations'
import { tnotesMarkdown } from './language'
import { glyphSelectionLayer } from './selectionLayer'

const code = '0123456789'.repeat(4)
const prose = 'plain text'
const doc = [prose, '', '```', code, '', '```', ''].join('\n')
const start = doc.indexOf(code)
const views: EditorView[] = []

afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function mount(): {
  view: EditorView
  row: HTMLElement
  bar: HTMLElement
  highlights: () => { left: number; top: number; width: number }[]
} {
  // CodeMirror expects a numeric browser frame handle. Keep frame delivery
  // synchronous via its public layout reads in this happy-dom test.
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1)
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: EditorSelection.single(start + 8, start + 2),
      extensions: [
        tnotesMarkdown(),
        livePreviewField,
        codeBlockScrollSync,
        glyphSelectionLayer,
        EditorView.lineWrapping
      ]
    })
  })
  views.push(view)
  const row = view.contentDOM.querySelector<HTMLElement>('.cm-line[data-line="1"]')!
  const bar = view.contentDOM.querySelector<HTMLElement>('.cm-lp-code-hscroll')!
  const plain = view.contentDOM.querySelector<HTMLElement>('.cm-line')!
  for (const element of [view.dom, view.scrollDOM, view.contentDOM]) {
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 250, 200))
    Object.defineProperties(element, {
      clientWidth: { value: 250 },
      clientHeight: { value: 200 },
      offsetWidth: { value: 250 },
      offsetHeight: { value: 200 }
    })
  }
  for (const line of view.contentDOM.querySelectorAll<HTMLElement>('.cm-line[data-code-scroll]')) {
    vi.spyOn(line, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 40, 100, 20))
    Object.defineProperties(line, {
      clientWidth: { value: 100 },
      clientHeight: { value: 20 },
      scrollWidth: { value: 400 }
    })
  }
  Object.defineProperties(bar, { clientWidth: { value: 100 }, scrollWidth: { value: 400 } })
  vi.spyOn(plain, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 10, 50, 20))
  const getStyle = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
    pseudo === '::before' && element.hasAttribute('data-line')
      ? ({ width: '30px' } as CSSStyleDeclaration)
      : getStyle(element, pseudo)
  )

  // happy-dom has no layout; simulate a fixed-width glyph grid that really
  // moves with the measured row's scrollLeft, including off-screen glyphs.
  vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(function (this: Range) {
    const text = this.startContainer
    const line = text.parentElement
    if (
      text !== this.endContainer ||
      text.nodeType !== Node.TEXT_NODE ||
      !line?.matches('.cm-line')
    )
      return [] as unknown as DOMRectList
    const box = line.getBoundingClientRect()
    const gutter = line.hasAttribute('data-line') ? 30 : 0
    const left = box.left + gutter + this.startOffset * 10 - line.scrollLeft
    const width = (this.endOffset - this.startOffset) * 10
    return [new DOMRect(left, box.top + 2, width, 16)] as unknown as DOMRectList
  })

  return {
    view,
    row,
    bar,
    highlights: () => {
      // Flush CodeMirror's scheduled read/write measurements.
      view.coordsAtPos(0)
      return [...view.dom.querySelectorAll<HTMLElement>('.cm-lp-selection')].map(({ style }) => ({
        left: parseFloat(style.left),
        top: parseFloat(style.top),
        width: parseFloat(style.width)
      }))
    }
  }
}

describe('glyph selection layer', () => {
  it('updates from block scroll and wheel without changing the selection, clipping both edges', () => {
    const { view, row, bar, highlights } = mount()
    const selection = view.state.selection
    expect(highlights()).toEqual([{ left: 150, top: 42, width: 50 }])

    bar.scrollLeft = 40
    bar.dispatchEvent(new Event('scroll'))
    expect(row.scrollLeft).toBe(40)
    expect(highlights()).toEqual([{ left: 130, top: 42, width: 40 }])

    bar.scrollLeft = 80
    bar.dispatchEvent(new Event('scroll'))
    expect(highlights()).toEqual([])

    row.dispatchEvent(new WheelEvent('wheel', { deltaX: -55, bubbles: true, cancelable: true }))
    expect(bar.scrollLeft).toBe(25)
    expect(highlights()).toEqual([{ left: 130, top: 42, width: 55 }])
    expect(view.state.selection).toEqual(selection)
  })

  it('remeasures after cursor reveal in the same CodeMirror measurement', () => {
    const { view, row, bar, highlights } = mount()
    expect(highlights()).toHaveLength(1)
    view.dispatch({ selection: EditorSelection.single(start + 2, start + 10) })
    expect(highlights()).toEqual([{ left: 130, top: 42, width: 42 }])
    expect(row.scrollLeft).toBe(58)
    expect(bar.scrollLeft).toBe(58)
  })

  it('leaves ordinary glyph selections independent of the code viewport', () => {
    const { view, highlights } = mount()
    view.dispatch({ selection: EditorSelection.single(2, 8) })
    expect(highlights()).toEqual([{ left: 120, top: 12, width: 60 }])
  })

  it('excludes the code horizontal scrollbar widget from select-all highlights', () => {
    const { view, highlights } = mount()
    // Simulate CodeHScrollWidget injected inside contentDOM below the code lines.
    const hscroll = document.createElement('div')
    hscroll.className = 'cm-lp-code-hscroll'
    hscroll.contentEditable = 'false'
    hscroll.getBoundingClientRect = () => rect(100, 74, 240, 14)
    view.contentDOM.append(hscroll)

    view.dispatch({ selection: EditorSelection.single(0, view.state.doc.length) })
    expect(highlights().some((box) => box.top === 74)).toBe(false)
  })
})
