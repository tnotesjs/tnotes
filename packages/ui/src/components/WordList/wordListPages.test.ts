import { describe, expect, it } from 'vitest'
import { splitWordPages } from './wordListPages'

describe('splitWordPages', () => {
  it('splits on standalone divider lines', () => {
    expect(
      splitWordPages('![](./abandon.webp)\n\n---\n\n- abandon\n  - 发音\n')
    ).toEqual(['![](./abandon.webp)\n', '\n- abandon\n  - 发音\n'])
  })

  it('keeps a single page when there is no divider', () => {
    expect(splitWordPages('- cancel\n')).toEqual(['- cancel\n'])
  })
})
