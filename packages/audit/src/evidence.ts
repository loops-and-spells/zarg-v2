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

const TAG = /\s*(\/\/|#|<!--|\/\*)\s*@scenario\b.*$/
const COMMENT = /^\s*(\/\/|\/\*|\*|#|<!--)/
const indentOf = (l: string) => l.length - l.trimStart().length

/**
 * The code a tag tags: from the first code line at or after the tag (comments and blank lines skipped)
 * down to where the indentation returns, closing brackets at its own indentation included. Normalized:
 * CRLF, trailing spaces, blank lines, comment lines and other tags dropped, dedented to its first line.
 * ponytail: indentation, not a parser; a multi-line string that dedents cuts the block short (parse TypeScript if that bites).
 */
// @scenario S-0117
export const blockOf = (text: string, line: number): string => {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(TAG, "").trimEnd())
  const code = (l: string) => l.trim() !== "" && !COMMENT.test(l)
  let start = line - 1
  while (start < lines.length && !code(lines[start]!)) start++
  if (start >= lines.length) return ""
  const base = indentOf(lines[start]!)
  const out = [lines[start]!]
  for (const l of lines.slice(start + 1)) {
    if (!code(l)) continue
    if (indentOf(l) > base || /^[)\]}]/.test(l.trimStart())) out.push(l)
    else break
  }
  return out.map((l) => l.slice(base)).join("\n")
}

/**
 * A block as tokens, so a formatter's work hashes the same: whitespace and comments dropped, strings by content
 * (any quote), semicolons and trailing commas dropped. Words, numbers, strings and punctuation stay in order.
 */
// @scenario S-0117
export const tokensOf = (code: string): ReadonlyArray<string> => {
  const out: Array<string> = []
  let i = 0
  while (i < code.length) {
    const c = code[i]!
    if (/\s/.test(c)) i++
    else if (code.startsWith("//", i)) i = code.indexOf("\n", i) < 0 ? code.length : code.indexOf("\n", i)
    else if (code.startsWith("/*", i)) i = code.indexOf("*/", i + 2) < 0 ? code.length : code.indexOf("*/", i + 2) + 2
    else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1
      while (j < code.length && code[j] !== c) j += code[j] === "\\" ? 2 : 1
      out.push(`"${code.slice(i + 1, j)}`)
      i = j + 1
    } else if (/[\w$]/.test(c)) {
      const m = /^[\w$]+/.exec(code.slice(i))![0]
      out.push(m)
      i += m.length
    } else {
      out.push(c)
      i++
    }
  }
  return out.filter((t, k) => t !== ";" && !(t === "," && /^[)\]}]$/.test(out[k + 1] ?? "")))
}

const blob = (root: string, file: string) => Bun.spawnSync(["git", "hash-object", "--", file], { cwd: root }).stdout.toString().trim()

/** Each tagged file's code by content: its tagged blocks' hash (`b:<sha1>`), so code beside them can change. */
export const codeOf = (root: string, tags: ReadonlyArray<{ readonly file: string; readonly line: number }>): Readonly<Record<string, string>> => {
  const files = [...new Set(tags.map((t) => t.file))].sort()
  return Object.fromEntries(
    files.map((f) => {
      const text = readFileSync(join(root, f), "utf8")
      const blocks = [...new Set(tags.filter((t) => t.file === f).map((t) => t.line))].sort((a, b) => a - b).map((l) => tokensOf(blockOf(text, l)).join("\u0001"))
      return [f, `b:${new Bun.CryptoHasher("sha1").update(blocks.join("\u0000")).digest("hex")}`]
    }),
  )
}

/** The scenario's tagged code is not what the evidence ran: by its blocks (older evidence: by whole files), else by commits since. */
// @scenario S-0117
export const codeChanged = (root: string, tags: ReadonlyArray<{ readonly file: string; readonly line: number }>, e: Evidence): boolean => {
  if (e.code === undefined) return changedSince(root, [...new Set(tags.map((t) => t.file))], e.commit)
  const now = codeOf(root, tags)
  const then = e.code
  const same = (f: string, h: string) => (then[f]?.startsWith("b:") === false ? then[f] === blob(root, f) : then[f] === h)
  return Object.keys(now).length !== Object.keys(then).length || Object.entries(now).some(([f, h]) => !same(f, h))
}
