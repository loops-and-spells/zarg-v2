import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import type { Evidence } from "@zarg/evidence-capture"
import { EVIDENCE_DIR, isText as declaredText } from "@zarg/evidence-capture"

export type { Evidence, Media } from "@zarg/evidence-capture"
export { EVIDENCE_DIR } from "@zarg/evidence-capture"
/** Any kind: a `<plugin>/<kind>` ref or an old alias. */
export type MediaKind = string
export type Proof = "proven" | "failing" | "stale" | "unproven"
const ID = /^S-\d+$/
const VERSION = /^[0-9a-f]{12}$/

const shape = (v: unknown): v is Evidence => {
  const e = v as Evidence
  return typeof e?.scenario === "string" && ID.test(e.scenario) && typeof e.version === "string" && VERSION.test(e.version) && typeof e.commit === "string" && typeof e.passed === "boolean" && Array.isArray(e.media)
}

export type Entry = { readonly file: string; readonly evidence?: Evidence; readonly error?: string }

/** Every evidence file, parsed (a file that does not parse or fit carries its error). */
export const readEvidence = (root: string): ReadonlyArray<Entry> => {
  const dir = join(root, EVIDENCE_DIR)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((file): Entry => {
      try {
        const v = JSON.parse(readFileSync(join(dir, file), "utf8"))
        return shape(v) ? { file, evidence: v } : { file, error: "not evidence (scenario, version, commit, passed, media)" }
      } catch (e) {
        return { file, error: e instanceof Error ? e.message : String(e) }
      }
    })
}

/** A scenario's proof: a failure stays failing; a pass at another version is unproven; a pass whose code changed since is stale. */
// @scenario S-0117
export const proofOf = (e: Evidence | undefined, current: string, changedSince: boolean): Proof =>
  e === undefined || e.version !== current ? "unproven" : !e.passed ? "failing" : changedSince ? "stale" : "proven"

export type Integrity = { readonly kind: "orphan-evidence" | "bad-evidence" | "missing-media" | "unknown-commit"; readonly file: string; readonly detail: string }
/** What makes evidence untrustworthy. Binary media is gitignored unless `commitBinary` (`[e2e] media = "commit"`), so only then must it be here. */
export const integrity = (
  root: string,
  entries: ReadonlyArray<Entry>,
  scenarios: ReadonlySet<string>,
  hasCommit: (sha: string) => boolean,
  opts: { readonly commitBinary?: boolean; readonly isText?: (kind: string) => boolean } = {},
): ReadonlyArray<Integrity> => {
  // Text media is committed, so it must be here; binary media only when media = "commit".
  const isText = opts.isText ?? declaredText({})
  return entries.flatMap((x): ReadonlyArray<Integrity> => {
    if (x.evidence === undefined) return [{ kind: "bad-evidence", file: x.file, detail: x.error ?? "unreadable" }]
    const e = x.evidence
    if (x.file !== `${e.scenario}.json`) return [{ kind: "bad-evidence", file: x.file, detail: `holds ${e.scenario}'s evidence` }]
    if (!scenarios.has(e.scenario)) return [{ kind: "orphan-evidence", file: x.file, detail: `${e.scenario} is not in the graph` }]
    return [
      ...e.media
        .filter((m) => (opts.commitBinary === true || isText(m.kind)) && !existsSync(join(root, EVIDENCE_DIR, m.path)))
        .map((m): Integrity => ({ kind: "missing-media", file: x.file, detail: `${m.kind} ${m.path}` })),
      // Evidence with its code by content does not need its commit (a squash or a shallow clone loses it).
      ...(e.code !== undefined || hasCommit(e.commit) ? [] : [{ kind: "unknown-commit" as const, file: x.file, detail: `commit ${e.commit} is not in this repository` }]),
    ]
  })
}

