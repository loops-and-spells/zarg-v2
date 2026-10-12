import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { codeOf } from "@zarg/audit/evidence"
import { EVIDENCE_DIR, type Evidence } from "@zarg/evidence-capture"
import { MAIN } from "./world"

export type Stale = { readonly scenario: string; readonly gherkin: string; readonly files: ReadonlyArray<string>; readonly tags: ReadonlyArray<{ readonly file: string; readonly line: number }>; readonly evidence: Evidence }
export type Judge = (q: { readonly scenario: string; readonly gherkin: string; readonly diff: string }) => Promise<{ readonly impact: boolean; readonly why: string }>

/** Past this a diff is not judged: its journey runs again. */
const MAX_DIFF = 30_000

/**
 * Work-time triage of stale proofs (CI only compares files): each one's diff since its evidence landed goes to a
 * judge; a change that cannot affect the scenario carries the proof forward (current hashes, and why), anything
 * else (impact, a failing judge, evidence never committed, a diff too big) runs its journey again.
 */
// @scenario S-0114
export const carryOrRerun = async (root: string, stale: ReadonlyArray<Stale>, judge: Judge): Promise<{ readonly carried: ReadonlyArray<string>; readonly rerun: ReadonlyArray<string> }> => {
  const git = (...a: Array<string>) => Bun.spawnSync(["git", ...a], { cwd: root }).stdout.toString()
  const carried: Array<string> = []
  const rerun = new Set<string>()
  for (const s of stale) {
    const file = join(EVIDENCE_DIR, `${s.scenario}.json`)
    const landed = git("log", "-1", "--format=%H", "--", file).trim()
    const diff = landed === "" ? "" : git("diff", landed, "--", ...s.files)
    const verdict = landed === "" || diff === "" || diff.length > MAX_DIFF ? undefined : await judge({ scenario: s.scenario, gherkin: s.gherkin, diff }).catch(() => undefined)
    if (verdict === undefined || verdict.impact) {
      rerun.add(s.evidence.journey)
      continue
    }
    const e: Evidence = { ...s.evidence, code: codeOf(root, s.files, s.tags), carried: { from: landed, why: verdict.why, at: new Date().toISOString() } }
    writeFileSync(join(root, file), `${JSON.stringify(e, null, 2)}\n`)
    carried.push(s.scenario)
  }
  return { carried, rerun: [...rerun].sort() }
}

/** The stale proofs `zarg audit` reports, with each scenario's Gherkin and tagged files. */
export const staleProofs = (root: string): ReadonlyArray<Stale> => {
  const zarg = (...a: Array<string>) => Bun.spawnSync([process.execPath, MAIN, ...a], { cwd: root }).stdout.toString()
  const parsed = (() => {
    try {
      return JSON.parse(zarg("audit", "--json")) as { scenarios: ReadonlyArray<{ id: string; tags: ReadonlyArray<{ file: string; line: number }> }>; proofs: ReadonlyArray<{ scenario: string; proof: string; evidence?: Evidence }> }
    } catch (e) {
      throw new Error(`zarg audit --json did not parse: ${e instanceof Error ? e.message : String(e)}`)
    }
  })()
  const report = parsed
  return report.proofs.flatMap((p) => {
    if (p.proof !== "stale" || p.evidence === undefined) return []
    const tags = report.scenarios.find((s) => s.id === p.scenario)?.tags ?? []
    const files = [...new Set(tags.map((t) => t.file))]
    return [{ scenario: p.scenario, gherkin: zarg("render", "--focus", p.scenario, "--k", "0"), files, tags, evidence: p.evidence }]
  })
}

const ASK = `A passing end-to-end test proved this scenario. Since then, files that hold its code changed. Decide whether the change could alter what the scenario does, as its test sees it.
Answer impact false only when it cannot: code the scenario's code does not use, comments, formatting, other scenarios' code. When unsure, answer impact true.
Answer with JSON only: {"impact": true or false, "why": "<one sentence>"}`

/** The judge on the router's driver model, without reasoning. */
export const routerJudge = (url: string, model: string): Judge => async (q) => {
  const r = await fetch(`${url}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, stream: false, reasoning: { enabled: false }, max_tokens: 400, messages: [{ role: "system", content: ASK }, { role: "user", content: `${q.gherkin}\n\nThe change:\n${q.diff}` }] }),
    signal: AbortSignal.timeout(120_000),
  })
  const text = String(((await r.json()) as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message?.content ?? "")
  let json: { impact?: unknown; why?: unknown }
  try {
    json = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? "") as { impact?: unknown; why?: unknown }
  } catch {
    throw new Error("no verdict: the model's answer was not JSON")
  }
  if (typeof json.impact !== "boolean") throw new Error("no verdict")
  return { impact: json.impact, why: String(json.why ?? "") }
}
