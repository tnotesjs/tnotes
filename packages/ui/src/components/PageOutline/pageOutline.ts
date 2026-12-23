import { computed, onMounted, ref, shallowRef, type Ref } from 'vue'

interface Heading {
  id: string
  level: number
}

interface OutlineRow<T extends Heading> {
  heading: T
  depth: number
}

/** Count actual ancestors, so an H2 → H4 jump uses two levels, not three. */
export function outlineRows<T extends Heading>(headings: readonly T[]): OutlineRow<T>[] {
  const ancestors: number[] = []
  return headings.map((heading) => {
    while (ancestors.length && ancestors[ancestors.length - 1]! >= heading.level) ancestors.pop()
    ancestors.push(heading.level)
    return { heading, depth: ancestors.length }
  })
}

function isDepth(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 6
}

// Only populated after mounting. Server-rendered pages always start at “all”.
const preferences = new Map<string, Ref<number>>()

export function usePageOutline<T extends Heading>(headings: () => readonly T[], key: string) {
  const preference = shallowRef<Ref<number>>()
  onMounted(() => {
    let shared = preferences.get(key)
    if (!shared) {
      let saved = 0
      try {
        saved = Number(localStorage.getItem(key))
      } catch {
        // Storage is optional.
      }
      shared = ref(isDepth(saved) ? saved : 0)
      preferences.set(key, shared)
    }
    preference.value = shared
  })

  const depth = computed(() => preference.value?.value ?? 0)
  const rows = computed(() => outlineRows(headings()))
  const maxDepth = computed(() => rows.value.reduce((max, row) => Math.max(max, row.depth), 0))
  const visibleRows = computed(() =>
    depth.value ? rows.value.filter((row) => row.depth <= depth.value) : rows.value
  )

  function setDepth(value: number) {
    if (!preference.value || !isDepth(value)) return
    preference.value.value = value
    try {
      localStorage.setItem(key, String(value))
    } catch {
      // The control still works for the session.
    }
  }

  function visibleActiveId(id: string | null): string | null {
    if (!id || !depth.value) return id
    let index = rows.value.findIndex(({ heading }) => heading.id === id)
    while (index >= 0) {
      const row = rows.value[index]!
      if (row.depth <= depth.value) return row.heading.id
      index -= 1
    }
    return null
  }

  return { depth, maxDepth, visibleRows, setDepth, visibleActiveId }
}
