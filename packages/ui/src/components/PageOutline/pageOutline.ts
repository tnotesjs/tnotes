import { computed, ref, type Ref } from 'vue'

interface Heading {
  id: string
  level: number
}

export interface OutlineRow<T extends Heading> {
  heading: T
  depth: number
  hasChildren: boolean
}

/** Count actual ancestors, so an H2 → H4 jump uses two levels, not three. */
export function outlineRows<T extends Heading>(headings: readonly T[]): OutlineRow<T>[] {
  const ancestors: number[] = []
  const rows = headings.map((heading) => {
    while (ancestors.length && ancestors[ancestors.length - 1]! >= heading.level) ancestors.pop()
    ancestors.push(heading.level)
    return { heading, depth: ancestors.length, hasChildren: false }
  })
  for (let index = 0; index < rows.length; index++) {
    const next = rows[index + 1]
    rows[index]!.hasChildren = Boolean(next && next.depth > rows[index]!.depth)
  }
  return rows
}

export function usePageOutline<T extends Heading>(headings: () => readonly T[]) {
  const collapsed = ref(new Set<string>()) as Ref<Set<string>>
  const rows = computed(() => outlineRows(headings()))
  const parentIds = computed(() => rows.value.filter((row) => row.hasChildren).map((row) => row.heading.id))
  const allCollapsed = computed(
    () => parentIds.value.length > 0 && parentIds.value.every((id) => collapsed.value.has(id))
  )
  const visibleRows = computed(() => {
    const hiddenBelow: number[] = []
    return rows.value.filter((row) => {
      while (hiddenBelow.length && hiddenBelow[hiddenBelow.length - 1]! >= row.depth) hiddenBelow.pop()
      const hidden = hiddenBelow.length > 0
      if (!hidden && row.hasChildren && collapsed.value.has(row.heading.id)) {
        hiddenBelow.push(row.depth)
      }
      return !hidden
    })
  })

  function toggle(id: string) {
    const next = new Set(collapsed.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    collapsed.value = next
  }

  function toggleAll() {
    collapsed.value = allCollapsed.value ? new Set() : new Set(parentIds.value)
  }

  function visibleActiveId(id: string | null): string | null {
    if (!id) return id
    if (visibleRows.value.some((row) => row.heading.id === id)) return id
    let index = rows.value.findIndex(({ heading }) => heading.id === id)
    while (index >= 0) {
      const row = rows.value[index]!
      if (visibleRows.value.some((visible) => visible.heading.id === row.heading.id)) {
        return row.heading.id
      }
      index -= 1
    }
    return null
  }

  return { rows, visibleRows, collapsed, allCollapsed, toggle, toggleAll, visibleActiveId }
}
