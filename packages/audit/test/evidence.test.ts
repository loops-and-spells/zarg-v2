import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Evidence, integrity, proofOf, readEvidence } from "../src/evidence"

const ev = (over: Partial<Evidence> = {}): Evidence => ({ scenario: "S-0001", version: "aaaaaaaaaaaa", commit: "abc1234", run: "e2e-1", journey: "J-0005", passed: true, flaky: false, at: "2026-10-04T00:00:00Z", ms: 10, media: [], failure: null, ...over })

// @scenario S-0117
test("proofOf: passed at this version is proven; failed is failing; another version is unproven; code changed after is stale", () => {
  expect(proofOf(ev(), "aaaaaaaaaaaa", false)).toBe("proven")
  expect(proofOf(ev({ passed: false }), "aaaaaaaaaaaa", false)).toBe("failing")
  expect(proofOf(ev(), "bbbbbbbbbbbb", false)).toBe("unproven")
  expect(proofOf(undefined, "aaaaaaaaaaaa", false)).toBe("unproven")
  expect(proofOf(ev(), "aaaaaaaaaaaa", true)).toBe("stale")
  // A failure stays failing even when code changed since: the next run decides.
  expect(proofOf(ev({ passed: false }), "aaaaaaaaaaaa", true)).toBe("failing")
})

test("readEvidence and integrity: orphans, bad files, missing media, unknown commits", () => {
  const root = mkdtempSync(join(tmpdir(), "zt-ev-"))
  const dir = join(root, ".zarg", "evidence")
  mkdirSync(join(dir, "media", "S-0001"), { recursive: true })
  writeFileSync(join(dir, "media", "S-0001", "after.txt"), "frame")
  writeFileSync(join(dir, "S-0001.json"), JSON.stringify(ev({ media: [{ kind: "buffer", path: "media/S-0001/after.txt", caption: "c" }, { kind: "cast", path: "media/S-0001/gone.cast", caption: "c" }] })))
  writeFileSync(join(dir, "S-0099.json"), JSON.stringify(ev({ scenario: "S-0099" })))
  writeFileSync(join(dir, "S-0002.json"), "{ not json")
  writeFileSync(join(dir, "S-0003.json"), JSON.stringify(ev({ scenario: "S-0003", commit: "deadbee" })))
  const entries = readEvidence(root)
  expect(entries.map((e) => [e.file, e.evidence?.scenario ?? null, e.error === undefined]).sort()).toEqual([["S-0001.json", "S-0001", true], ["S-0002.json", null, false], ["S-0003.json", "S-0003", true], ["S-0099.json", "S-0099", true]])
  const found = integrity(root, entries, new Set(["S-0001", "S-0002", "S-0003"]), (sha) => sha === "abc1234")
  expect(found.map((f) => [f.kind, f.file]).sort()).toEqual([["bad-evidence", "S-0002.json"], ["missing-media", "S-0001.json"], ["orphan-evidence", "S-0099.json"], ["unknown-commit", "S-0003.json"]])
  expect(readEvidence(mkdtempSync(join(tmpdir(), "zt-ev-none-")))).toEqual([])
})

test("binary media is gitignored by default: missing on this machine is not a problem, unless media is committed", () => {
  const root = mkdtempSync(join(tmpdir(), "zt-ev-bin-"))
  mkdirSync(join(root, ".zarg", "evidence"), { recursive: true })
  writeFileSync(join(root, ".zarg", "evidence", "S-0001.json"), JSON.stringify(ev({ media: [{ kind: "image", path: "media/S-0001/shot.png", caption: "c" }] })))
  const entries = readEvidence(root)
  expect(integrity(root, entries, new Set(["S-0001"]), () => true)).toEqual([])
  expect(integrity(root, entries, new Set(["S-0001"]), () => true, { commitBinary: true }).map((f) => f.kind)).toEqual(["missing-media"])
})

import { changedSince } from "../src/evidence"
// @scenario S-0117
test("changedSince (real git): a committed change, a rename, an uncommitted edit; nothing changed is not", () => {
  const root = mkdtempSync(join(tmpdir(), "zt-git-"))
  const git = (...a: Array<string>) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: root }).stdout.toString().trim()
  git("init", "-q")
  writeFileSync(join(root, "a.ts"), "x\n")
  git("add", "-A")
  git("commit", "-qm", "1")
  const c = git("rev-parse", "--short", "HEAD")
  expect(changedSince(root, ["a.ts"], c)).toBe(false)
  expect(changedSince(root, [], c)).toBe(false)
  writeFileSync(join(root, "a.ts"), "y\n")
  expect(changedSince(root, ["a.ts"], c)).toBe(true)
  git("commit", "-qam", "2")
  expect(changedSince(root, ["a.ts"], c)).toBe(true)
  const c2 = git("rev-parse", "--short", "HEAD")
  git("mv", "a.ts", "b.ts")
  git("commit", "-qm", "3")
  expect(changedSince(root, ["b.ts"], c2)).toBe(true)
  expect(changedSince(root, ["a.ts"], "deadbee")).toBe(false)
})

