import { BunServices } from "@effect/platform-bun"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Cause, Effect, Layer, Redacted, Schema, Scope as EffectScope, Semaphore, Stream } from "effect"
import { LayoutSchema, Surface } from "@zarg/view"
import { Decisions, layer as decisionsLayer } from "@zarg/decisions"
import { GraphStore, layer as graphLayer } from "@zarg/graph"
import { watchGraph } from "./graph-watch"
import { Config, Env, layer as envLayer, Model, ModelError, redact, Secrets, type SensitiveValue } from "@zarg/model"
import { makeGrants } from "@zarg/plugin/runtime"
import { PluginHost } from "@zarg/plugin/server"
import { openrouter } from "@zarg/provider-openrouter"
import { makeZargRouter } from "@zarg/provider-zarg-router"
import { makeOpenAI } from "@zarg/provider-openai"
import { makeAuthStore } from "@zarg/model"
import { decisionsService, type Question, Rlm, settings } from "@zarg/rlm"
import type { AgentHost, Thread } from "@zarg/agent-host"
import { closeStale } from "./activity"
import { newWork } from "./agenda-wake"
import { makeSessionGate } from "./session-gate"
import { makeWarmup } from "./warmup"
import { whenIdle } from "./when-idle"
import { tags } from "@zarg/audit"
import { type Archive, makeArchive, parseTtl } from "./archive"
import { threadViews } from "./views"
import { notLoaded } from "./not-loaded"
import { outsideReads } from "./outside"
import { makePrompts } from "./prompts"
import { makeInbox, type TopicInput } from "./inbox"
import { findingAnswered, syncFindingTopics, syncPluginTopics, syncUntaggedTopics, untaggedAnswered } from "./plugin-topics"
import { grantAsk, threadOfTopic } from "./grant"
import { makeSurfaces, NAV, navItems } from "./surfaces"
import { makeActions } from "./actions"
import { makeSetup, SETUP_LAYOUT, SETUP_SURFACE } from "./setup"
import { makeLog } from "./log"
import { pluginAgents } from "./plugin-agents"
import { forDriver, makeYolo, PluginControl, pluginHostLayer, trustedAgents, USER_DIR, vaultFrom, ZARG_ROOT } from "./plugins"
import { STUB_MODEL, stubLayer } from "./stub"
import { reasonOf, reconcileGate, type ReconcileSettings, rememberReconcile } from "./phases"
import { checkoutProblem, commitGraph, graphFiles, requestRedo } from "@zarg/reconcile"
import { makePlanner } from "./planner"
import { landedTopic, makeReconcile } from "./reconcile"
import type { ReconcileAnswer } from "./server"
import { makeThreads } from "./threads"
import * as E from "./events"
import type { AgendaItem } from "@zarg/plugin/server"

/**
 * Everything a real core needs for a project: the 2a runtime, the thread log and the threads.
 * With `stub`, every role uses the scripted stub model (see `stubLayer`).
 */
