import { describe, expect, test } from "bun:test"
import { BunServices } from "@effect/platform-bun"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { startedNotice } from "../src/run"
import { Effect, Layer } from "effect"
import { layer as graphLayer } from "@zarg/graph"
import { makeGrants, scopesDigest } from "@zarg/plugin/runtime"
import { layer as hostLayer, type LoadedPlugin, PluginHost } from "@zarg/plugin/server"
import { buildPlugin } from "@zarg/plugin-sdk/tools"

const build = async (entry: string, origin: string): Promise<LoadedPlugin> => {
  const r = await buildPlugin(entry)
  if (!r.ok) throw new Error(r.errors.join("\n"))
  return { manifest: r.manifest as never, bundle: r.bundle, origin }
}
const noul = (p: number) => ({ type: "noul", answer: p >= 0.5, probability: p, confidence: 0 })

describe("rehearse as a loaded plugin", () => {
  // @scenario S-0105 S-0106
  test("/rehearse walks gherkin's stories through the host and files what it found with the backlog", async () => {
    const root = mkdtempSync(join(tmpdir(), "zt-rehearse-"))
    mkdirSync(join(root, "intent"))
    const plugins = await Promise.all([
      build(join(import.meta.dir, "../../plugin-gherkin/src/index.ts"), join(import.meta.dir, "../../plugin-gherkin")),
      build(join(import.meta.dir, "../src/index.ts"), join(import.meta.dir, "..")),
      build(join(import.meta.dir, "../../plugin-backlog/src/index.ts"), join(import.meta.dir, "../../plugin-backlog")),
    ])
    const events: Array<{ plugin: string; event: { event: string; id: string; text?: string } }> = []
    const out = await Effect.gen(function* () {
      const grants = yield* makeGrants({ file: join(mkdtempSync(join(tmpdir(), "zt-rehearse-g-")), "grants.json"), project: root })
      // Rehearse asks for more than the graph: the operator grants it once (`zarg plugin grant rehearse`).
      for (const m of [plugins[1]!.manifest, plugins[2]!.manifest]) yield* grants.approveLoad(m.name, scopesDigest(m.scopes, m.optional, (m.pluginDependencies ?? []).map((d) => d.name)))
      const host = hostLayer(plugins, {
        grants,
        vault: () => Effect.succeed(undefined),
        config: () => ({}),
        ask: () => Effect.succeed("deny"),
        yolo: { on: () => false },
        log: () => {},
        redact: (t) => t,
        firstParty: () => true,
        projectRoot: root,
        decide: (req) =>
          Effect.succeed(
            (req as { questions: Record<string, unknown> }).questions.person !== undefined
              ? { person: noul(0.9) }
              : (req as { questions: Record<string, unknown> }).questions.real !== undefined
                ? { real: noul(0.9), route: { type: "choice", choice: "fix", probabilities: { fix: 1 }, confidence: 1 } }
                : { feel: { type: "score", score: 1.0, level: "poor", probabilities: [], confidence: 0 }, fail: noul(0.3), arrive: noul(0.7) },
          ),
        complete: (req) =>
          Effect.succeed({ text: req.outputSchema !== undefined ? JSON.stringify({ findings: [{ kind: "friction", severity: "medium", note: "unclear" }] }) : "Report.", promptTokens: 1, completionTokens: 1 }),
        agents: (plugin, event) => void events.push({ plugin, event: event as never }),
      })
      return yield* Effect.gen(function* () {
        const h = yield* PluginHost
        yield* h.call("gherkin/add-persona", { name: "Visitor", kind: "human", text: "Someone buying from the shop." })
        yield* h.call("gherkin/add-scenario", { title: "Visitor opens the cart", when: "the visitor opens the cart", by: [{ name: "Visitor" }], arrives: { text: "the shop is open" }, then: [{ text: "the cart is shown" }] })
        yield* h.call("gherkin/add-scenario", { title: "Visitor pays", when: "the visitor pays", by: [{ name: "Visitor" }], arrives: { text: "the cart is shown" }, then: [{ text: "the receipt is shown" }] })
        const started = yield* h.invoke("rehearse", "command", { args: [] })
        for (let i = 0; i < 500 && !events.some((e) => e.event.id === "run" && e.event.event === "end"); i++) yield* Effect.sleep(20)
        return { started }
      }).pipe(Effect.provide(Layer.provideMerge(host, graphLayer(join(root, ".zarg/graph")))))
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer), Effect.runPromise)

    expect(out.started).toMatchObject({ notice: expect.stringContaining("started") })
    expect(events.filter((e) => e.plugin !== "rehearse")).toEqual([])
    expect(events.map((e) => e.event.id)).toContain("tester-1")
    expect(events.find((e) => e.event.event === "start" && e.event.id === "tester-1")?.event).toMatchObject({ view: "tester" })
    const review = events.filter((e) => e.event.id === "tester-1" && e.event.event === "set" && (e.event as { section?: string }).section === "review.feedback").at(-1)
    const rows = ((review?.event as { data?: { rows?: ReadonlyArray<{ cells: Record<string, string> }> } } | undefined)?.data?.rows ?? [])
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.cells.now === "open")).toBe(true)
    expect(readdirSync(join(root, ".zarg/feedback")).length).toBe(rows.length)
    const index = JSON.parse(readFileSync(join(root, ".zarg/rehearse/index.json"), "utf8")) as ReadonlyArray<string>
    expect(index).toHaveLength(1)
  }, 30_000)

  test("starting a run outlasts a slow decision model: run and command get a long deadline", async () => {
    const m = (await build(join(import.meta.dir, "../src/index.ts"), join(import.meta.dir, ".."))).manifest as { methods: Record<string, { deadlineMs?: number }> }
    for (const k of ["run", "command"]) expect(m.methods[k]!.deadlineMs ?? 0).toBeGreaterThanOrEqual(5 * 60_000)
  })
})

test("rehearse declares one scenario, the run's, with no action; none of its tables joins the review queue or has actions", async () => {
  const { manifestOf } = await import("@zarg/plugin-sdk/tools")
  const { default: rehearse } = await import("../src")
  const m = manifestOf(rehearse as never)
  expect((m.surfaces ?? []).filter((s) => s.kind === "card")).toEqual([{ kind: "card", name: "run", view: "run", headline: "progress", recent: "testers" }])
  const leaves = (m.views ?? []).flatMap((v) => v.sections.flatMap((s) => (s.kind === "tabs" ? s.tabs : [s])))
  expect(leaves.filter((l) => l.review === true || (l.actions ?? []).length > 0 || l.selectable === true)).toEqual([])
  expect(m.pluginDependencies.map((d) => d.name)).toEqual(["gherkin", "backlog"])
})

// @scenario S-0105
test("the notice a started run gives counts in words (1 story, 3 scenes) and says where to watch it", () => {
  const text = startedNotice({ run: "r-1", stories: 1, scenes: 3, personas: ["A note keeper"] })
  expect(text).toBe("Rehearse run r-1 started: 1 story, 3 scenes, testers: A note keeper. Watch it under rehearse in the agents list.")
})