import { codeChanged, codeOf } from "../src/evidence"
test("code by content: the tagged files' hashes at the run; an edit, a new or a gone file changes it; no commit is needed (squash, rebase, shallow clones)", () => {
  const root = mkdtempSync(join(tmpdir(), "zt-code-"))
  Bun.spawnSync(["git", "init", "-q"], { cwd: root })
  writeFileSync(join(root, "a.ts"), "x\n")
  const code = codeOf(root, ["a.ts"])
  expect(Object.keys(code)).toEqual(["a.ts"])
  expect(code["a.ts"]).toMatch(/^[0-9a-f]{40}$/)
  const e = ev({ commit: "gone123", code: codeOf(root, ["a.ts"]) })
  expect(codeChanged(root, ["a.ts"], undefined, e)).toBe(false)
  writeFileSync(join(root, "b.ts"), "y\n")
  expect(codeChanged(root, ["a.ts", "b.ts"], undefined, e)).toBe(true)
  expect(codeChanged(root, [], undefined, e)).toBe(true)
  writeFileSync(join(root, "a.ts"), "z\n")
  expect(codeChanged(root, ["a.ts"], undefined, e)).toBe(true)
  // With code recorded, a commit this clone lacks is no integrity problem.
  mkdirSync(join(root, ".zarg", "evidence"), { recursive: true })
  writeFileSync(join(root, ".zarg", "evidence", "S-0001.json"), JSON.stringify(e))
  expect(integrity(root, readEvidence(root), new Set(["S-0001"]), () => false)).toEqual([])
})

// @scenario S-0117
test("evidence that hashed tagged blocks compares its files with the commit that added it", () => {
  const root = mkdtempSync(join(tmpdir(), "zt-code-b-"))
  const git = (...a: Array<string>) => Bun.spawnSync(["git", ...a], { cwd: root, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } })
  git("init", "-q")
  const e = ev({ commit: "gone123", code: { "a.ts": "b:0000" } })
  writeFileSync(join(root, "a.ts"), "x\n")
  mkdirSync(join(root, ".zarg", "evidence"), { recursive: true })
  writeFileSync(join(root, ".zarg", "evidence", "S-0001.json"), JSON.stringify(e))
  git("add", "-A")
  git("commit", "-qm", "code and its proof")
  expect(codeChanged(root, ["a.ts"], undefined, e)).toBe(false)
  writeFileSync(join(root, "a.ts"), "y\n")
  expect(codeChanged(root, ["a.ts"], undefined, e)).toBe(true)
})

// @scenario S-0117
test("blocks: a scenario's own tagged blocks hash; code beside them changes nothing, a change inside stales, a formatter's pass does not", () => {
  const root = mkdtempSync(join(tmpdir(), "zt-code-blocks-"))
  Bun.spawnSync(["git", "init", "-q"], { cwd: root })
  const original = [
    "// @scenario S-0001",
    "export const one = (x: number) => {",
    "  return x + 1 // braces { inside a comment",
    "}",
    "",
    "// @scenario S-0002",
    "export const two = { a: \"}\" }",
    "",
    "export const three = 3",
    "",
  ].join("\n")
  writeFileSync(join(root, "a.ts"), original)
  const s1 = [{ file: "a.ts", line: 1 }]
  const s2 = [{ file: "a.ts", line: 6 }]
  const code = codeOf(root, ["a.ts"], [...s1, ...s2])
  expect(code["a.ts"]).toMatch(/^s:[0-9a-f]{40}$/)
  // Each scenario's evidence records ITS OWN blocks: the two hashes differ.
  expect(codeOf(root, ["a.ts"], s1)["a.ts"]).not.toBe(codeOf(root, ["a.ts"], s2)["a.ts"])
  const e1 = ev({ commit: "gone123", code: codeOf(root, ["a.ts"], s1) })
  const e2 = ev({ commit: "gone123", code: codeOf(root, ["a.ts"], s2) })
  expect(codeChanged(root, ["a.ts"], s1, e1)).toBe(false)
  expect(codeChanged(root, ["a.ts"], s2, e2)).toBe(false)
  // Beside both blocks: neither scenario stales.
  writeFileSync(join(root, "a.ts"), original.replace("export const three = 3", "export const three = 4"))
  expect(codeChanged(root, ["a.ts"], s1, e1)).toBe(false)
  expect(codeChanged(root, ["a.ts"], s2, e2)).toBe(false)
  // Inside S-0001's block only: S-0001 stales, S-0002 does not.
  writeFileSync(join(root, "a.ts"), original.replace("return x + 1", "return x + 2"))
  expect(codeChanged(root, ["a.ts"], s1, e1)).toBe(true)
  expect(codeChanged(root, ["a.ts"], s2, e2)).toBe(false)
  // A formatter's pass: indentation and a dropped comment change nothing.
  writeFileSync(join(root, "a.ts"), original.replace("  return x + 1 // braces { inside a comment", "    return x + 1"))
  expect(codeChanged(root, ["a.ts"], s1, e1)).toBe(false)
})