export const liveCore = (root: string, opts: { readonly stub?: boolean } = {}) =>
  Effect.gen(function* () {
    const config = yield* Config.Config
    const roles: Readonly<Record<string, string>> = opts.stub
      ? { ...Object.fromEntries(Object.keys(config.roles).map((r) => [r, STUB_MODEL])), driver: STUB_MODEL, plan: STUB_MODEL, implement: STUB_MODEL }
      : config.roles
    const model = yield* Model.Model
    const env = yield* Env
    const host = yield* PluginHost
    const store = yield* GraphStore
    const decisions = yield* Decisions
    // Refreshed when setup saves a secret: the log's redactor reads it at each write.
    let sensitive = yield* env.sensitive
    const rlmSettings = yield* settings(config.extra.rlm)
    const log = yield* makeLog(join(root, ".zarg", "threads"), (t) => redact(t, [...sensitive, ...managedSensitive]))
    // @scenario S-0123
    // The session gate: a core starts paused — nothing that can reach a model runs until /resume.
    const announceSession = (s: { readonly paused: boolean; readonly reason?: string }) => log.append("main", E.custom("zarg.session", s))
    const session = makeSessionGate({ announce: announceSession })
    // Every core starts paused, stub ones too: the fast-tier e2e is the only proof of the pause behavior.
    yield* announceSession({ paused: true })
    // Agents the last core left running are over: clients replaying the log must not show them as live.
    const stopped = yield* closeStale(log)
    // Agents a restart stopped leave the tree at once (restorable); finished ones after `[agents] ttl`.
    const archives = new Map<string, Archive>()
    const archiveOf = (thread: string) => {
      let a = archives.get(thread)
      if (a === undefined) archives.set(thread, (a = makeArchive(log, thread)))
      return a
    }
    for (const s of stopped) archiveOf(s.threadId).archive(s.ids, "stopped at start")
    const ttl = yield* Effect.try(() => parseTtl((config.extra.agents as { ttl?: unknown } | undefined)?.ttl)).pipe(
      Effect.catch((e) => Effect.andThen(Effect.sync(() => console.error(`zarg-core: ${String((e as Error).message ?? e)}; using 24h`)), Effect.succeed(parseTtl(undefined)))),
    )
    if (ttl !== undefined) yield* Effect.forkDetach(Effect.forever(Effect.andThen(Effect.sync(() => archiveOf("main").sweep(ttl, Date.now())), Effect.sleep("1 minute"))))
    // Grants are the core's own questions: popovers on every client, never in zarg's conversation.
    const prompts = makePrompts(log)
    yield* prompts.closeStale
    // The operator's inbox: a posted topic's answer goes to the plugin that raised it (its `answered` method).
    // zarg's own questions go to the thread that asked (its key names it): it resumes the question or hears the answer
    // as a message. Until the threads exist, answers and replies wait here and go once they do.
    let threadOf: ((id: string) => Thread | undefined) | undefined
    const early: Array<(f: (id: string) => Thread | undefined) => Effect.Effect<void>> = []
    const toZarg = (key: string | undefined, go: (th: NonNullable<Thread["inbox"]>) => Effect.Effect<void>) => {
      const send = (f: (id: string) => Thread | undefined) => Effect.suspend(() => {
        const th = f(threadOfTopic(key))?.inbox
        return th === undefined ? Effect.void : go(th)
      })
      if (threadOf === undefined) {
        early.push(send)
        return Effect.void
      }
      return send(threadOf)
    }
    const inbox = yield* makeInbox({
      log,
      dir: join(root, ".zarg", "inbox"),
      reviewed: (t, entries) => host.invoke(t.from.plugin, "reviewed", { id: t.id, key: t.key, entries }).pipe(
        Effect.map((r) => {
          const result = r as { ok?: unknown; notice?: unknown }
          return { ok: result?.ok === true, notice: typeof result?.notice === "string" ? result.notice : "the review owner refused the submission" }
        }),
      ),
      answered: (t, r): Effect.Effect<void> =>
        t.from.plugin !== "zarg"
          ? Effect.ignore(host.invoke(t.from.plugin, "answered", { id: t.id, ...(t.key !== undefined ? { key: t.key } : {}), ...r }))
          : t.from.agent === "zarg"
            ? toZarg(t.key, (th) => th.answered(t, r))
            : findingAnswered(t, r, (about) => Effect.andThen(Effect.sync(() => reconcile?.findings.clearFor(about)), session.hold(Effect.sync(() => reconcile?.notify())))).pipe(
                Effect.andThen(untaggedAnswered(t, r, (items) => Effect.andThen(Effect.sync(() => requestRedo(root, items)), session.hold(Effect.sync(() => reconcile?.notify()))))),
                Effect.andThen(Effect.suspend(() => syncFindings)),
              ),
      replied: (t, text) => (t.from.plugin === "zarg" && t.from.agent === "zarg" ? toZarg(t.key, (th) => th.replied(t, text)) : Effect.void),
    })
    // Panels, tiles and sheets plugins open; a new core starts with none (the last core's agents are over).
    const surfaces = makeSurfaces(log, "main")
    yield* surfaces.announce

    // Agents may read outside the repository (porting from another project) once the operator allows it.
    const agentGrants = yield* makeGrants({ file: join(USER_DIR, "grants.json"), project: root })
    // /yolo (for every plugin) also lets agents' reads outside the repository through without asking.
    const control = yield* PluginControl
    const yoloControl = control.yolo
    // A child's graph focus must name real nodes.
    const unknownIds = (ids: ReadonlyArray<string>) => Effect.map(store.snapshot, (snap) => ids.filter((id) => !snap.nodes.has(id))).pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>))
    // Plan and implement: the reconcile loop, unless `[reconcile] enabled = false`.
    // The core's own scope: reconcile started later (by /reconcile) closes with the core.
    const scope = yield* Effect.scope
    // Reconcile's findings, as inbox topics (none while reconcile is off).
    // zarg wakes for work it has not seen on its agenda (reconcile's findings, plugins' items); set once main exists.
    let wakeMain: Effect.Effect<void> = Effect.void
    // Built scenarios (not planned, nothing pending for them) with no code tagged to them: the operator can let zarg tag it.
    const syncUntagged = Effect.suspend(() =>
      reconcile === undefined
        ? Effect.void
        : Effect.ignore(
            Effect.gen(function* () {
              const snap = yield* store.snapshot
              const pending = new Set(yield* reconcile!.pendingIds)
              const tagged = new Set((yield* tags(root)).map((t) => t.id))
              const bare = [...snap.nodes.values()].filter((n) => n.type === "gherkin/scenario" && n.props.planned !== true && !pending.has(n.id) && !tagged.has(n.id))
              yield* syncUntaggedTopics(inbox, bare.map((n) => ({ id: n.id, title: String(n.props.title ?? n.id) })))
            }),
          ),
    )
    const syncFindings = Effect.suspend(() => Effect.andThen(Effect.ignore(syncFindingTopics(inbox, reconcile?.findings.list() ?? [], reconcile === undefined ? "reconcile is off" : "the finding cleared")), syncUntagged))
    const startReconcile = (settings: ReconcileSettings) =>
      makeReconcile({
        repo: root,
        settings,
        log,
        sensitive,
        makeRlm: (services, observe) =>
          Rlm.make({ settings: rlmSettings, services, roles, decisions, observe, unknownIds }).pipe(Effect.provideService(Model.Model, model)),
        extra: (name) => (name === "Decisions" ? decisionsService(decisions as never) : undefined),
        // Landing writes graph files: no driver write may land halfway through it.
        withGraphLock: (effect) => host.exclusive(effect),
        pluginHost: pluginsFor(root, env, config, sensitive),
        affected: (before, after) => host.affected(before, after),
        onLanded: (scenarios) => void Effect.runFork(planner.landed(scenarios)),
        onFailed: (scenarios) => void Effect.runFork(planner.failed(scenarios)),
        // What a pass built, in the operator's inbox.
        onResult: (result) =>
          void Effect.runFork(
            Effect.ignore(
              Effect.flatMap(store.snapshot, (snap) => {
                const t = landedTopic(result, (id) => (snap.nodes.get(id)?.props.title as string | undefined))
                return t === undefined ? Effect.void : inbox.post({ plugin: "zarg" }, t)
              }),
            ),
          ),
        // Findings in the operator's inbox: raised when a pass finds them, settled once they clear.
        onPassEnd: () =>
          void Effect.runFork(
            Effect.andThen(
              Effect.andThen(syncFindings, Effect.suspend(() => wakeMain)),
              // The pass is over: its landing no longer waits.
              Effect.forEach(inbox.list().filter((t) => t.from.plugin === "zarg" && t.key === "land-wait" && t.state === "open"), (t) => Effect.ignore(inbox.settle("zarg", t.id, "the pass ended")), { discard: true }),
            ),
          ),
        // @scenario S-0050
        onLandWait: (text) => void Effect.runFork(Effect.ignore(inbox.post({ plugin: "zarg" }, { kind: "report", key: "land-wait", title: text, why: "reconcile", about: [] }))),
        // @scenario S-0123
        // The pickup of an interrupted pass goes through the session gate: held while paused, run in FIFO order on /resume.
        notifyOnCreate: false,
        // A graph write while paused queues the pass start for /resume, in FIFO order.
        notifyGate: (notify) => void Effect.runFork(session.hold(Effect.sync(notify))),
      }).pipe(
        Effect.provideService(EffectScope.Scope, scope),
        Effect.tap((r) => session.hold(Effect.sync(() => r.notify()))),
      )
    // The Planner Agent: Ready plans on the Backlog are applied to the graph, then reconcile implements them.
    const planner = makePlanner({
      invoke: (plugin, method, params) => host.invoke(plugin, method, params),
      calls: (list, hooks) => host.calls(list, hooks) as never,
      snapshot: store.snapshot,
      affected: (before, after) => host.affected(before as never, after as never),
      files: () => graphFiles(root),
      exists: (scenario) => Effect.map(store.snapshot, (s) => s.nodes.has(scenario)).pipe(Effect.orElseSucceed(() => true)),
      commit: (ids, message) => commitGraph(root, ids, message),
      notify: () => void Effect.runFork(session.hold(Effect.sync(() => reconcile?.notify()))),
      reconcileOn: () => reconcile !== undefined,
      // Running plans, and Ready ones (the Planner keeps those a failed pass sent back).
      running: () =>
        Effect.map(
          Effect.all([host.entities.query({ type: "backlog/item", where: { status: "running" } }), host.entities.query({ type: "backlog/item", where: { status: "ready" } })]),
          ([a, b]) => [...a, ...b].map((e) => ({ id: e.id, data: e.data })),
        ),
      redo: (items) => Effect.sync(() => requestRedo(root, items)),
      // Not built yet: what the next pass would take up (reconcile off: nothing is building, so nothing counts as built).
      unreconciled: () => (reconcile === undefined ? Effect.succeed([] as ReadonlyArray<string>) : reconcile.pendingIds),
    })
    const gate = yield* reconcileGate(root, config.extra, roles)
    // stderr: stdout carries the `ready` handshake a starting client waits for.
    if (!gate.on) yield* Effect.sync(() => console.error(`zarg-core: ${gate.reason}`))
    let reconcile = gate.on ? yield* startReconcile(gate.settings) : undefined
    yield* syncFindings
    const agenda = (focus: ReadonlySet<string> | undefined) =>
      Effect.map(host.agenda(focus), (items): ReadonlyArray<AgendaItem> => [...(reconcile?.agenda(focus) ?? []), ...forDriver(items)])
    // zarg, the conversational agent, is a trusted agent plugin: it gets what it needs from the core as a host.
    let warmup: ReturnType<typeof makeWarmup> | undefined
    const agentHost: AgentHost = {
      root,
      roles,
      rlmSettings,
      model,
      decisions,
      plugins: host,
      store,
      log,
      sensitive,
      agenda,
      // zarg's turns wait for the driver's model to be warm — and one that starts (an answer to a durable question
      // on a core that has not resumed yet) warms it here, on demand: the gate holds automatic triggers, not a turn
      // the operator asked for (warmup is set below; read when called). // @scenario S-0098
      modelReady: Effect.suspend(() => {
        if (opts.stub || warmup === undefined) return Effect.succeed(true)
        return warmup.ensure
      }),
      // Turning reconcile on, as /reconcile does (turnOn is defined below; read when called).
      reconcile: { on: () => reconcile !== undefined, turnOn: Effect.suspend(() => turnOn) },
      outsideReads: outsideReads({ grants: agentGrants, userDir: USER_DIR, ask: ((q: Question) => grantAsk(inbox)("agents", q)) as never, yolo: () => yoloControl.on("zarg:agents") }),
      panels: { open: (p) => surfaces.openPanel({ ...p, id: `zarg:${p.name}:zarg`, plugin: "zarg", agent: "zarg" }) },
      // zarg's questions: blocking topics that survive a restart (the answer reaches zarg whenever it comes).
      // @scenario S-0098
      inbox: {
        post: (t) => inbox.raise({ plugin: "zarg", agent: "zarg" }, t, { blocking: true, durable: true }),
        answer: (id, reply, by) => inbox.answer(id, reply, by),
        settle: (id, why) => inbox.settle("zarg", id, why),
        message: (id, by, text) => inbox.message(id, by, text),
        find: (key) => Effect.sync(() => inbox.list().find((t) => t.from.plugin === "zarg" && t.from.agent === "zarg" && t.key === key)),
        open: () => Effect.sync(() => inbox.list().filter((t) => t.from.plugin === "zarg" && t.from.agent === "zarg" && t.state === "open").map((t) => ({ id: t.id, title: t.title, ...(t.key !== undefined ? { key: t.key } : {}) }))),
      },
    }
    const zarg = yield* trustedAgents(ZARG_ROOT).pipe(
      Effect.map((agents) => agents.find((a) => a.name === "zarg")),
      Effect.flatMap((a) => (a === undefined ? Effect.fail("agent-zarg is not installed") : a.start(agentHost))),
      Effect.catchCause((c) => Effect.succeed({ missing: Cause.pretty(c).split("\n")[0] ?? "it failed to start" })),
    )
    // Without zarg the core still serves; say why where the operator (and a log) can see it.
    if (!("makeThread" in zarg)) yield* Effect.sync(() => console.error(`zarg-core: zarg is not loaded: ${zarg.missing}`))
    const makeThread = "makeThread" in zarg ? zarg.makeThread : (id: string, focus: ReadonlyArray<string>) => notLoaded(log, id, focus, zarg.missing)
    const threads = yield* makeThreads({
      makeThread,
      extra: reconcile?.threads ?? [],
      // The operator's stop is for everything: service plugins that run in the background stop too.
      alsoStop: Effect.suspend(() =>
        Effect.forEach(host.manifests.filter((m) => (m.archetype === "service" || m.archetype === "agent") && m.methods.stop !== undefined), (m) => Effect.ignore(host.invoke(m.name, "stop", {})), { discard: true }),
      ),
    })
    // A plugin's grant question is asked on main, like any driver question.
    const main = yield* threads.get("main", [])
    threadOf = (id) => threads.list().find((t) => t.id === id)
    for (const send of early.splice(0)) yield* Effect.forkDetach(send(threadOf))
    // Plugins waiting on their grant load, then clients fetch their commands again.
    // The loaded plugins' nav items, for every client (again whenever more plugins load).
    const announceNav = Effect.suspend(() => log.append("main", E.activitySnapshot("main:nav", { items: navItems(host.manifests) }, NAV)))
    const loadPlugins = Effect.andThen(host.loadWaiting, Effect.andThen(log.append("main", E.custom("zarg.plugins", {})), announceNav))
    const yolo = makeYolo(log, control.yolo, loadPlugins)
    // This core's YOLO state (on with --yolo, off otherwise): a replayed state from an earlier core must not linger.
    yield* yolo.announce
    yield* announceNav
    // A plugin's agenda changed (findings to take up): the driver wakes if it waits on nothing.
    // The backlog's agenda changing (a plan is Ready) wakes the Planner too.
    // The Triage Agent's pass over every journey's stage (when it is loaded).
    const triageTick = Effect.suspend(() => (host.manifests.some((m) => m.name === "triage") ? Effect.ignore(host.invoke("triage", "tick", {})) : Effect.void))
    // The Intent Agent: when the graph changes (a statement, a journey), when the backlog's agenda changes (a plan dropped), and once plugins load.
    // It waits while zarg shapes the requirements (running, or the graph changed in the last two minutes): drafting
    // over a conversation still writing them filed plans for an empty graph (personas and journeys zarg then wrote too).
    let graphChanged = 0
    const zargShaping = () => (main.status() === "running" || Date.now() - graphChanged < 120_000 ? "running" : "idle")
    const intentTick = whenIdle(zargShaping, Effect.suspend(() => (host.manifests.some((m) => m.name === "intent") ? Effect.ignore(host.invoke("intent", "tick", {})) : Effect.void)), 5_000)
    const graphWatch = watchGraph(join(root, ".zarg", "graph"), () => {
      graphChanged = Date.now()
      void Effect.runFork(session.hold(intentTick))
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => graphWatch.close()))
    // The backlog's or rehearse's agenda changing wakes the Triage Agent (a stage's turn, a re-rehearse done).
    // The host's plugin problems in the operator's inbox, whenever an agenda changes (and once plugins load, below).
    const syncPlugins = Effect.ignore(Effect.flatMap(host.agenda(), (items) => syncPluginTopics(inbox, items)))
    // zarg wakes for agenda items it has not seen: a dropped plan or an item settled is no work for it.
    // Without a driver model there is nothing to wake for (setup owns that path): the wake would only error.
    const driverRef = () => roles.driver ?? roles.default
    const fresh = newWork()
    // The agenda wake queues while paused; /resume flushes it in enqueue order.
    wakeMain = Effect.ignore(Effect.flatMap(agenda(undefined), (items) => (driverRef() !== undefined && fresh(items.map((i) => i.id)) ? session.hold(main.wake) : Effect.void)))
    control.setAgendaChanged((plugin) => {
      if (plugin === "host") return void Effect.runFork(syncPlugins) // inbox topics only: no model
      Effect.runFork(session.hold(wakeMain))
      if (plugin === "backlog") Effect.runFork(session.hold(planner.tick))
      if (plugin === "backlog" || plugin === "rehearse") Effect.runFork(session.hold(triageTick))
      if (plugin === "backlog") Effect.runFork(session.hold(intentTick))
    })
    // Plugins' agents show in main's agents pane, each plugin in its own stream.
    // A plugin agent's view is one its manifest declares; a malformed one fails that agent's start.
    const layoutOf = (plugin: string, view: string) => {
      // The core's own view (first-run setup) is served as the pseudo-plugin "core".
      if (plugin === "core") return view === "setup" ? SETUP_LAYOUT : undefined
      const l = host.manifests.find((m) => m.name === plugin)?.views?.find((v) => v.name === view)
      return l === undefined ? undefined : Schema.decodeUnknownSync(LayoutSchema)(l)
    }
    // A plugin's surfaces are the ones its manifest declares (checked at load).
    const surfaceOf = (plugin: string, name: string) => {
      if (plugin === "core") return name === "setup" ? SETUP_SURFACE : undefined
      const list = host.manifests.find((m) => m.name === plugin)?.surfaces
      const raw = Array.isArray(list) ? list.find((x: { name?: unknown } | null) => x?.name === name) : undefined
      return raw === undefined ? undefined : Schema.decodeUnknownSync(Surface)(raw)
    }
    const surfacesOf = (plugin: string) => {
      if (plugin === "core") return [SETUP_SURFACE]
      const list = host.manifests.find((m) => m.name === plugin)?.surfaces
      return Array.isArray(list) ? list.map((x) => Schema.decodeUnknownSync(Surface)(x)) : []
    }
    const agentEvents = pluginAgents(log, "main", layoutOf, surfaceOf, surfaces, prompts, surfacesOf, (refs) => host.entities.many(refs)) as (plugin: string, event: unknown) => void
    control.setAgents(agentEvents)
    // A plugin's inbox calls, as that plugin: it settles and updates only its own topics.
    control.setInbox((plugin, op, args) => {
      const a = args as { topic?: TopicInput; id?: string; why?: string; patch?: Partial<TopicInput> & { message?: string } }
      return op === "ask"
        ? inbox.ask({ plugin }, a.topic!)
        : op === "post"
          ? inbox.post({ plugin }, a.topic!)
          : op === "settle"
            ? inbox.settle(plugin, a.id ?? "", a.why ?? "")
            : op === "list"
              ? Effect.succeed(inbox.list().filter((t) => t.from.plugin === plugin && t.state === "open").map((t) => ({ id: t.id, ...(t.key !== undefined ? { key: t.key } : {}) })))
              : inbox.update(plugin, a.id ?? "", a.patch ?? {})
    }, (plugin) => void Effect.runFork(inbox.stopped(plugin)))
    control.setAsk((q) =>
      grantAsk(inbox)(q.plugin, { question: `Plugin ${q.plugin} wants to ${q.what}.`, options: q.options.map((o) => ({ id: o.id, label: o.label, ...(o.id === "once" ? { recommended: true } : {}) })), allowOther: false, kind: "grant" })
        .pipe(Effect.map((a) => q.options.find((o) => o.id === a.choice)?.id ?? "deny")),
    )
    // Plugins that lack only their load grant: asked about now that main can ask (YOLO loads them without asking).
    // Then the agents pick up where a restart left them: a Ready plan, a journey's stage halfway.
    // The boot wake queues too: /resume is what starts the session, so zarg wakes with its agenda then (the attach
    // ping a client posts is refused while paused and no longer the first-turn trigger).
    yield* Effect.forkDetach(Effect.andThen(loadPlugins, Effect.andThen(syncPlugins, Effect.andThen(session.hold(planner.tick), Effect.andThen(session.hold(planner.sweep), Effect.andThen(session.hold(triageTick), Effect.andThen(session.hold(intentTick), session.hold(wakeMain))))))))
    // First-run setup: providers, then the default model; it opens by itself while the driver has no working model.
    const ctx = yield* Effect.context<Env | import("effect").FileSystem.FileSystem | import("effect").Path.Path>()
    const secrets = yield* Effect.provide(Effect.gen(function* () { return yield* Secrets.Secrets }), Secrets.layer(USER_DIR).pipe(Layer.provide(Layer.succeedContext(ctx))))
    const setup = makeSetup({
      providers,
      authStore,
      env,
      secrets,
      config,
      reloadConfig: Effect.provide(Config.reload(config, { userDir: USER_DIR, projectDir: root }), ctx),
      writeUserConfig: (edit) => Effect.provide(Config.setUserConfig(join(USER_DIR, "config.toml"), edit), ctx),
      restoreUserConfig: (before) => Effect.provide(Config.restoreUserConfig(join(USER_DIR, "config.toml"), before), ctx),
      ensureUserSchema: Effect.sync(() => {
        const file = join(USER_DIR, ".env.schema")
        if (!existsSync(file)) {
          mkdirSync(USER_DIR, { recursive: true })
          writeFileSync(file, "# zarg: your own settings, for every project (values in .env.local beside it)\n# ---\n")
        }
      }),
      model,
      agentEvents,
      secretsChanged: Effect.map(env.sensitive, (s) => void (sensitive = s)),
      paused: () => session.paused(),
      onDefault: Effect.suspend(() => newWarmup(true).ensure),
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => setup.close()))
    if (!opts.stub) yield* Effect.forkDetach(setup.openIfNeeded)
    // @scenario S-0037 S-0039
    // The driver's model warm before zarg's first turn (a cold one is started, shown as an agent); a pick warms the new one.
    const newWarmup = (defaultOnly = false) => makeWarmup({ driver: () => defaultOnly ? config.roles.default : config.roles.driver ?? config.roles.default, model, agentEvents, onFailed: (reason) => setup.failed(reason) })
    warmup = opts.stub ? undefined : newWarmup()
    // /resume (and setup's own verification while the driver has no working model): warm first, then live.
    // The gate's answer is the resume's result: false means the warm failed and the core stays paused.
    // The boot's warmup is what the first turn (started before the resume) already waits on: warm it here,
    // never replace it — a fresh Deferred would leave that turn waiting forever.
    const warmNow = Effect.suspend(() => {
      if (opts.stub) return session.resume(Effect.void)
      if (warmup === undefined) warmup = newWarmup()
      return session.resume(warmup.ensure)
    })

    // @scenario S-0058 @scenario S-0059
    /** `/reconcile`: turn plan and implement on for this session (the config's section and `enabled` are overridden). */
    // One at a time, and never cut short halfway: two presses must not start two reconcilers.
    const turnOnLock = yield* Semaphore.make(1)
    const turnOn = Effect.gen(function* () {
      const forced = reconcile === undefined ? yield* reconcileGate(root, config.extra, roles, { force: true }) : undefined
      if (forced !== undefined && !forced.on) return { on: false, reason: forced.reason } satisfies ReconcileAnswer
      // A checkout no pass can land on (detached HEAD, a rebase in progress): say so rather than promise a pass.
      const problem = yield* checkoutProblem(root).pipe(Effect.orElseSucceed(() => undefined))
      if (problem !== undefined) return { on: false, reason: `no pass can run: ${problem}` } satisfies ReconcileAnswer
      if (reconcile === undefined && forced?.on) {
        // Turned on by hand where the config said nothing: it stays on (enabled = false is kept as written).
        if (config.extra.reconcile === undefined) yield* Effect.sync(() => rememberReconcile(root))
        reconcile = yield* startReconcile(forced.settings)
        yield* syncFindings
        for (const t of reconcile.threads) threads.add(t)
      }
      if (reconcile === undefined) return { on: false, reason: "reconcile could not start" } satisfies ReconcileAnswer
      yield* session.hold(Effect.sync(() => reconcile?.notify()))
      return { on: true, pending: yield* reconcile.pending } satisfies ReconcileAnswer
    }).pipe(
      Effect.catchCause((cause) => Effect.succeed({ on: false, reason: reasonOf(Cause.squash(cause), sensitive) } satisfies ReconcileAnswer)),
      Effect.uninterruptible,
      Semaphore.withPermits(turnOnLock, 1),
    )
    const actions = makeActions({ invoke: (plugin, method, params) => host.invoke(plugin, method, params),
      // The core's own agents (setup) act here, not in a plugin.
      local: { core: (_agent, action, rows, text) => setup.act(action, rows, text) },
      // An action's `opens`, from the layout its view has now: the operator's own gesture opens them.
      opensOf: (view, action) => {
        const layout = threadViews(log, "main").layout(view)
        if (layout === undefined) return undefined
        const leaves = layout.sections.flatMap((x) => (x.kind === "tabs" ? x.tabs : [x]))
        return [...leaves.flatMap((l) => l.actions ?? []), ...(layout.actions ?? [])].find((a) => a.id === action)?.opens
      },
      open: (plugin, list) => agentEvents(plugin, { event: "open", surfaces: list, gesture: true }),
      withdraw: (thread, agent) => {
        const views = threadViews(log, thread)
        const talk = views.data(agent, "talk") as { question?: unknown } | undefined
        if (talk === undefined) return
        const { question: _, ...rest } = talk
        try {
          views.set(agent, "talk", { ...rest, status: "idle" })
        } catch {
          // Best-effort: the agent may have finished between the read and the set; a stale question in its view is harmless.
        }
      },
    })
    // A plugin's slash command calls its method with the words after it; its notice shows.
    const commands = {
      list: () => host.commands(),
      run: (plugin: string, cmd: string, args: ReadonlyArray<string>) => {
        const c = host.commands().find((x) => x.plugin === plugin && x.cmd === cmd)
        if (c === undefined) return Effect.succeed({ notice: `unknown command: ${cmd}` })
        return host.invoke(plugin, c.method, { args }).pipe(
          Effect.map((r) => ({ notice: String((r as { notice?: unknown } | null)?.notice ?? "done") })),
          Effect.catch((e) => Effect.succeed({ notice: e.message })),
        )
      },
    }
    const archive = {
      apply: (thread: string, change: { readonly archive?: ReadonlyArray<string>; readonly restore?: ReadonlyArray<string>; readonly delete?: ReadonlyArray<string> }) =>
        Effect.sync(() => {
          const a = archiveOf(thread)
          a.archive(change.archive ?? [], "archived by you")
          a.restore(change.restore ?? [])
          a.remove(change.delete ?? [])
          const n = (change.archive ?? []).length + (change.restore ?? []).length + (change.delete ?? []).length
          return { notice: change.delete !== undefined ? `deleted ${n}` : change.restore !== undefined ? `restored ${n}` : `archived ${n}` }
        }),
    }
    return { log, threads, driver: roles.driver, turnOn, yolo, actions, commands, prompts, archive, inbox, setup, session: { resume: warmNow, isPaused: Effect.sync(() => session.paused()) } }
  })

