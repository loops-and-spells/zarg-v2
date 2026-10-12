import { expect } from "bun:test"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { answerLoads, command, fakeProvider, fakeRouter, journey, PROBE, type Term, termOf } from "../src"

// A provider on the OpenRouter wire, with a key made up for this run: never a real one.
const KEY = `sk-or-e2e-${crypto.randomUUID()}`
const provider = fakeProvider({ key: KEY, models: ["e2e/one", "e2e/two", "e2e/decision"], noTools: ["e2e/two"] })

/** Sets the highlighted connection setting to `value` (its old value cleared). */
const setValue = async (t: Term, value: string) => {
  t.press("enter")
  await t.waitFor("⏎ save", 5_000)
  t.type("\x7f".repeat(60))
  t.type(value)
  t.press("enter")
  await t.waitGone("⏎ save", 5_000)
}

/** A real row click scopes the list to this role; picks return to review. */
const chooseRole = async (t: Term, role: "default" | "decisions") => {
  await t.click(role === "default" ? "1 · default" : "2 · decisions")
  await t.waitFor(role === "default" ? "Choose the default model" : "Choose the decision model", 10_000)
  await t.waitFor("Choose a model", 10_000)
}

// Notes the probe plugin may read (once it asks), and a file it never declared.
const SEED = { "notes/a.md": "alpha\n", "notes/b.md": "beta\n", "notes/c.md": "gamma\n", "secrets.txt": "hidden\n" }

