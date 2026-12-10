// @vitest-environment happy-dom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'

import { livePreviewField, setFocused } from './decorations'
import { livePreviewEnabled } from './host'
import { tnotesMarkdown } from './language'

const views: EditorView[] = []

afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
})

function mount(doc: string, visual = true): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [tnotesMarkdown(), livePreviewField, livePreviewEnabled.of(visual)]
    })
  })
  views.push(view)
  view.dispatch({ effects: setFocused.of(true) })
  return view
}

describe('Desk math preview', () => {
  it('only replaces formula delimiters visually and returns to the original source for editing', () => {
    const inline = String.raw`公式 $O(n)$ 和 \(O(n)\)。价格 $5–$10。`
    const literal = '`$x$ \\(x\\)`'
    const doc = `正文\n\n${inline}\n\n${literal}\n\n$$\nx^2\n$$\n`
    const view = mount(doc)
    const widgets = view.dom.querySelectorAll('.cm-lp-math:not(.cm-lp-math-block)')
    expect(widgets).toHaveLength(2)
    expect(view.dom.querySelector('.cm-lp-math-block .katex-display')).not.toBeNull()
    expect(view.contentDOM.textContent).toContain(String.raw`$x$ \(x\)`)
    expect(view.contentDOM.textContent).toContain('价格 $5–$10。')

    widgets[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    expect(view.state.selection.main.head).toBe(doc.indexOf('\\(') + 2)
    expect(view.contentDOM.textContent).toContain('\\(O(n)\\)')
    view.dispatch({ selection: { anchor: doc.indexOf('$O(n)$') + 1 } })
    expect(view.contentDOM.textContent).toContain('$O(n)$')
    expect(view.state.doc.toString()).toBe(doc)

    const source = mount(doc, false)
    expect(source.dom.querySelector('.cm-lp-math')).toBeNull()
    expect(source.contentDOM.textContent).toContain(inline)
    expect(source.contentDOM.textContent).toContain(literal)
    expect(source.state.doc.toString()).toBe(doc)
  })

  it('renders both delimiters inside a table card', () => {
    const row = String.raw`| $1\times2=2$ | \(1\times2=2\) |`
    const doc = ['正文', '', '| a | b |', '| --- | --- |', row, ''].join('\n')
    const view = mount(doc)
    expect(view.dom.querySelectorAll('.cm-lp-table-card .katex')).toHaveLength(2)
    expect(view.state.doc.toString()).toBe(doc)
  })
})
