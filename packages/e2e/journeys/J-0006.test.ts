import { afterAll, expect } from "bun:test"
import { scenarioVersion } from "@zarg/audit/version"
import { Snapshot } from "@zarg/graph/pure"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { answerLoads, command, openNav, say, journey, liveModel, PROBE, quit, resume, termOf, type Term, type World } from "../src"

/** The inbox's topics as the core keeps them (one file each). */
const topics = (w: World) =>
  readdirSync(join(w.project, ".zarg", "inbox"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(w.project, ".zarg", "inbox", f), "utf8")) as { id: string; title: string; state: string; blocking: boolean; durable?: boolean; from: { plugin: string }; answer?: { id?: string; text?: string }; snoozed?: unknown })
const topic = (w: World, title: string) => topics(w).find((t) => t.title === title)
/** Leaves the message bar: the inbox has the keys. */
const toInbox = async (t: Term) => {
  t.press("esc")
  await t.waitFor("1-9 answer", 5_000)
}
/** The inbox's open rows, top to bottom, by title. */
const rows = (t: Term) => t.screen().split("\n").filter((l) => /[◆◇·]\s+probe\s/.test(l))
/** Moves the inbox's cursor to the row titled `title`. */
const highlight = async (t: Term, title: string) => {
  for (let k = 0; k < 8 && !new RegExp(`▍.*${title}`).test(t.screen()); k++) {
    t.press("down")
    await Bun.sleep(150)
  }
  for (let k = 0; k < 8 && !new RegExp(`▍.*${title}`).test(t.screen()); k++) {
    t.press("up")
    await Bun.sleep(150)
  }
  expect(t.screen()).toMatch(new RegExp(`▍.*${title}`))
}