/** True when any of `files` changed after `commit`: a later commit (renames included) or an edit not yet committed. An unknown commit is integrity's to report. */
export const changedSince = (root: string, files: ReadonlyArray<string>, commit: string): boolean => {
  if (files.length === 0) return false
  const git = (...args: Array<string>) => Bun.spawnSync(["git", ...args], { cwd: root })
  if (git("cat-file", "-e", `${commit}^{commit}`).exitCode !== 0) return false
  const later = git("log", "-1", "--format=%H", `${commit}..HEAD`, "--", ...files)
  if (later.exitCode === 0 && later.stdout.toString().trim() !== "") return true
  return git("diff", "--quiet", "HEAD", "--", ...files).exitCode === 1
}

/** `files` by content: with the scenario's tags, its OWN tagged blocks' hash (`s:<sha1>`, so code beside them changes
 * nothing); else git blob hashes of the whole files. */
export const codeOf = (root: string, files: ReadonlyArray<string>, tags?: ReadonlyArray<{ readonly file: string; readonly line: number }>): Readonly<Record<string, string>> => {
  const sorted = [...new Set(files)].sort()
  if (sorted.length === 0) return {}
  if (tags !== undefined) {
    const byFile = new Map<string, Array<number>>()
    for (const t of tags) if (sorted.includes(t.file)) byFile.get(t.file)?.push(t.line) ?? byFile.set(t.file, [t.line])
    return Object.fromEntries(sorted.map((f) => {
      const ls = byFile.get(f)
      if (ls === undefined || ls.length === 0) return [f, ""]
      const text = existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : ""
      const hasher = new Bun.CryptoHasher("sha1")
      hasher.update(ls.sort((a, b) => a - b).map((l) => tokensOf(blockOf(text, l))).join("\u0001"))
      return [f, `s:${hasher.digest("hex")}`]
    }))
  }
  const hashes = Bun.spawnSync(["git", "hash-object", "--", ...sorted], { cwd: root }).stdout.toString().trim().split("\n")
  return Object.fromEntries(sorted.map((f, i) => [f, hashes[i] ?? ""]))
}

/** A line's tokens, so a formatter's work hashes the same: comments dropped, whitespace runs one space, strings and template literals by content. */
const tokensOf = (text: string): string => {
  let out = ""
  const push = (s: string) => void (out += s)
  let i = 0
  const template: Array<number> = [] // brace depth inside each open ${ }
  while (i < text.length) {
    const c = text[i]!
    if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++ } // line comment: dropped
    else if (c === "/" && text[i + 1] === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++; i += 2 } // block comment: dropped
    else if (c === '"' || c === "'") {
      push(c); i++
      while (i < text.length && text[i] !== c) { if (text[i] === "\\") { push(text[i]!); i++ } push(text[i] ?? ""); i++ }
      push(text[i] ?? ""); i++
    } else if (c === "`") {
      push(c); i++
      let d = 0
      while (i < text.length && (text[i] !== "`" || d > 0)) {
        if (text[i] === "$" && text[i + 1] === "{" && d === 0) { d = 1; push("${"); i += 2; continue }
        if (d > 0) { if (text[i] === "{") d++; else if (text[i] === "}") { d--; if (d === 0) { push("}"); i++; continue } } }
        if (text[i] === "\\") { push(text[i]!); i++ }
        push(text[i] ?? ""); i++
      }
      push(text[i] ?? ""); i++
    } else {
      if (/\s/.test(c)) { if (out.length > 0 && !out.endsWith(" ")) push(" ") }
      else push(c)
      i++
    }
  }
  return out.trim()
}

/** The tagged block: from the tag's line through the end of its enclosing braced block — a brace inside a string,
 * a template literal (with ${ } nesting) or a comment does not count; a braceless statement ends at its blank line. */