/** The project's plugin host options from its environment and config (`[plugins.<name>]` tables). */
const pluginsFor = (
  root: string,
  env: Env["Service"],
  config: Config.ZargConfig,
  sensitive: ReadonlyArray<SensitiveValue>,
  yolo?: boolean,
  models?: { readonly decide: NonNullable<Parameters<typeof pluginHostLayer>[0]["decide"]>; readonly complete: NonNullable<Parameters<typeof pluginHostLayer>[0]["complete"]> },
) => {
  const tables = (config.extra.plugins ?? {}) as Readonly<Record<string, unknown>>
  // [plugins] grant_timeout = <seconds>: a grant question left that long counts as deny (none: it waits until answered).
  const grantTimeout = tables.grant_timeout
  if (grantTimeout !== undefined && (typeof grantTimeout !== "number" || grantTimeout <= 0)) console.error(`zarg-core: [plugins] grant_timeout must be a number of seconds; grants wait until answered`)
  return pluginHostLayer({
    ...(typeof grantTimeout === "number" && grantTimeout > 0 ? { askTimeoutMs: grantTimeout * 1000 } : {}),
    ...(models ?? {}),
    root,
    listed: Object.keys(tables).filter((name) => (tables[name] as { source?: unknown } | undefined)?.source !== undefined),
    pluginConfig: (name) => tables[name] ?? {},
    vault: vaultFrom(env.get),
    redact: (t) => redact(t, sensitive),
    ...(yolo !== undefined ? { yolo } : {}),
  })
}

