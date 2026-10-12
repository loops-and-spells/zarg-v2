import { afterAll, describe, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { tags, type Tag } from "@zarg/audit"
import { codeOf } from "@zarg/audit/evidence"
import { type Capture, EVIDENCE_DIR, type Evidence, type Media, text } from "@zarg/evidence-capture"
import { cast, frame, gif } from "@zarg/evidence-capture-xterm"
import { clearStale, commit as commitEvidence, type Staged, stage } from "@zarg/evidence-capture/writer"
import { scenarioVersion } from "@zarg/audit/version"
import { Snapshot } from "@zarg/graph/pure"
import { Effect } from "effect"
import { replay } from "./replay"
import { type Term, zarg } from "./term"
import { cli, type Ran, REPO, type World, world } from "./world"

export type Tier = "fast" | "full"
export interface Step {
  readonly w: World
  /** The open terminal (opened by `open`, kept for the journey's later steps), or undefined for CLI-only steps. */
  readonly term: Term | undefined
  /** Opens zarg's TUI (the step's terminal from now on); a core left in the world is stopped first unless `keepCore`. */
  readonly open: (args?: ReadonlyArray<string>, opts?: { readonly keepCore?: boolean }) => Promise<Term>
  readonly cli: (args: ReadonlyArray<string>) => Promise<Ran>
  /** Attach a text medium now (a CLI transcript, a log excerpt). */
  readonly note: (kind: "buffer" | "log", caption: string, text: string) => Media
  /** Attach any capture (`@zarg/evidence-capture`'s builders, or a capture adapter's) as this step's evidence. */
  readonly attach: (capture: Capture) => Media
}
export type Proves = (scenario: string, fn: (s: Step) => Promise<void>, opts?: { readonly model?: boolean; readonly timeoutMs?: number }) => void

/** The repo whose graph the journeys walk: E2E_EVIDENCE_ROOT, else the zarg repo. */
export const evidenceRoot = () => process.env.E2E_EVIDENCE_ROOT ?? REPO
/** Where evidence is written: E2E_EVIDENCE_OUT (a check that leaves the tree alone, like pre-push), else the repo. */
export const evidenceOut = () => process.env.E2E_EVIDENCE_OUT ?? evidenceRoot()
/** One id per run of the suite: E2E_RUN from the runner, which starts a process per journey; else this process's own. */
export const RUN = process.env.E2E_RUN ?? `e2e-${new Date().toISOString().replace(/:/g, "-")}`

const graphOf = (root: string) => {
  const dir = join(root, ".zarg", "graph", "nodes")
  const nodes = existsSync(dir)
    ? readdirSync(dir).flatMap((f) => {
        try {
          return [JSON.parse(readFileSync(join(dir, f), "utf8"))]
        } catch (e) {
          // A journey walked over a damaged graph proves nothing: name the file.
          throw new Error(`.zarg/graph/nodes/${f} could not be read: ${e instanceof Error ? e.message : String(e)}`)
        }
      })
    : []
  return Snapshot.make(nodes)
}
const commitOf = (root: string) => Bun.spawnSync(["git", "rev-parse", "--short", "HEAD"], { cwd: root }).stdout.toString().trim()

/** A journey of the graph, walked in a fresh world: each `proves` step proves one of its scenarios and writes that scenario's evidence. */
// @scenario S-0114
export const journey = (id: string, opts: { readonly tier: Tier; readonly seed?: Readonly<Record<string, string>>; readonly env?: Readonly<Record<string, string>> }, body: (proves: Proves) => void) => {
  const root = evidenceRoot()
  const graph = graphOf(root)
  const skip = process.env.E2E_TIER === "fast" && opts.tier === "full"
  ;(skip ? describe.skip : describe)(id, () => {
    let w: World | undefined
    let term: Term | undefined
    let failed = false
    // @scenario S-0114
    // The full tier's model turns go through a replay proxy: a turn asked before gets its answer again (E2E_REPLAY=off: all live).
    const turns =
      process.env.E2E_TIER === "full" && process.env.E2E_REPLAY !== "off"
        ? replay({ upstream: process.env.E2E_ZARG_ROUTER_URL ?? "http://localhost:11435/api/v1", normalize: (s) => (w === undefined ? s : s.replaceAll(dirname(w.project), "<world>")) })
        : undefined
    if (turns !== undefined) process.env.E2E_ZARG_ROUTER_URL = turns.url
    let disposed = false
    // A failed journey keeps its world to look into, unless E2E_KEEP_FAILED=0 (the harness tests).
    const dispose = (keep: boolean) => {
      if (disposed || w === undefined) return
      disposed = true
      w.dispose(keep && process.env.E2E_KEEP_FAILED !== "0")
    }
    // A step that ends the process (a crash, an exit) has failed: its world goes the same way.
    process.on("exit", () => dispose(true))
    // Quitting can take the exit's own 10 s (a session that will not quit is killed): more than a hook's default.
    afterAll(async () => {
      if (term !== undefined) await term.exit().catch(() => undefined)
      dispose(failed)
      turns?.stop()
    }, 30_000)
    let tagged: Promise<ReadonlyArray<Tag>> | undefined
    // @scenario S-0115
    const proves: Proves = (scenario, fn, o = {}) => {
      const node = graph.nodes.get(scenario)
      if (node?.type !== "gherkin/scenario" || !node.edges.some((e) => e.type === "gherkin/in" && e.to === id)) throw new Error(`${scenario} is not a scenario of ${id}`)
      const timeout = o.timeoutMs ?? (o.model === true ? 300_000 : 120_000)
      let attempts = 0
      // The fast tier has no model turns: a model step is skipped, its scenario left as it was.
      ;(process.env.E2E_TIER === "fast" && o.model === true ? test.skip : test)(
        `${scenario} ${String(node.props.title ?? "")}`,
        async () => {
          const evidenceDir = join(evidenceOut(), EVIDENCE_DIR)
          const started = performance.now()
          clearStale(evidenceDir, scenario)
          let staged: Staged | undefined
          let lastNote = ""
          const attempt = async () => {
            // Media is staged and swapped in with the evidence: a run killed mid-step leaves the last evidence whole.
            const mine = stage(evidenceDir, scenario, String(++attempts))
            if (staged !== undefined) rmSync(staged.dir, { recursive: true, force: true })
            staged = mine
            // A world that cannot start fails the step, with its reason as evidence.
            w ??= world(opts.seed, opts.env)
            // Where this step begins on the session's clock (a terminal opened by the step itself begins at 0).
            const stepAt = term?.elapsed() ?? 0
            if (term !== undefined) mine.attach(frame("the screen before", term.xterm))
            const step: Step = {
              get w() {
                return w!
              },
              get term() {
                return term
              },
              open: async (args, o) => {
                term = await zarg(w!, args, o)
                return term
              },
              cli: (args) => cli(w!, args),
              attach: (c) => {
                if (c.kind === "evidence-terminal/text") lastNote = String(Object.values(c.files)[0] ?? "")
                return mine.attach(c)
              },
              note: (kind, caption, body) => {
                lastNote = body
                return mine.attach(text(caption, body, { fold: kind === "log" }))
              },
            }
            try {
              await fn(step)
            } finally {
              if (term !== undefined) {
                mine.attach(frame("the screen after", term.xterm))
                // The session so far, played from the step: the player fast-forwards, so its screen is whole from the start.
                const played = term.cast()
                mine.attach(cast("the step as it played", played, { startAt: Math.round(stepAt * 10) / 10 }))
                // A gif too, when agg is installed.
                const moving = gif("the step as a gif", played)
                if (moving !== undefined) mine.attach(moving)
              }
            }
          }
          let passed = false
          let flaky = false
          let error: unknown
          const before = turns?.counts()
          for (let i = 0; i < (o.model === true ? 2 : 1) && !passed; i++) {
            // A retry asks the model again: the turns that just failed are never replayed to it.
            turns?.begin(i > 0)
            try {
              const run = attempt()
              // A body past its deadline keeps running: its late end changes nothing.
              run.catch(() => undefined)
              let timer: ReturnType<typeof setTimeout> | undefined
              const late = new Promise<never>((_, reject) => {
                // Each try has the step's whole time: a retry after a slow first try is not left with what remains.
                timer = setTimeout(() => reject(new Error(`timed out after ${timeout} ms`)), timeout)
              })
              await Promise.race([run, late]).finally(() => clearTimeout(timer))
              passed = true
              flaky = i > 0
            } catch (e) {
              error = e
            }
          }
          if (!passed) failed = true
          if (turns !== undefined && before !== undefined) {
            if (passed) await turns.keep()
            else turns.drop()
            const now = turns.counts()
            const replayed = now.replayed - before.replayed
            const asked = now.live - before.live
            if (replayed + asked > 0) staged?.attach(text("model turns", `${replayed} replayed, ${asked} asked the model`))
          }
          // The scenario's own tags, for its code's block hashes (`s:`): code beside them changes nothing, so a proof
          // only goes stale when the tagged code itself does.
          const own = (await (tagged ??= Effect.runPromise(tags(root)))).filter((t) => t.id === scenario)
          const evidence: Evidence = {
            scenario,
            version: scenarioVersion(graph, scenario)!,
            commit: commitOf(root),
            run: RUN,
            journey: id,
            passed,
            flaky,
            at: new Date().toISOString(),
            ms: Math.round(performance.now() - started),
            media: staged?.media() ?? [],
            // @scenario S-0116
            failure: passed ? null : { expected: error instanceof Error ? error.message : String(error), saw: term?.screen() ?? lastNote },
            // The scenario's own tagged blocks (`s:`): code beside them changes nothing, so a proof only goes stale
            // when the tagged code itself does.
            code: codeOf(
              root,
              own.map((t) => t.file),
              own.map((t) => ({ file: t.file, line: t.line })),
            ),
          }
          commitEvidence(evidenceDir, staged, evidence)
          if (!passed) throw error
        },
        // Bun's own timeout only backs up the step's deadline (per try), which writes the evidence first.
        timeout * (o.model === true ? 2 : 1) + 10_000,
      )
    }
    body(proves)
  })
}
