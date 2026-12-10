import { readGitHeadOid, scanNoteLastCommitTimes } from '@tnotesjs/kb'

interface CachedRepoTimes {
  head: string
  times: Map<string, number>
}

const repoCache = new Map<string, CachedRepoTimes>()
const inflightScans = new Map<string, Promise<Map<string, number>>>()

/**
 * Returns the latest git commit Unix timestamp (seconds) for a note index in
 * `rootPath`, or `null` if the note has never been committed (or the directory
 * is not a git repository).
 *
 * Uses a single-pass streaming `git log` scan per repository, cached by HEAD
 * OID so opening any number of notes in a large KB (e.g. TNotes.leetcode)
 * incurs at most one scan per commit state.
 */
export async function getNoteLastCommitTime(
  rootPath: string,
  noteIndex: string
): Promise<number | null> {
  const head = await readGitHeadOid(rootPath)
  if (!head) {
    repoCache.delete(rootPath)
    return null
  }

  const cached = repoCache.get(rootPath)
  if (cached && cached.head === head) {
    return cached.times.get(noteIndex) ?? null
  }

  const inflightKey = `${rootPath}\0${head}`
  let scanPromise = inflightScans.get(inflightKey)
  if (!scanPromise) {
    scanPromise = scanNoteLastCommitTimes(rootPath).then((times) => {
      repoCache.set(rootPath, { head, times })
      return times
    })
    inflightScans.set(inflightKey, scanPromise)
    void scanPromise.finally(() => {
      if (inflightScans.get(inflightKey) === scanPromise) {
        inflightScans.delete(inflightKey)
      }
    })
  }

  const times = await scanPromise
  return times.get(noteIndex) ?? null
}

/** Test-only helper to clear the per-repo HEAD cache. */
export function clearNoteLastCommitCache(): void {
  repoCache.clear()
  inflightScans.clear()
}