// @scenario S-0117
test("blocks: braces in strings and template literals do not cut a block; a braceless one-liner ends at its blank line", () => {
  const root = mkdtempSync(join(tmpdir(), "zt-code-braces-"))
  Bun.spawnSync(["git", "init", "-q"], { cwd: root })
  const original = [
    "// @scenario S-0001",
    "export const s = `a ${ `{ }` } b` + \"}\" + '}' + /* { */ 1",
    "",
    "export const after = 2",
  ].join("\n")
  writeFileSync(join(root, "a.ts"), original)
  const tags = [{ file: "a.ts", line: 1 }]
  const e = ev({ commit: "gone123", code: codeOf(root, ["a.ts"], tags) })
  expect(codeChanged(root, ["a.ts"], tags, e)).toBe(false)
  // A brace in a string would have ended an indent-or-brace-count block early: the change below still does not stale.
  writeFileSync(join(root, "a.ts"), original.replace("export const after = 2", "export const after = 3"))
  expect(codeChanged(root, ["a.ts"], tags, e)).toBe(false)
  // The tagged statement's own tokens changing does.
  writeFileSync(join(root, "a.ts"), original.replace("/* { */ 1", "/* { */ 2"))
  expect(codeChanged(root, ["a.ts"], tags, e)).toBe(true)
})

// @scenario S-0117
test("blocks: evidence without tags still compares whole files; old b: and blob evidence keep their paths", () => {
  const root = mkdtempSync(join(tmpdir(), "zt-code-legacy-"))
  Bun.spawnSync(["git", "init", "-q"], { cwd: root })
  writeFileSync(join(root, "a.ts"), "// @scenario S-0001\nexport const one = 1\n")
  const whole = codeOf(root, ["a.ts"])
  expect(whole["a.ts"]).toMatch(/^[0-9a-f]{40}$/)
  const e = ev({ commit: "gone123", code: whole })
  // No tags given: the whole file still compares (the s: path needs this scenario's tags).
  expect(codeChanged(root, ["a.ts"], undefined, e)).toBe(false)
  writeFileSync(join(root, "a.ts"), "// @scenario S-0001\nexport const one = 2\n")
  expect(codeChanged(root, ["a.ts"], undefined, e)).toBe(true)
  // s: evidence with tags given: the block compare runs.
  const e2 = ev({ commit: "gone123", code: { "a.ts": "s:0000000000000000000000000000000000000000" } })
  expect(codeChanged(root, ["a.ts"], [{ file: "a.ts", line: 1 }], e2)).toBe(true)
})

test("an evidence file named for another scenario is bad evidence", () => {
  const root = mkdtempSync(join(tmpdir(), "zt-ev-name-"))
  mkdirSync(join(root, ".zarg", "evidence"), { recursive: true })
  writeFileSync(join(root, ".zarg", "evidence", "S-0001.json"), JSON.stringify(ev({ scenario: "S-0002" })))
  expect(integrity(root, readEvidence(root), new Set(["S-0001", "S-0002"]), () => true).map((f) => f.kind)).toEqual(["bad-evidence"])
})

test("text or binary comes from the declared kinds: a missing text medium is a problem, a missing binary one is not; old kinds through their aliases", () => {
  const root = mkdtempSync(join(tmpdir(), "zt-ev-kinds-"))
  mkdirSync(join(root, ".zarg", "evidence"), { recursive: true })
  writeFileSync(join(root, ".zarg", "evidence", "S-0001.json"), JSON.stringify(ev({ media: [{ kind: "evidence-x/notes", path: "media/S-0001/1-notes.txt", caption: "n" }, { kind: "image", path: "media/S-0001/shot.png", caption: "s" }] })))
  const entries = readEvidence(root)
  const declared = (files: "text" | "binary") => ({ isText: (k: string) => k === "evidence-x/notes" && files === "text" })
  expect(integrity(root, entries, new Set(["S-0001"]), () => true, declared("text")).map((f) => f.detail)).toEqual(["evidence-x/notes media/S-0001/1-notes.txt"])
  expect(integrity(root, entries, new Set(["S-0001"]), () => true, declared("binary"))).toEqual([])
  expect(integrity(root, entries, new Set(["S-0001"]), () => true, { commitBinary: true, isText: () => false }).map((f) => f.detail)).toEqual(["evidence-x/notes media/S-0001/1-notes.txt", "image media/S-0001/shot.png"])
})