journey("J-0006", { tier: "fast" }, (proves) => {
  proves("S-0092", async (s) => {
    // A third-party plugin that asks the operator through the inbox, installed and approved.
    expect((await s.cli(["plugin", "build", PROBE])).code).toBe(0)
    expect((await s.cli(["plugin", "add", join(PROBE, "dist")])).code).toBe(0)
    mkdirSync(join(s.w.project, ".zarg"), { recursive: true })
    writeFileSync(join(s.w.project, ".zarg", "config.toml"), `[plugins.probe]\nsource = ${JSON.stringify(join(PROBE, "dist"))}\n`)
    const t = await s.open()
    await answerLoads(t, "probe")
    t.press("esc")
    await t.waitGone("esc closes", 10_000)
    // Three checks it posts, then a question it waits on.
    for (const c of ["a", "b", "c"]) {
      await command(t, `/check ${c}`)
      await t.waitFor(`Check ${c}`, 10_000)
    }
    await command(t, "/block")
    await toInbox(t)
    await t.waitFor("Probe waits for a go", 10_000)
    const open = rows(t)
    s.note("buffer", "the inbox's rows", open.join("\n"))
    expect(open[0]).toContain("Probe waits for a go")
    expect(open.slice(1).every((l) => l.includes("Check"))).toBe(true)
  })

  proves("S-0093", async (s) => {
    const t = termOf(s.term, "S-0093")
    await highlight(t, "Probe waits for a go")
    t.press("1")
    await t.waitGone("Probe waits for a go", 10_000)
    // The plugin that asked had waited on it: it says what it heard.
    await t.waitFor("Gate: go", 10_000)
    expect(topic(s.w, "Probe waits for a go")).toMatchObject({ state: "answered", answer: { id: "go" } })
  })

  proves("S-0094", async (s) => {
    const t = termOf(s.term, "S-0094")
    await highlight(t, "Check a")
    // Open it, pick Drop, then t: a reason to send with it.
    t.press("enter")
    await Bun.sleep(300)
    t.press("down")
    await Bun.sleep(200)
    t.press("t")
    await Bun.sleep(200)
    t.type("too old")
    await t.waitFor("too old", 5_000)
    t.press("enter")
    await t.waitFor("Heard a: drop (too old)", 10_000)
    expect(topic(s.w, "Check a")).toMatchObject({ state: "answered", answer: { id: "drop", text: "too old" } })
  })

  proves("S-0095", async (s) => {
    const t = termOf(s.term, "S-0095")
    for (const c of ["Check b", "Check c"]) {
      await highlight(t, c)
      t.press("space")
      await Bun.sleep(200)
    }
    await t.waitFor("2 marked", 5_000)
    // One answer for both: Keep.
    t.press("1")
    await t.waitFor("Heard b: keep", 10_000)
    await t.waitFor("Heard c: keep", 10_000)
    for (const c of ["Check b", "Check c"]) expect(topic(s.w, c)).toMatchObject({ state: "answered", answer: { id: "keep" } })
  })

  proves("S-0096", async (s) => {
    const t = termOf(s.term, "S-0096")
    const before = rows(t)
    s.note("buffer", "the inbox's rows before", before.join("\n"))
    expect(before[0]).toContain("Gate: go")
    await highlight(t, "Gate: go")
    t.press("z")
    // It waits at the end now.
    const until = Date.now() + 10_000
    while (Date.now() < until && !rows(t).at(-1)?.includes("Gate: go")) await Bun.sleep(100)
    s.note("buffer", "the inbox's rows after", rows(t).join("\n"))
    expect(rows(t).at(-1)).toContain("Gate: go")
    expect(topic(s.w, "Gate: go")?.snoozed).toBeDefined()
  })

  proves("S-0097", async (s) => {
    const t = termOf(s.term, "S-0097")
    await command(t, "/block")
    await toInbox(t)
    await t.waitFor("Probe waits for a go", 10_000)
    await highlight(t, "Probe waits for a go")
    t.press("z")
    await Bun.sleep(1_000)
    expect(rows(t)[0]).toContain("Probe waits for a go")
    const open = topics(s.w).find((x) => x.title === "Probe waits for a go" && x.state === "open")
    expect(open?.snoozed).toBeUndefined()
    // Answered, so the probe stops waiting before the session ends.
    t.press("1")
    await t.waitGone("Probe waits for a go", 10_000)
  })

  proves(
    "S-0098",
    async (s) => {
      liveModel(s.w)
      await quit(s.term)
      let t = await s.open()
      await answerLoads(t, "probe")
      // Every core starts paused: the message reaches zarg once the session is live.
      await resume(t)
      await say(t, "I want to build a todo app. Ask me one question about who it is for.")
      // zarg's question, kept in the inbox.
      const until = Date.now() + 240_000
      let asked: ReturnType<typeof topics>[number] | undefined
      while (Date.now() < until && (asked = topics(s.w).find((x) => x.from.plugin === "zarg" && x.state === "open" && x.durable === true)) === undefined) await Bun.sleep(1_000)
      expect(asked).toBeDefined()
      s.note("buffer", "zarg's question", asked!.title)
      // The core restarts: quit and start again.
      await t.exit()
      t = await s.open()
      await answerLoads(t, "probe")
      await t.waitFor(asked!.title.slice(0, 30), 30_000)
      expect(topics(s.w).find((x) => x.id === asked!.id)?.state).toBe("open")
    },
    { model: true },
  )
})

