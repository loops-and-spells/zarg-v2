import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ensureIgnored } from "./worktree"

/**
 * Scenarios to build again though their requirements did not change (a code plan: the code does not do what the
 * scenario says), each with the finding to follow. The next pass takes them up; one that lands leaves the queue.
 */
const path = (repo: string) => join(repo, ".zarg", "reconcile", "redo.json")

// @scenario S-0122
export const redoOf = (repo: string): Readonly<Record<string, string>> => {
  try {
    return JSON.parse(readFileSync(path(repo), "utf8")) as Record<string, string>
  } catch {
    return {}
  }
}

const save = (repo: string, items: Readonly<Record<string, string>>) => {
  ensureIgnored(repo)
  writeFileSync(path(repo), `${JSON.stringify(items, null, 2)}\n`)
}

export const requestRedo = (repo: string, items: Readonly<Record<string, string>>) => save(repo, { ...redoOf(repo), ...items })

export const clearRedo = (repo: string, ids: ReadonlyArray<string>) => {
  const left = Object.fromEntries(Object.entries(redoOf(repo)).filter(([id]) => !ids.includes(id)))
  if (Object.keys(left).length !== Object.keys(redoOf(repo)).length) save(repo, left)
}

/** The queue as a key: a pass for the same graph and base runs again once it changes (the engine replays a key it has seen). */
export const redoKey = (repo: string) => {
  const items = Object.entries(redoOf(repo)).sort(([a], [b]) => a.localeCompare(b))
  return items.length === 0 ? "" : Bun.hash(JSON.stringify(items)).toString(16)
}