/** A plugin's completion on its role's model (the role's own, else the default); none at all is a clear failure, never the stub. */
export const completeWith = (roles: Readonly<Record<string, string>>, model: Model.Model["Service"]) =>
  (req: { readonly role: string; readonly messages: ReadonlyArray<unknown>; readonly outputSchema?: unknown; readonly maxTokens?: number; readonly reasoning?: { readonly effort?: string; readonly enabled?: boolean } }) =>
    Effect.gen(function* () {
      const ref = roles[req.role]
      if (ref === undefined) return yield* new ModelError({ kind: "config", message: `no model for role "${req.role}" (set a default with /models)` })
      const events = yield* Stream.runCollect(
        model.stream({ model: ref, messages: req.messages as never, ...(req.outputSchema !== undefined ? { outputSchema: req.outputSchema as Record<string, unknown> } : {}), ...(req.maxTokens !== undefined ? { maxTokens: req.maxTokens } : {}), ...(req.reasoning !== undefined ? { reasoning: req.reasoning } : {}) }),
      )
      return Model.completion(events)
    })

const managedSensitive: Array<SensitiveValue> = []
const managedValues = new Set<string>()
const authStore = makeAuthStore(USER_DIR, value => {
  if (!managedValues.has(value)) {
    managedValues.add(value)
    managedSensitive.push({ name: "PROVIDER_LOGIN", value: Redacted.make(value) })
  }
})
const providers = [makeZargRouter(fetch, authStore), openrouter, makeOpenAI(authStore)]