/** Real inbox/backlog/triage on a loopback scripted provider, with no external inference. */
let reviewTurns = 0
const reviewModel = Bun.serve({
  hostname: "127.0.0.1", port: 0,
  fetch: async req => {
    const path = new URL(req.url).pathname
    if (path === "/api/v1/models") return Response.json({ data: [{ id: "inbox-review-test", name: "inbox-review-test", state: "running", context_length: 32768, supported_parameters: ["tools", "tool_choice"] }] })
    if (path === "/admin/warm") return Response.json({ ok: true })
    if (path !== "/api/v1/chat/completions") return new Response("not found", { status: 404 })
    reviewTurns++
    const body = await req.json() as { messages: Array<{ content: unknown }> }
    const prompt = body.messages.map(m => String(m.content)).join("\n")
    const content = prompt.includes("Revise only the supplied feedback")
      ? JSON.stringify({ note: "Concrete revision: show the denial reason beside the finding." })
      : prompt.includes("Fold them into small plans") ? JSON.stringify({ groups: [{ title: "Keep the reason visible", steps: ["Show the reason beside the finding."], scenarios: ["S-0001"] }] })
      : prompt.includes("You refine a product") ? JSON.stringify({ changes: [{ tool: "edit-scenario", params: { id: "S-0001", title: "Operator reviews a finding with a visible reason" } }], answers: ["F-00000001"], summary: "Keep the reason visible." }) : undefined
    const delta = content === undefined
      ? { role: "assistant", tool_calls: [{ index: 0, id: "review-done", type: "function", function: { name: "exec", arguments: JSON.stringify({ code: 'return yield* Rlm.done({ value: "Noted." })' }) } }] }
      : { role: "assistant", content }
    return new Response([
      { choices: [{ index: 0, delta, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: content === undefined ? "tool_calls" : "stop" }] },
      "[DONE]",
    ].map(x => "data: " + (typeof x === "string" ? x : JSON.stringify(x)) + "\n\n").join(""), { headers: { "content-type": "text/event-stream" } })
  },
})
afterAll(() => reviewModel.stop(true))
const reviewTopic = (w: World) => {
  const files = readdirSync(join(w.project, ".zarg/inbox")).filter(f => f.endsWith(".json"))
  return files.map(f => JSON.parse(readFileSync(join(w.project, ".zarg/inbox", f), "utf8"))).find(t => t.key === "ask:Inbox review fixture") as import("@zarg/client").Topic | undefined
}
const waitReview = async (test: () => boolean) => {
  const end = Date.now() + 15000
  while (!test()) { if (Date.now() >= end) throw new Error("timed out waiting for inbox review state"); await Bun.sleep(50) }
}
const enterReviewInbox = async (t: Term) => {
  for (let i = 0; i < 4; i++) { t.press("esc"); await Bun.sleep(250) }
  t.press("alt+v")
  await t.waitFor("Status: Needs review", 10000)
}
journey("J-0006", { tier: "fast", seed: { ".zarg/config.toml": `[roles]\ndefault = "zarg-router:inbox-review-test"\ndecision = "zarg-router:inbox-review-test"\n[providers.zarg-router]\nbase_url = "http://127.0.0.1:${reviewModel.port}/api/v1"\n[reconcile]\nenabled = false\n[plugins.triage]\nworkers = 1\n` } }, proves => {
  proves("S-0137", async s => {
    for (const [tool, params] of [
      ["add-persona", { name: "Operator", kind: "human", text: "The operator." }],
      ["add-state", { text: "the inbox is open", entry: true }],
      ["add-scenario", { title: "Operator reviews a finding", when: "the operator reviews a finding", by: [{ id: "P-0001" }], arrives: { id: "ST-0001" }, then: [{ text: "the finding is reviewed" }] }],
    ] as const) expect((await s.cli(["tool", "call", "gherkin/" + tool, JSON.stringify(params)])).code).toBe(0)
    const nodes = join(s.w.project, ".zarg/graph/nodes")
    const version = scenarioVersion(Snapshot.make(readdirSync(nodes).map(f => JSON.parse(readFileSync(join(nodes, f), "utf8")))), "S-0001")!
    mkdirSync(join(s.w.project, ".zarg/feedback"), { recursive: true })
    for (const [i, severity] of ["high", "medium", "low"].entries()) {
      const id = "F-0000000" + (i + 1)
      writeFileSync(join(s.w.project, ".zarg/feedback", id + ".json"), JSON.stringify({ id, ref: "gherkin/scenario:S-0001@" + version, journeys: ["Inbox review fixture"], persona: "Operator", kind: ["gap", "friction", "feature"][i], severity, note: ["High finding needs planning.", "Medium finding can be dismissed.", "Refine target needs concrete wording."][i], from: { agent: "rehearse", run: "r-review" }, triage: { on: true, why: "ask: operator decides", by: "agent" }, count: 1, created: i + 1 }))
    }
    const t = await s.open(["--yolo"])
    await t.waitFor("Plugin backlog wants to load", 15000)
    await t.choose("Allow all 4 of zarg\'s own", "right", "Plugin backlog wants to load")
    await t.waitFor("Inbox review fixture", 15000)
    await enterReviewInbox(t)
    t.press("s"); await t.waitFor("Newest first")
    t.press("f"); t.type("no matching topic"); t.press("enter")
    await t.waitFor("No matching topics")
    t.press("0"); await t.waitFor("Priority first")
    t.press("f"); t.type("Inbox review fixture"); t.press("enter")
    await t.waitFor("Inbox review fixture")
    s.note("buffer", "filtered inbox overview", t.screen())
    t.press("enter"); await t.waitFor("c Comment")
  })
  proves("S-0134", async s => {
    let t = termOf(s.term, "S-0134")
    t.press("c"); t.paste("Keep the operator’s reason visible.")
    await t.waitFor("reason visible.")
    t.press("enter")
    await waitReview(() => reviewTopic(s.w)?.reviewDraft?.revision === 1)
    await t.waitGone("Saving…")
    t.press("a")
    await t.waitFor("1 accept")
    await waitReview(() => reviewTopic(s.w)?.reviewDraft?.entries[0]?.decision === "accept")
    expect(reviewTopic(s.w)?.reviewDraft?.entries[0]?.comment).toBe("Keep the operator’s reason visible.")
    await t.exit()
    t = await s.open(["--yolo"]); await enterReviewInbox(t)
    t.press("f"); t.type("Inbox review fixture"); t.press("enter"); t.press("enter")
    await t.waitFor("1 accept"); await t.waitFor("hidden draft")
    expect(reviewTopic(s.w)?.reviewDraft?.entries[0]?.decision).toBe("accept")
  })
  proves("S-0138", async s => {
    const t = termOf(s.term, "S-0138")
    t.press("s"); await t.waitFor("Newest first")
    t.press("f"); t.type("Refine target"); t.press("enter")
    await t.waitFor("1 / 3 findings")
    t.press("c"); t.type("Show the denial reason beside this finding."); t.press("enter")
    await t.waitGone("Saving…"); await Bun.sleep(150)
    t.press("r"); await t.waitFor("1 refine"); await t.waitGone("Saving…")
    expect(reviewTopic(s.w)?.reviewDraft?.entries.find(e => e.decision === "refine")?.comment).toContain("denial reason")
    t.press("0"); await t.waitFor("Medium finding")
    t.press("x"); await t.waitFor("1 reject"); await t.waitGone("Saving…")
    await waitReview(() => reviewTopic(s.w)?.reviewDraft?.entries.length === 3)
    s.note("buffer", "whole draft including hidden choices", t.screen())
  })
  proves("S-0135", async s => {
    const t = termOf(s.term, "S-0135")
    expect(reviewTurns).toBe(0)
    t.press("enter")
    await waitReview(() => reviewTopic(s.w)?.review?.some(e => e.status === "refining") === true)
    expect(reviewTopic(s.w)?.review?.map(e => e.status)).toEqual(["accepted", "rejected", "refining"])
    await waitReview(() => reviewTopic(s.w)?.reviewDraft?.entries.length === 0)
    expect(reviewTurns).toBe(0)
    s.note("buffer", "paused submission queues work without inference", JSON.stringify(reviewTopic(s.w), null, 2))
  })
  proves("S-0136", async s => {
    const t = termOf(s.term, "S-0136")
    await command(t, "/resume")
    await waitReview(() => reviewTopic(s.w)?.review?.some(e => e.note.startsWith("Concrete revision:")) === true)
    for (let i = 0; i < 3; i++) { t.press("esc"); await Bun.sleep(250) }
    t.press("alt+v"); t.press("0")
    t.press("f"); t.type("Inbox review fixture"); t.press("enter"); t.press("enter")
    await t.waitFor("Concrete revision:")
    t.press("down")
    await t.waitFor("Your comment:")
    const entries = reviewTopic(s.w)!.review!
    expect(entries.map(e => e.status)).toEqual(["accepted", "rejected", "pending"])
    expect(entries[2]?.history[0]?.comment).toBe("Show the denial reason beside this finding.")
    expect(reviewTurns).toBeGreaterThan(0)
    s.note("buffer", "only the revised finding returns with its comment", t.screen())
  })
  proves("S-0110", async s => {
    const dir = join(s.w.project, ".zarg/backlog")
    await waitReview(() => existsSync(dir) && readdirSync(dir).some(f => f.endsWith(".json")))
    const plans = readdirSync(dir).filter(f => f.endsWith(".json")).map(f => JSON.parse(readFileSync(join(dir, f), "utf8")))
    expect(plans).toHaveLength(1)
    expect(plans[0]).toMatchObject({ status: "backlog", feedback: ["F-00000001"] })
    const scenario = JSON.parse(readFileSync(join(s.w.project, ".zarg/graph/nodes/S-0001.json"), "utf8"))
    expect(scenario.props.title).toBe("Operator reviews a finding")
    const t = termOf(s.term, "S-0110")
    await openNav(t, "Backlog")
    await t.waitFor("B-01 S-0001", 10000)
    s.note("buffer", "accepted finding becomes a Backlog plan, not a code change", JSON.stringify(plans, null, 2))
  })
})
