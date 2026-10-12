import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { carryOrRerun } from "../src/stale"

const repo = () => {
  const root = mkdtempSync(join(tmpdir(), "zt-stale-"))
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" }
  const git = (...a: Array<string>) => Bun.spawnSync(["git", ...a], { cwd: root, env }).stdout.toString().trim()
  git("init", "-q")
  writeFileSync(join(root, "a.ts"), "// @scenario S-0001\nexport const a = 1\n")
  mkdirSync(join(root, ".zarg", "evidence"), { recursive: true })
  const ev = { scenario: "S-0001", version: "aaaaaaaaaaaa", commit: "x", run: "r", journey: "J-0001", passed: true, flaky: false, at: "t", ms: 1, media: [], failure: null, code: { "a.ts": "old" } }
  writeFileSync(join(root, ".zarg", "evidence", "S-0001.json"), JSON.stringify(ev))
  git("add", "-A")
  git("commit", "-qm", "code and its proof")
  return { root, git, ev }
}
const stale = (ev: object) => [{ scenario: "S-0001", gherkin: "Scenario: S-0001", files: ["a.ts"], tags: [{ file: "a.ts", line: 1 }], evidence: ev as never }]

// @scenario S-0114
test("a stale proof the change cannot affect is carried forward with the judge's reason; one it can affect re-runs its journey", async () => {
  const { root, ev } = repo()
  writeFileSync(join(root, "a.ts"), "// @scenario S-0001\nexport const a = 1\nexport const b = 2\n")
  const asked: Array<string> = []
  const carried = await carryOrRerun(root, stale(ev), async (q) => (asked.push(q.diff), { impact: false, why: "adds b beside a" }))
  expect(asked[0]).toContain("+export const b = 2")
  expect(carried.rerun).toEqual([])
  expect(carried.carried).toEqual(["S-0001"])
  const e = JSON.parse(readFileSync(join(root, ".zarg", "evidence", "S-0001.json"), "utf8"))
  expect(e.code["a.ts"]).toMatch(/^s:[0-9a-f]{40}$/)
  expect(e.carried).toMatchObject({ why: "adds b beside a" })

  const again = repo()
  writeFileSync(join(again.root, "a.ts"), "// @scenario S-0001\nexport const a = 2\n")
  expect(await carryOrRerun(again.root, stale(again.ev), async () => ({ impact: true, why: "a changed" }))).toEqual({ carried: [], rerun: ["J-0001"] })
})

// @scenario S-0114
test("doubt re-runs: a judge that fails, evidence never committed, or a diff too big to judge", async () => {
  const { root, ev } = repo()
  writeFileSync(join(root, "a.ts"), "// @scenario S-0001\nexport const a = 1\n// more\n")
  expect((await carryOrRerun(root, stale(ev), async () => Promise.reject(new Error("down")))).rerun).toEqual(["J-0001"])
  writeFileSync(join(root, "a.ts"), `// @scenario S-0001\nexport const a = 1\n${"// x\n".repeat(20_000)}`)
  expect((await carryOrRerun(root, stale(ev), async () => ({ impact: false, why: "?" }))).rerun).toEqual(["J-0001"])
  const loose = mkdtempSync(join(tmpdir(), "zt-stale-loose-"))
  Bun.spawnSync(["git", "init", "-q"], { cwd: loose })
  writeFileSync(join(loose, "a.ts"), "x\n")
  expect((await carryOrRerun(loose, stale(ev), async () => ({ impact: false, why: "?" }))).rerun).toEqual(["J-0001"])
})