/** Layers for a project root: env, config, models, decisions, graph and plugins. `stubFile` swaps in the scripted models. */
export const liveLayer = (root: string, stubFile?: string, opts: { readonly yolo?: boolean } = {}) => {
  // Env in any project: the providers' schemas, then the operator's own (~/.config/zarg), then the project's.
  const base = Layer.merge(envLayer(root, { userDir: USER_DIR, schemas: providers.map(p => p.schemaFile) }), BunServices.layer)
  const config = Layer.provideMerge(Config.layer({ userDir: USER_DIR, projectDir: root }), base)
  const decisions =
    stubFile !== undefined
      ? Layer.provideMerge(stubLayer(stubFile), config)
      : Layer.provideMerge(decisionsLayer(), Layer.provideMerge(Model.layer(providers), config))
  const plugins = Layer.unwrap(
    Effect.gen(function* () {
      const env = yield* Env
      const cfg = yield* Config.Config
      const decisions = yield* Decisions
      const model = yield* Model.Model
      // Service plugins reach the decision model and the model roles through the core's own services.
      const roles: Readonly<Record<string, string>> = stubFile !== undefined ? Object.fromEntries(Object.keys(cfg.roles).map((r) => [r, STUB_MODEL])) : cfg.roles
      const complete = completeWith(roles, model)
      return pluginsFor(root, env, cfg, yield* env.sensitive, opts.yolo, { decide: (req) => decisions.decide(req as never), complete })
    }),
  ).pipe(Layer.provide(decisions))
  const graphs = Layer.provideMerge(plugins, graphLayer(join(root, ".zarg", "graph")))
  return Layer.mergeAll(decisions, Layer.provideMerge(graphs, BunServices.layer))
}
