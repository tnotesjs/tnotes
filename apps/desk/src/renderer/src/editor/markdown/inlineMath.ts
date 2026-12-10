interface InlineMathSpan {
  openTo: number
  closeFrom: number
  to: number
}

function isEscaped(source: string, position: number): boolean {
  let before = position - 1
  while (before >= 0 && source[before] === '\\') before -= 1
  return (position - before) % 2 === 0
}

/** Match math at an unescaped inline token boundary, without changing its source. */
export function matchInlineMath(
  source: string,
  from: number,
  end = source.length,
  allowDollarNewlines = false
): InlineMathSpan | null {
  const dollar = source[from] === '$'
  if (!dollar && !source.startsWith('\\(', from)) return null
  const openTo = from + (dollar ? 1 : 2)
  if (openTo >= end) return null
  if (
    dollar &&
    (source[openTo] === '$' ||
      source[openTo] === ' ' ||
      source[openTo] === '\t' ||
      (source[from - 1] === '$' && !isEscaped(source, from - 1)))
  ) {
    return null
  }

  for (let index = openTo; index < end; index += 1) {
    const char = source[index]
    if (char === '`' || ((!dollar || !allowDollarNewlines) && (char === '\n' || char === '\r'))) {
      return null
    }
    if (char === '\\') {
      if (!dollar && index + 1 < end) {
        if (source[index + 1] === '(') return null
        if (source[index + 1] === ')') {
          return source.slice(openTo, index).trim()
            ? { openTo, closeFrom: index, to: index + 2 }
            : null
        }
      }
      index += 1
      continue
    }
    if (!dollar || char !== '$') continue
    const before = source[index - 1]
    const after = source[index + 1]
    if (before === ' ' || before === '\t' || after === '$' || (after >= '0' && after <= '9')) {
      return null
    }
    return { openTo, closeFrom: index, to: index + 1 }
  }
  return null
}
