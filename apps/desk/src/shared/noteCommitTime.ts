const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

/**
 * Formats a Unix timestamp (seconds) as `yyyy.MM.dd EEE HH:mm` in local time,
 * matching `@tnotesjs/kb`'s `formatNoteCommitTime`.
 */
export function formatNoteCommitTime(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000)
  const pad = (n: number): string => String(n).padStart(2, '0')
  const yyyy = d.getFullYear()
  const MM = pad(d.getMonth() + 1)
  const dd = pad(d.getDate())
  const EEE = WEEKDAYS[d.getDay()]!
  const HH = pad(d.getHours())
  const mm = pad(d.getMinutes())
  return `${yyyy}.${MM}.${dd} ${EEE} ${HH}:${mm}`
}