journey("J-0002", { tier: "fast", seed: SEED }, (proves) => {
  proves("S-0084", async (s) => {
    const t = await s.open()
    // First run, no model: the Setup sheet, every provider and whether it answers.
    await t.waitFor("not set up", 30_000)
    expect(t.screen()).toContain("providers ready")
    expect(t.screen()).toContain("Providers")
    expect(t.screen()).not.toContain("Model roles")
    expect(t.screen()).not.toContain("Choose a model")
    expect(t.screen()).not.toContain("✓ Save these roles")
  })

  proves("S-0069", async (s) => {
    const t = termOf(s.term, "S-0069")
    // Over the Setup sheet, the grant question of a plugin that reaches past the graph.
    await t.waitFor("wants to load", 10_000)
    expect(t.screen()).toMatch(/Plugin backlog wants to load/)
    // zarg's own plugins that only touch the graph started approved: they never ask.
    const agenda = (await s.cli(["agenda"])).json as ReadonlyArray<{ readonly id: string }>
    const grants = agenda.map((a) => a.id).filter((id) => id.startsWith("plugin-grant:"))
    s.note("buffer", "zarg agenda (the grants asked for)", grants.join("\n"))
    expect(grants).toContain("plugin-grant:backlog")
    for (const own of ["gherkin", "evidence-terminal", "evidence-screen"]) expect(grants).not.toContain(`plugin-grant:${own}`)
    // Not now, for each question, then the Setup sheet closes: wait until neither shows, and the screen has settled.
    const until = Date.now() + 30_000
    for (let quiet = 0; quiet < 3 && Date.now() < until; ) {
      await Bun.sleep(400)
      const screen = t.screen()
      if (screen.includes("Not now")) {
        quiet = 0
        await t.choose("Not now")
      } else if (screen.includes("esc closes")) {
        quiet = 0
        // An answered question gives the bar its keys first; Esc until the sheet is gone.
        t.press("esc")
      } else quiet++
    }
    expect(t.screen()).not.toContain("Not now")
    expect(t.screen()).not.toContain("esc closes")
    await t.waitFor("Nothing needs you", 10_000)
  })

  proves("S-0067", async (s) => {
    const t = termOf(s.term, "S-0067")
    await command(t, "/yolo on")
    await t.waitFor(/·\s*YOLO\s*·/, 10_000)
    // The status line says so, and the notice ("YOLO is on…") shows whole on its own line above it.
    expect(t.screen().split("\n").at(-1)).toMatch(/·\s*YOLO\s*·/)
    expect(t.screen()).toMatch(/·\s+YOLO is on/)
  })

  proves("S-0070", async (s) => {
    const t = termOf(s.term, "S-0070")
    await command(t, "/yolo off")
    await t.waitGone(/·\s*YOLO\s*·/, 10_000)
    // The plugins the operator never approved ask again.
    await t.waitFor("wants to load", 15_000)
    const asked = await answerLoads(t)
    s.note("buffer", "plugins that asked again", asked.join("\n"))
    // None of them was ever approved (S-0069 said Not now to each).
    expect(asked.length).toBeGreaterThan(0)
  })

  proves("S-0086", async (s) => {
    const t = termOf(s.term, "S-0086")
    await command(t, "/providers")
    await t.waitFor("providers ready", 10_000)
    expect(t.screen()).toContain("Providers")
    expect(t.screen()).not.toContain("Model roles")
    // Provider rows take the keys immediately. Esc goes settings → providers → closed.
    t.press("enter")
    await t.waitFor("Connection settings", 10_000)
    t.press("esc")
    await t.waitGone("Connection settings", 10_000)
    await t.waitFor("Providers", 10_000)
    t.press("esc")
    await t.waitGone("esc closes", 10_000)
    await command(t, "/providers")
    await t.waitFor("providers ready", 10_000)
  })

  proves("S-0026", async (s) => {
    const t = termOf(s.term, "S-0026")
    // The standalone providers list has the keys; openrouter is one row down.
    await Bun.sleep(200)
    for (let k = 0; k < 4 && !/┃ openrouter/.test(t.screen()); k++) {
      t.press("down")
      await Bun.sleep(150)
    }
    t.press("enter")
    await t.waitFor("OPENROUTER_API_KEY", 10_000)
    expect(t.screen()).toContain("OPENROUTER_URL")
    // Connection settings replace the providers list, with fields focused; only dots show.
    await Bun.sleep(300)
    t.press("enter")
    await t.waitFor("⏎ save", 5_000)
    // (A wrong one: S-0028 is its refusal.)
    t.type("sk-or-e2e-wrong")
    await t.waitFor("•••••••••••••••", 5_000)
    expect(t.screen()).not.toContain("sk-or-e2e-wrong")
    t.press("enter")
    await t.waitGone("⏎ save", 5_000)
    // Saved, in the operator's own settings.
    const local = join(s.w.userDir, ".env.local")
    const until = Date.now() + 10_000
    while (Date.now() < until && !(existsSync(local) && /^OPENROUTER_API_KEY=/m.test(readFileSync(local, "utf8")))) await Bun.sleep(100)
    expect(readFileSync(local, "utf8")).toMatch(/^OPENROUTER_API_KEY=/m)
  })

  proves("S-0029", async (s) => {
    const t = termOf(s.term, "S-0029")
    // The URL's schema type is a URL: a value that is none is refused in its field, with the schema's words.
    t.press("down")
    await t.waitFor("┃ OPENROUTER_URL", 5_000)
    await setValue(t, "not a url")
    await t.waitFor("✗", 10_000)
    s.note("buffer", "screen", t.screen())
    expect(t.screen()).toMatch(/OPENROUTER_URL[^\n]*✗/)
    // The settings stay listed to fill in.
    expect(t.screen()).toMatch(/Connection settings [\s\S]*OPENROUTER_API_KEY/)
  })

  proves("S-0028", async (s) => {
    const t = termOf(s.term, "S-0028")
    t.press("down")
    await t.waitFor("┃ OPENROUTER_URL", 5_000)
    await setValue(t, provider.url)
    t.press("c")
    await t.waitFor("✗ the key was refused", 15_000)
    // The settings stay listed to fix.
    expect(t.screen()).toMatch(/Connection settings [\s\S]*OPENROUTER_URL/)
  })

  proves("S-0027", async (s) => {
    const t = termOf(s.term, "S-0027")
    t.press("up")
    await t.waitFor("┃ OPENROUTER_API_KEY", 5_000)
    await setValue(t, KEY)
    t.press("c")
    await t.waitFor("✓ reachable · 3 models", 15_000)
    await t.waitFor("1 provider ready", 10_000)
    await t.waitGone("the key was refused", 10_000)
    await t.waitGone("Connection settings", 10_000)
    expect(t.screen()).toContain("Providers")
    expect(t.screen()).not.toContain("Model roles")
    // The key is kept outside the project, and never as it was typed.
    const local = join(s.w.userDir, ".env.local")
    expect(existsSync(local)).toBe(true)
    expect(readFileSync(local, "utf8")).not.toContain(KEY)
    const inProject = Bun.spawnSync(["grep", "-rl", "--exclude-dir=.git", KEY, s.w.project]).stdout.toString()
    expect(inProject).toBe("")
    s.note("buffer", "~/.config/zarg/.env.local (the key's line, encrypted; its ciphertext cut)", readFileSync(local, "utf8").split("\n").filter((l) => l.startsWith("OPENROUTER_API_KEY")).join("\n").replace(/(varlock\("local:)[^"]*/, "$1…"))
  })

  proves("S-0034", async (s) => {
    const t = termOf(s.term, "S-0034")
    await command(t, "/models")
    await t.waitFor("Model roles", 10_000)
    t.press("enter")
    await t.waitFor("Choose a model", 10_000)
    await t.waitFor("openrouter:e2e/one", 10_000)
    // The scoped list shows every answering provider's models.
    for (let k = 0; k < 6 && !/[┃▍] ?openrouter:e2e\/two/.test(t.screen()); k++) {
      t.press("down")
      await Bun.sleep(200)
    }
    await t.waitFor("openrouter:e2e/two", 5_000)
  })

  proves("S-0036", async (s) => {
    const t = termOf(s.term, "S-0036")
    // The scoped default list: e2e/two has no tools, so the list stays after refusal.
    for (let k = 0; k < 4 && !/[┃▍] ?openrouter:e2e\/two/.test(t.screen()); k++) {
      t.press("down")
      await Bun.sleep(200)
    }
    t.press("enter")
    await t.waitFor("cannot fill a role: it has no tool calls", 10_000)
    s.note("buffer", "screen", t.screen())
    expect(t.screen()).toContain("openrouter:e2e/one")
  })

  proves("S-0035", async (s) => {
    const t = termOf(s.term, "S-0035")
    for (let k = 0; k < 4 && !/[┃▍] ?openrouter:e2e\/one/.test(t.screen()); k++) {
      t.press("up")
      await Bun.sleep(200)
    }
    t.press("enter")
    await t.waitFor("default: openrouter:e2e/one pending", 10_000)
    await t.waitGone("Choose a model", 10_000)
    await t.waitFor("Model roles", 10_000)
    const config = join(s.w.userDir, "config.toml")
    expect(readFileSync(config, "utf8")).not.toMatch(/default\s*=/)
    expect(t.screen()).toContain("Model roles")
    await chooseRole(t, "decisions")
    // The default ref also appears in the summary, so pick the focused model row with Enter.
    t.press("enter")
    await t.waitGone("Choose a model", 10_000)
    await t.click("✓ Save these roles")
    // Only the explicit pair Save writes the default in the operator's own config.
    const until = Date.now() + 10_000
    while (Date.now() < until && !(existsSync(config) && /openrouter:e2e\/one/.test(readFileSync(config, "utf8")))) await Bun.sleep(100)
    s.note("buffer", "~/.config/zarg/config.toml", readFileSync(config, "utf8"))
    expect(readFileSync(config, "utf8")).toMatch(/default\s*=\s*"openrouter:e2e\/one"/)
  })

  proves("S-0085", async (s) => {
    const t = termOf(s.term, "S-0085")
    // The successful, explicit Save closes the sheet; no pick dismissed it.
    await t.waitGone("esc closes", 15_000)
    expect(t.screen()).not.toContain("Model roles")
  })

  proves("S-0087", async (s) => {
    const t = termOf(s.term, "S-0087")
    await command(t, "/models")
    await t.waitFor("Model roles", 10_000)
    await t.waitFor("decisions: openrouter:e2e/one", 10_000)
    expect(t.screen()).toContain("default: openrouter:e2e/one")
    expect(t.screen()).not.toContain("Providers")
    expect(t.screen()).not.toContain("Connection settings")
    t.press("esc")
    await t.waitGone("Model roles", 10_000)
  })

  proves("S-0133", async (s) => {
    const t = termOf(s.term, "S-0133")
    await command(t, "/models")
    await t.waitFor("Model roles", 10_000)
    await chooseRole(t, "decisions")
    // Both roles refuse a no-tools model.
    await t.click("openrouter:e2e/two")
    await t.waitFor("has no tool calls", 10_000)
    await t.click("openrouter:e2e/decision")
    await t.waitGone("Choose a model", 10_000)
    expect(t.screen()).toContain("decisions: openrouter:e2e/decision")
    expect(t.screen()).toContain("default: openrouter:e2e/one")
    expect(Bun.TOML.parse(readFileSync(join(s.w.userDir, "config.toml"), "utf8"))).toMatchObject({ roles: { default: "openrouter:e2e/one", decision: "openrouter:e2e/one" } })
  })

  proves("S-0132", async (s) => {
    const t = termOf(s.term, "S-0132")
    await t.click("✓ Save these roles")
    await t.waitGone("Model roles", 10_000)
    const config = readFileSync(join(s.w.userDir, "config.toml"), "utf8")
    expect(Bun.TOML.parse(config)).toMatchObject({ roles: { default: "openrouter:e2e/one", decision: "openrouter:e2e/decision" } })
    s.note("buffer", "the explicitly saved roles pair", config)
    expect(t.screen()).not.toContain("esc closes")
  })

  proves("S-0088", async (s) => {
    const t = termOf(s.term, "S-0088")
    const running = await s.cli(["core", "status"])
    s.note("buffer", "zarg core status (in the session)", running.out)
    expect(running.json).toMatchObject({ running: true, mode: "child" })
    expect(await t.exit()).toBe(0)
    const after = await s.cli(["core", "status"])
    s.note("buffer", "zarg core status (after quitting)", after.out)
    expect(after.json).toEqual({ running: false })
  })

  proves("S-0030", async (s) => {
    // The driver's provider stops answering; the next start opens Setup again.
    provider.stop()
    const t = await s.open()
    // The default is set, yet no provider answers: Setup is back.
    await t.waitFor("0 providers ready", 30_000)
    expect(t.screen()).toContain("Providers")
    expect(t.screen()).not.toContain("Model roles")
  })

  proves("S-0090", async (s) => {
    const second = await s.cli([])
    s.note("buffer", "zarg (a second session)", second.err)
    expect(second.code).not.toBe(0)
    expect(second.err).toContain("zarg --attach")
  })

  proves("S-0091", async (s) => {
    const first = termOf(s.term, "S-0091")
    const joined = await s.open(["--attach"])
    await joined.waitFor("providers ready", 30_000)
    // One core for both.
    expect((await s.cli(["core", "status"])).json).toMatchObject({ running: true, mode: "child" })
    await joined.exit()
    // The first session is still the core's.
    expect((await s.cli(["core", "status"])).json).toMatchObject({ running: true })
    await first.exit()
  })

  proves("S-0089", async (s) => {
    const t = await s.open()
    await t.waitFor("providers ready", 30_000)
    const left = (await s.cli(["core", "status"])).json as { readonly pid: number }
    // The session is gone, its core still holds the project: paused, so it cannot notice and quit.
    process.kill(left.pid, "SIGSTOP")
    await t.kill()
    const next = await s.open([], { keepCore: true })
    await next.waitFor("providers ready", 30_000)
    const now = (await s.cli(["core", "status"])).json as { readonly pid: number }
    s.note("buffer", "zarg core status (the core replaced)", `left behind: ${left.pid}\nnow: ${now.pid}`)
    expect(now.pid).not.toBe(left.pid)
    let gone = false
    try {
      process.kill(left.pid, 0)
    } catch {
      gone = true
    }
    if (!gone) process.kill(left.pid, "SIGKILL")
    expect(gone).toBe(true)
  })

  proves("S-0060", async (s) => {
    // A third-party plugin, built and published with an install script.
    const built = await s.cli(["plugin", "build", PROBE])
    expect(built.code).toBe(0)
    const dist = join(PROBE, "dist")
    const marker = join(s.w.home, "install-script-ran")
    writeFileSync(join(dist, "package.json"), JSON.stringify({ name: "probe", scripts: { postinstall: `touch ${marker}`, preinstall: `touch ${marker}` } }))
    const added = await s.cli(["plugin", "add", dist])
    s.note("buffer", "zarg plugin add", added.out + added.err)
    expect(added.json).toMatchObject({ installed: "probe" })
    expect(existsSync(marker)).toBe(false)
    // It waits for the operator: listed in the project, never yet approved.
    writeFileSync(join(s.w.project, ".zarg", "config.toml"), `[plugins.probe]\nsource = ${JSON.stringify(dist)}\n`)
    expect(String((added.json as { next: string }).next)).toContain("approve it")
  })

  proves("S-0061", async (s) => {
    if (s.term !== undefined) await s.term.exit()
    const t = await s.open()
    const asked = await answerLoads(t, "probe")
    s.note("buffer", "plugins that asked to load", asked.join("\n"))
    expect(asked).toContain("probe")
    const grants = JSON.parse(readFileSync(join(s.w.userDir, "grants.json"), "utf8"))
    expect(grants[s.w.project]?.probe?.digests?.length).toBe(1)
    // Only what it declared: no extra grant yet; and no other plugin approved on the way.
    expect(grants[s.w.project]?.probe?.extra).toBeUndefined()
    expect(Object.keys(grants[s.w.project]).sort()).toEqual(["evidence-screen", "evidence-terminal", "gherkin", "probe"])
    // The Setup sheet (no provider answers) gives the keys back on Esc.
    t.press("esc")
    await t.waitGone("esc closes", 10_000)
  })

  proves("S-0062", async (s) => {
    const t = termOf(s.term, "S-0062")
    await command(t, "/peek a")
    await t.waitFor("Plugin probe wants to read", 15_000)
    expect(t.screen()).toMatch(/notes\/a\.md/)
    expect(t.screen()).toMatch(/Always\s+Deny/)
  })

  proves("S-0063", async (s) => {
    const t = termOf(s.term, "S-0063")
    await t.choose("Allow")
    await t.waitFor("note: alpha", 10_000)
  })

  proves("S-0064", async (s) => {
    const t = termOf(s.term, "S-0064")
    await command(t, "/peek b")
    await t.waitFor(/Plugin probe wants to read[\s\S]*b\.md/, 15_000)
    await t.choose("Always")
    await t.waitFor("note: beta", 10_000)
    const extra = JSON.parse(readFileSync(join(s.w.userDir, "grants.json"), "utf8"))[s.w.project]?.probe?.extra
    s.note("buffer", "grants.json (probe's saved grants)", JSON.stringify(extra, null, 2))
    expect(extra).toEqual([{ kind: "fs-read", glob: join(s.w.project, "notes", "b.md") }])
  })

  proves("S-0065", async (s) => {
    const t = termOf(s.term, "S-0065")
    await command(t, "/peek c")
    await t.waitFor(/Plugin probe wants to read[\s\S]*c\.md/, 15_000)
    await t.choose("Deny")
    await t.waitFor("refused: denied", 10_000)
    expect(t.screen()).not.toContain("gamma")
  })

  proves("S-0066", async (s) => {
    const t = termOf(s.term, "S-0066")
    await command(t, "/escape")
    await t.waitFor("undeclared", 10_000)
    expect(t.screen()).not.toContain("hidden")
    expect(t.screen()).not.toContain("wants to read")
  })

  proves("S-0068", async (s) => {
    const t = termOf(s.term, "S-0068")
    for (let i = 0; i < 3; i++) {
      await command(t, "/spin")
      await Bun.sleep(1_500)
    }
    // The inbox says it stopped, and why.
    await t.waitFor("Plugin probe was disabled after 3 restarts", 15_000)
  })

  proves("S-0032", async (s) => {
    const t = termOf(s.term, "S-0032")
    // /providers focuses its root list, then the key's field and d clear it.
    await command(t, "/providers")
    await t.waitFor("Providers", 10_000)
    await Bun.sleep(200)
    for (let k = 0; k < 4 && !/┃ openrouter/.test(t.screen()); k++) {
      t.press("down")
      await Bun.sleep(150)
    }
    t.press("enter")
    await t.waitFor("OPENROUTER_API_KEY", 10_000)
    await Bun.sleep(300)
    for (let k = 0; k < 4 && !/┃ OPENROUTER_API_KEY/.test(t.screen()); k++) {
      t.press("up")
      await Bun.sleep(150)
    }
    t.press("d")
    await t.waitFor("OPENROUTER_API_KEY cleared", 10_000)
    s.note("buffer", "screen", t.screen())
    // The stored key is deleted from the operator's own settings.
    expect(readFileSync(join(s.w.userDir, ".env.local"), "utf8")).not.toMatch(/^OPENROUTER_API_KEY=/m)
  })
})

// The driver's model on a zarg-router stand-in: cold at first, so zarg warms it before its first turn.
const routerConfig = (url: string, model: string) => `[providers.zarg-router]\nbase_url = ${JSON.stringify(url)}\n\n[roles]\ndefault = "zarg-router:${model}"\n`
const warming = fakeRouter({
  model: "e2e-cold",
  warmMs: 10_000,
  cells: ['const a = yield* Inquire.ask({ question: "Who uses the tally first?", options: [{ id: "me", label: "Me", recommended: true }, { id: "family", label: "My family" }] })\nyield* Rlm.done({ value: `You: ${a.choice}` })'],
})
journey("J-0002", { tier: "fast", seed: { ".zarg/config.toml": routerConfig(warming.url, "e2e-cold") } }, (proves) => {
  proves("S-0037", async (s) => {
    const t = await s.open()
    await answerLoads(t)
    // Every core starts paused: /resume starts it, and the warm-up runs on the resume.
    await command(t, "/resume")
    // The warm-up shows while it runs: an agent, with how long it has taken.
    await t.waitFor(/warmup/, 15_000)
    s.note("buffer", "warming", t.screen())
    const log = () => readFileSync(join(s.w.project, ".zarg/threads/main.jsonl"), "utf8")
    expect(log()).toMatch(/warming zarg-router:e2e-cold · \d+s/)
    const until = Date.now() + 20_000
    while (Date.now() < until && warming.state() !== "running") await Bun.sleep(200)
    expect(warming.state()).toBe("running")
  })

  proves("S-0038", async (s) => {
    const t = termOf(s.term, "S-0038")
    // zarg's first turn, once warm: its question with options.
    await t.waitFor("Who uses the tally first?", 30_000)
    s.note("buffer", "the first question", t.screen())
    expect(warming.coldTurns()).toBe(0)
  })
})

// A model that fails to start: setup says why and lists the models to pick another.
const failing = fakeRouter({ model: "e2e-bad", warmMs: 500, failWarm: "out of memory", cells: [] })
journey("J-0002", { tier: "fast", seed: { ".zarg/config.toml": routerConfig(failing.url, "e2e-bad") } }, (proves) => {
  proves("S-0039", async (s) => {
    const t = await s.open()
    await answerLoads(t)
    // Every core starts paused: /resume is what warms (and fails) the model.
    await command(t, "/resume")
    await t.waitFor("zarg-router:e2e-bad did not start", 20_000)
    s.note("buffer", "setup, saying why", t.screen())
    expect(t.screen()).toContain("out of memory")
    expect(t.screen()).toContain("Model roles")
    expect(t.screen()).not.toContain("Choose a model")
  })
})

// The paused start, on a router whose warm path is observable: state() says cold/running, coldTurns() counts pre-warm turns.
const resumed = fakeRouter({ model: "e2e-glm", cells: ['yield* Rlm.done({ value: "ok" })'] })
journey("J-0002", { tier: "fast", seed: { ".zarg/config.toml": routerConfig(resumed.url, "e2e-glm") } }, (proves) => {
  proves("S-0123", async (s) => {
    const t = await s.open()
    await answerLoads(t)
    // The session starts paused: the banner names /resume and /models, and no warm call reached the router.
    await t.waitFor("zarg is paused", 30_000)
    expect(resumed.state()).toBe("cold")
    s.note("buffer", "screen at start (paused banner)", t.screen())
  })

  proves("S-0124", async (s) => {
    const t = termOf(s.term, "S-0124")
    await command(t, "/resume")
    await t.waitGone("zarg is paused", 15_000)
    // The default model warms before the first turn: the router is running and no turn was served cold.
    await t.waitFor("zarg is resumed", 15_000)
    expect(resumed.state()).toBe("running")
    expect(resumed.coldTurns()).toBe(0)
  })
})

// A fresh world, still paused: a plain message meets the gate.
const refused = fakeRouter({ model: "e2e-glm", cells: ['yield* Rlm.done({ value: "ok" })'] })
journey("J-0002", { tier: "fast", seed: { ".zarg/config.toml": routerConfig(refused.url, "e2e-glm") } }, (proves) => {
  proves("S-0125", async (s) => {
    const t = await s.open()
    await answerLoads(t)
    await t.waitFor("zarg is paused", 30_000)
    t.type("do the thing")
    await t.waitFor("do the thing", 5_000)
    t.press("enter")
    await Bun.sleep(1_000)
    // The draft stays, the banner explains, nothing ran.
    expect(t.screen()).toContain("do the thing")
    expect(t.screen()).toContain("zarg is paused")
    expect(refused.state()).toBe("cold")
    s.note("buffer", "screen after the refused message", t.screen())
  })
})

// A pick while paused takes (the summary says the default) but warms nothing: setup's paused guard.
const picking = fakeRouter({ model: "e2e-glm", cells: ['yield* Rlm.done({ value: "ok" })'] })
journey("J-0002", { tier: "fast", seed: { ".zarg/config.toml": routerConfig(picking.url, "e2e-glm") } }, (proves) => {
  proves("S-0126", async (s) => {
    const t = await s.open()
    await answerLoads(t)
    await t.waitFor("zarg is paused", 30_000)
    await command(t, "/models")
    await t.waitFor("Model roles", 10_000)
    await chooseRole(t, "default")
    t.press("enter")
    await t.waitGone("Choose a model", 10_000)
    await chooseRole(t, "decisions")
    t.press("enter")
    await t.waitGone("Choose a model", 10_000)
    await t.click("✓ Save these roles")
    await t.waitFor("roles saved:", 10_000)
    await Bun.sleep(1_000)
    expect(picking.state()).toBe("cold")
    s.note("buffer", "screen after the pick", t.screen())
  })
})

// No default yet: real row clicks choose pending roles without warming or closing the sheet.
const clicking = fakeRouter({ model: "e2e-glm", warmMs: 2_000, cells: ['yield* Rlm.done({ value: "ok" })'] })
const providerOnly = (url: string) => `[providers.zarg-router]\nbase_url = ${JSON.stringify(url)}\n`
journey("J-0002", { tier: "fast", seed: { ".zarg/config.toml": providerOnly(clicking.url) } }, (proves) => {
  proves("S-0127", async (s) => {
    const t = await s.open()
    await answerLoads(t)
    await command(t, "/models")
    await t.waitFor("Model roles", 10_000)
    await chooseRole(t, "default")
    // A real mouse event on the model row: the click path, not ⏎.
    await t.click("zarg-router:e2e-glm")
    await t.waitFor(/default: zarg-router:e2e-glm pending/, 10_000)
    await t.waitGone("Choose a model", 10_000)
    await t.waitFor("Model roles", 10_000)
    expect(t.screen()).not.toContain("✓ Save these roles")
    await Bun.sleep(1_000)
    expect(clicking.state()).toBe("cold")
    s.note("buffer", "screen after the click", t.screen())
  })

  proves("S-0128", async (s) => {
    const t = termOf(s.term, "S-0128")
    await command(t, "/models")
    await t.waitFor("Model roles", 10_000)
    await chooseRole(t, "default")
    // Esc in the scoped list returns to review without dismissing or saving.
    t.press("esc")
    await t.waitGone("Choose a model", 10_000)
    await t.waitFor("Model roles", 10_000)
    expect(t.screen()).toContain("esc closes")
    await chooseRole(t, "default")
    // Every section's title line carries its hint (the sheet clips a long hint at its edge, so the search
    // hint is asserted by the prefix that always shows).
    expect(t.screen()).toContain("⏎ on a row")
    expect(t.screen()).toContain("type to searc")
    s.note("buffer", "the setup sheet's hints", t.screen())
  })
})