export const blockOf = (text: string, line: number): string => {
  const lines = text.split("\n")
  const at = Math.min(Math.max(line, 1), lines.length) - 1
  // One pass: the brace depth at the start of each line (strings, templates with ${ } nesting and comments carry no braces).
  const depths: Array<number> = []
  let depth = 0
  let inString: string | undefined
  let inTemplate = 0
  let templateDepth = 0
  let blockComment = false
  for (const l of lines) {
    depths.push(depth)
    let i = 0
    while (i < l.length) {
      const c = l[i]!
      if (blockComment) { if (c === "*" && l[i + 1] === "/") { blockComment = false; i += 2 } else i++ }
      else if (inString !== undefined) { if (c === "\\") i += 2; else if (c === inString) { inString = undefined; i++ } else i++ }
      else if (inTemplate > 0) {
        if (c === "`") { inTemplate = 0; i++ }
        else if (c === "\"") { inString = "\""; i++ }
        else if (c === "'") { inString = "'"; i++ }
        else if (c === "$" && l[i + 1] === "{") { templateDepth++; i += 2 }
        else if (c === "{" && templateDepth > 0) { templateDepth++; i++ }
        else if (c === "}") { templateDepth--; if (templateDepth === 0) inTemplate = 0; i++ }
        else if (c === "/" && l[i + 1] === "/") break
        else i++
      }
      else if (c === "/" && l[i + 1] === "/") break
      else if (c === "/" && l[i + 1] === "*") { blockComment = true; i += 2 }
      else if (c === '"' || c === "'") { inString = c; i++ }
      else if (c === "`") { inTemplate = 1; templateDepth = 0; i++ }
      else { if (c === "{") depth++; else if (c === "}") depth--; i++ }
    }
  }
  // Walk from the tag: the block ends when the depth drops under the tag's own level, or (a braceless statement)
  // at a blank line back at that level after real code.
  const d0 = depths[at]!
  let end = at
  let code = false
  for (let i = at; i < lines.length; i++) {
    const l = lines[i]!
    const blank = l.trim() === ""
    if (i > at && (depths[i]! < d0 || (depths[i]! === d0 && blank && code))) break
    if (!blank) code = true
    end = i
    if (i > at && depths[i]! === d0 && depths[i + 1] !== undefined && depths[i + 1]! < d0) { end = i + 1; break } // the block's closer is this line's tail
  }
  return lines.slice(at, end + 1).join("\n")
}

/** The scenario's tagged files are not what the evidence ran: its own blocks by content when the evidence recorded
 * them (`s:`), whole files by content when it recorded blobs, else by commits since. */
// @scenario S-0117
export const codeChanged = (root: string, files: ReadonlyArray<string>, tags: ReadonlyArray<{ readonly file: string; readonly line: number }> | undefined, e: Evidence): boolean => {
  if (e.code === undefined) return changedSince(root, files, e.commit)
  // Evidence from when proofs hashed tagged blocks (`b:`): its files compare with the commit that added the evidence (they land together).
  if (Object.values(e.code).some((h) => h.startsWith("b:"))) {
    const landed = Bun.spawnSync(["git", "log", "-1", "--format=%H", "--", join(EVIDENCE_DIR, `${e.scenario}.json`)], { cwd: root }).stdout.toString().trim()
    return landed === "" || Object.keys(e.code).length !== new Set(files).size || changedSince(root, files, landed)
  }
  // Evidence from the block scheme (`s:`): this scenario's tagged blocks compare — code beside them changes nothing.
  // Without the tags the block compare cannot run: fall back to commits since (it converges on the next proof).
  if (Object.values(e.code).some((h) => h.startsWith("s:")) && tags !== undefined && tags.length > 0) {
    const now = codeOf(root, files, tags)
    const then = e.code
    return Object.keys(now).length !== Object.keys(then).length || Object.entries(now).some(([f, h]) => then[f] !== h)
  }
  const now = codeOf(root, files)
  const then = e.code
  return Object.keys(now).length !== Object.keys(then).length || Object.entries(now).some(([f, h]) => then[f] !== h)
}
