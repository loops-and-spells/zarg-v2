import { Cause, Effect, Redacted, Semaphore } from "effect"
import { makeProviderAuth, type AuthAnswer } from "./provider-auth"
import { defineView, type Layout, layoutOf, type Surface } from "@zarg/view"
import { type Config, type Env, type Model, ModelError, type Provider, type Secrets } from "@zarg/model"

/** The core setup sheet hosts two separate workflows: provider connections or model roles. */
const SetupView = defineView("setup", {
  summary: { kind: "text", role: "summary", title: "" },
  models: {
    kind: "table",
    role: "primary",
    title: "Choose a model",
    search: true,
    columns: [{ id: "model", label: "model", filter: "none" }, { id: "about", label: "", filter: "none" }],
    actions: [
      { id: "pick", label: "Choose model", on: "row", default: true },
      { id: "back", label: "Back to roles", key: "b", on: "none" },
    ],
  },
  // @scenario S-0132 S-0133
  roles: {
    kind: "table",
    role: "primary",
    title: "Model roles",
    columns: [{ id: "role", label: "role", filter: "none" }, { id: "model", label: "model", filter: "none" }],
    actions: [
      { id: "role", label: "Choose role", on: "row", default: true },
      { id: "save", label: "✓ Save these roles", key: "s", on: "none" },
    ],
  },
  providers: {
    kind: "table",
    role: "primary",
    title: "Providers",
    columns: [{ id: "provider", label: "provider", filter: "none" }, { id: "state", label: "state", filter: "none" }],
    actions: [{ id: "login", label: "Configure", on: "row", default: true }],
  },
  authentication: {
    kind: "table", role: "primary", title: "Connection method",
    columns: [{ id: "method", label: "method", filter: "none" }, { id: "status", label: "status", filter: "none" }],
    actions: [
      { id: "browser", label: "Sign in with browser", key: "l", on: "none" },
      { id: "auth-manual", label: "Use manual credentials", key: "m", on: "none" },
      { id: "auth-link", label: "Open browser", key: "o", on: "none" },
      { id: "auth-input", label: "Paste redirect URL", key: "p", on: "row", default: true, input: "the complete redirect URL" },
      { id: "auth-cancel", label: "Cancel sign-in", key: "q", on: "none" },
      { id: "auth-logout", label: "Sign out", key: "u", on: "none" },
    ],
  },
  fields: {
    kind: "table",
    role: "primary",
    title: "Connection settings",
    columns: [{ id: "name", label: "setting", filter: "none" }, { id: "about", label: "", filter: "none" }],
    actions: [
      { id: "set", label: "Set", on: "row", default: true, input: "the value" },
      { id: "clear", label: "Clear", key: "d", on: "row" },
      { id: "done", label: "Check and save", key: "c", on: "none" },
      { id: "back", label: "Back to providers", key: "b", on: "none" },
    ],
  },

})
export const SETUP_LAYOUT: Layout = layoutOf(SetupView)
export const SETUP_SURFACE: Surface = { kind: "sheet", name: "setup", view: "setup" }

export interface SetupDeps {
  readonly providers: ReadonlyArray<Provider>
  readonly authStore?: import("@zarg/model").AuthStore
  readonly env: Env["Service"]
  readonly secrets: Secrets.Secrets["Service"]
  /** The live config (reload updates it in place). */
  readonly config: Config.ZargConfig
  readonly reloadConfig: Effect.Effect<void, unknown>
  /** Answers the file as it was (for \`restoreUserConfig\`). */
  readonly writeUserConfig: (edit: Parameters<typeof Config.setUserConfig>[1]) => Effect.Effect<string | undefined, unknown>
  readonly restoreUserConfig: (before: string | undefined) => Effect.Effect<void, unknown>
  /** `~/.config/zarg/.env.schema`, so varlock reads the values login writes beside it. */
  readonly ensureUserSchema: Effect.Effect<void, unknown>
  readonly model: Model.Model["Service"]
  readonly agentEvents: (plugin: string, event: unknown) => void
  /** A secret was saved: the log's redactor learns it. */
  readonly secretsChanged: Effect.Effect<void>
  /** A pair was saved while live: warm the default; false keeps setup open with its failure reason. */
  readonly onDefault?: Effect.Effect<boolean, unknown>
  /** True while the session gate holds (nothing that can reach a model runs until /resume). */
  readonly paused?: () => boolean
}

/** Why a provider does not answer, in the operator's words. */
const why = (e: unknown) => {
  const m = e as { kind?: string; status?: number; message?: string }
  if (m.status === 401 || m.status === 403) return "the key was refused"
  if (m.status === 404) return "check its URL"
  if (m.kind === "transport" || m.kind === "timeout") return "is it running?"
  return String(m.message ?? e).split("\n")[0]!
}
const k = (n: number) => (n >= 1024 ? `${Math.round(n / 1024)}k` : String(n))

/** First-run setup: a provider set up (its values saved, then checked), then the default model; the view is the core's own. */
export const makeSetup = (d: SetupDeps) => {
  const AGENT = "setup"
  let started = false
  let mode: "providers" | "models" = "models"
  let selected: string | undefined
  // @scenario S-0132 S-0133
  // Only explicit roles seed the draft: the config's fallback is not an operator's decision choice.
  let pending: { default?: string | undefined; decisions?: string | undefined } = {}
  let openRole: "default" | "decisions" | undefined
  const own = (role: string) => Object.hasOwn(d.config.roles, role) ? d.config.roles[role] : undefined
  // Why the default model did not start, until another is picked: said at the top of the sheet.
  let failure: string | undefined
  /** A provider's state: not set up, reachable with its models, or why not. */
  const status = (p: Provider) =>
    Effect.gen(function* () {
      if (d.config.providers[p.name] === undefined) return { ok: false as const, text: "◇ not set up" }
      const r = yield* Effect.result(Effect.flatMap(d.model.client(p.name), (c) => c.verify))
      if (r._tag === "Failure") return { ok: false as const, text: `✗ ${why(r.failure)}`, reason: why(r.failure) }
      const models = yield* d.model.list(p.name).pipe(Effect.orElseSucceed(() => []))
      return { ok: true as const, text: `✓ ${p.verificationLabel ?? "reachable"} · ${models.length} model${models.length === 1 ? "" : "s"}`, models }
    })
  const set = (section: string, data: unknown) => d.agentEvents("core", { event: "set", id: AGENT, section, data })
  type State = Effect.Success<ReturnType<typeof status>>
  /** Each provider's last check: a check can take seconds (a host that is down), so only open and done make one. */
  const known = new Map<string, State>()
  const check = (names: ReadonlyArray<string>) =>
    Effect.forEach(d.providers.filter((p) => names.includes(p.name)), (p) => Effect.map(status(p), (s) => void known.set(p.name, s)), { concurrency: "unbounded", discard: true })
  // @scenario S-0026 S-0034
  const render = Effect.gen(function* () {
    const unchecked = d.providers.filter((p) => !known.has(p.name)).map((p) => p.name)
    if (unchecked.length > 0) yield* check(unchecked)
    const states = d.providers.map((p) => ({ p, s: known.get(p.name)! }))
    const ready = states.filter((x) => x.s.ok)
    const providerSummary = selected === undefined
      ? `${ready.length} provider${ready.length === 1 ? "" : "s"} ready\nChoose a provider to manage its connection · /models to assign model roles`
      : `${selected} · ${known.get(selected)?.text ?? "not checked"}\nSet the connection values this provider needs, then c to check and save · Esc back to providers`
    // @scenario S-0039
    const rolesSummary = `${failure !== undefined ? `✗ ${failure}. Choose a role to pick another model.\n\n` : ""}default: ${pending.default ?? "not chosen"} · decisions: ${pending.decisions ?? "not chosen"}\n${openRole !== undefined ? `Choose ${openRole === "default" ? "the default model" : "the decision model"} · Esc back to roles` : pending.default === undefined || pending.decisions === undefined ? "Choose both roles to enable Save" : "Review both choices, then s to save"}${d.paused?.() === true ? " · warming waits for /resume" : ""}${ready.length === 0 ? "\nNo providers ready. Use /providers to configure a connection first." : ""}`
    set("summary", { markdown: mode === "providers" ? providerSummary : rolesSummary })
    // @scenario S-0132 S-0133
    set("roles", {
      hidden: mode !== "models" || openRole !== undefined,
      rows: (["default", "decisions"] as const).map((role, i) => ({ id: role, cells: { role: `${i + 1} · ${role}`, model: `${pending[role] ?? "not chosen"}${pending[role] !== own(role === "decisions" ? "decision" : role) ? " ⚠ pending" : ""}` } })),
      actions: pending.default !== undefined && pending.decisions !== undefined && openRole === undefined ? ["role", "save"] : ["role"],
    })
    set("providers", { hidden: mode !== "providers" || selected !== undefined, rows: states.map(({ p, s }) => ({ id: p.name, cells: { provider: p.name, state: s.text } })) })
    const sel = d.providers.find((p) => p.name === selected)
    const fields = sel === undefined ? [] : yield* d.env.fields(sel.envKeys).pipe(Effect.orElseSucceed(() => []))
    const rows = yield* Effect.forEach(fields, (f) =>
      Effect.map(d.env.lookup(f.name), (v) => ({
        id: f.name,
        // @scenario S-0029
        cells: { name: f.name, about: `${f.description ?? ""}${f.required ? " (required)" : ""}${v === undefined ? "" : f.sensitive ? " · set" : ""}${f.errors.length > 0 ? ` · ✗ ${f.errors[0]}` : ""}`.trim() },
        ...(f.sensitive ? { secret: true } : v !== undefined && !Redacted.isRedacted(v) ? { text: v } : {}),
      })),
    )
    // @scenario S-0139 S-0140 S-0141
    const login = sel ? auth?.status(sel.name) : undefined
    const record = sel?.auth && d.authStore ? yield* Effect.tryPromise(() => d.authStore!.read(sel.name)).pipe(Effect.orElseSucceed(() => undefined)) : undefined
    set("authentication", {
      hidden: mode !== "providers" || !sel?.auth || !auth,
      rows: sel?.auth ? [{ id: "callback", secret: true, cells: { method: sel.auth.label, status: login?.message || (record?.mode === "browser" ? "Browser login saved" : record?.mode === "off" ? "Signed out" : "Manual credentials") } }] : [],
      actions: login?.pending ? ["auth-link", "auth-input", "auth-cancel"] : ["browser", "auth-manual", ...(record?.mode === "browser" ? ["auth-logout"] : [])],
    })
    set("fields", { hidden: mode !== "providers" || sel === undefined || login?.pending === true || record?.mode === "browser", rows })
    set("models", { hidden: mode !== "models" || openRole === undefined, actions: openRole === undefined ? [] : ["pick", "back"], rows: ready.flatMap(({ p, s }) => (s.ok ? s.models.map((m) => ({ id: `${p.name}:${m.id}`, cells: { model: `${p.name}:${m.id}`, about: [m.contextLength > 0 ? k(m.contextLength) : "", ...m.capabilities].filter((x) => x !== "").join(" · ") } })) : [])) })
  })
  // @scenario S-0139 S-0140 S-0141
  const auth = d.authStore ? makeProviderAuth(d.authStore, p => Effect.runPromise(Effect.gen(function* () {
    yield* d.ensureUserSchema
    const before = yield* d.writeUserConfig({ provider: { name: p.name, settings: { ...p.settings, ...Object.fromEntries(Object.entries(d.config.providers[p.name] ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string")) } } })
    yield* d.reloadConfig.pipe(Effect.catch(e => Effect.andThen(d.restoreUserConfig(before), Effect.fail(e))))
    if (d.model.reconnect) yield* d.model.reconnect
  })), () => {
    if (selected && !auth?.status(selected).pending) known.delete(selected)
    Effect.runFork(render.pipe(Effect.ignore))
  }) : undefined
  // @scenario S-0084 S-0030 S-0086 S-0087
  const open = (at: "providers" | "models" = "models") =>
    Effect.gen(function* () {
      if (selected) auth?.cancel(selected)
      mode = at
      pending = { default: own("default"), decisions: own("decision") }
      openRole = undefined
      selected = undefined
      yield* check(d.providers.map((p) => p.name))
      if (!started) {
        started = true
        d.agentEvents("core", { event: "start", id: AGENT, title: "setup", task: "Manage provider connections or model roles", view: "setup" })
      }
      yield* render
      d.agentEvents("core", { event: "open", surfaces: [{ surface: "setup", agent: AGENT, focus: true }], gesture: true })
    }).pipe(Effect.catchCause((c) => Effect.sync(() => console.error(`zarg-core: setup could not open: ${String(Cause.squash(c))}`))))
  // @scenario S-0084 S-0030 S-0085
  /** Setup is needed while the driver has no model, or its provider does not answer. */
  const needed = Effect.gen(function* () {
    const ref = d.config.roles.driver
    if (ref === undefined) return true
    const provider = ref.slice(0, ref.indexOf(":"))
    const r = yield* Effect.result(Effect.flatMap(d.model.client(provider), (c) => c.verify))
    return r._tag === "Failure"
  })
  // One action at a time: a check pressed right after a save waits for the save (encrypting a secret takes a while).
  const lock = Effect.runSync(Semaphore.make(1))
  const act = (action: string, rows: ReadonlyArray<string>, text: string | undefined): Effect.Effect<AuthAnswer> =>
    Effect.gen(function* () {
      if (action === "open") {
        yield* open()
        return { notice: "" }
      }
      // @scenario S-0139 S-0140 S-0141
      if (action === "browser" || action.startsWith("auth-")) {
        const p = d.providers.find(p => p.name === selected)
        if (!p?.auth || !auth || mode !== "providers") return { notice: "Choose a provider first" }
        if (action === "browser") {
          const settings: Record<string, Config.ConfigValue> = { ...d.config.providers[p.name] }
          for (const [key, ref] of Object.entries(p.settings)) {
            if (settings[key] !== undefined) continue
            const match = /^\\$\\{([A-Z_0-9]+)(?::-)?\\}$/.exec(ref)
            settings[key] = match ? (yield* d.env.lookup(match[1]!)) ?? "" : ref
          }
          return yield* Effect.tryPromise(() => auth.start(p, settings))
        }
        if (action === "auth-link") return auth.link(p.name)
        if (action === "auth-input") return auth.input(p.name, text ?? "")
        if (action === "auth-cancel") auth.cancel(p.name)
        if (action === "auth-logout") yield* Effect.tryPromise(() => auth.logout(p.name))
        if (action === "auth-manual") yield* Effect.tryPromise(() => auth.manual(p.name))
        if (d.model.reconnect) yield* d.model.reconnect
        known.delete(p.name)
        yield* render
        return { notice: action === "auth-logout" ? "Signed out of zarg; other applications are unchanged" : action === "auth-manual" ? "Manual credentials selected; check and save to connect" : "Sign-in cancelled" }
      }
      // @scenario S-0026
      if (action === "login") {
        if (selected) auth?.cancel(selected)
        mode = "providers"
        selected = rows[0]
        openRole = undefined
        yield* render
        return { notice: selected === undefined ? "pick a provider" : `${selected}: set its values, then c to check and save` }
      }
      // @scenario S-0027
      if (action === "set") {
        const name = rows[0]
        if (name === undefined || text === undefined || text === "") return { notice: "nothing to save" }
        const [field] = yield* d.env.fields([name])
        yield* d.ensureUserSchema
        yield* field?.sensitive === true ? d.secrets.set(name, Redacted.make(text)) : d.secrets.setPlain(name, text)
        yield* d.secretsChanged
        yield* render
        // @scenario S-0029
        // A value its schema's type refuses: the field says why (the value stays, to be typed again).
        const [after] = yield* d.env.fields([name])
        if (after !== undefined && after.errors.length > 0) return { notice: `${name}: ${after.errors[0]}` }
        // A project whose own .env.schema sets this variable keeps its value: say so, never fail quietly.
        const now = yield* d.env.lookup(name)
        const inEffect = now === undefined ? undefined : Redacted.isRedacted(now) ? Redacted.value(now) : now
        return { notice: inEffect !== undefined && inEffect !== text ? `${name} saved, but this project's own .env.schema sets it: its value wins here` : `${name} saved` }
      }
      // @scenario S-0032
      if (action === "clear") {
        const name = rows[0]
        if (name === undefined) return { notice: "pick a setting" }
        yield* d.secrets.remove(name)
        yield* d.secretsChanged
        yield* render
        return { notice: `${name} cleared` }
      }
      // @scenario S-0027 S-0028
      if (action === "done") {
        const p = d.providers.find((x) => x.name === selected)
        if (p === undefined) return { notice: "pick a provider first" }
        // A section the config cannot load would stop every project: it goes back, and the reason is the notice.
        const before = yield* d.writeUserConfig({ provider: { name: p.name, settings: p.settings } })
        yield* d.reloadConfig.pipe(Effect.catch((e) => Effect.andThen(Effect.andThen(d.restoreUserConfig(before), Effect.ignore(d.reloadConfig)), Effect.fail(e))))
        if (d.model.reconnect !== undefined) yield* d.model.reconnect
        yield* check([p.name])
        const s = known.get(p.name)!
        if (s.ok) selected = undefined
        yield* render
        return { notice: s.ok ? `${p.name}: reachable, ${s.models.length} model${s.models.length === 1 ? "" : "s"}` : `${p.name}: ${s.text.replace(/^[✗◇] /, "")}` }
      }
      // @scenario S-0132 S-0086 S-0026
      if (action === "back" || action === "cancel") {
        if (selected) auth?.cancel(selected)
        selected = undefined
        if (action === "cancel") pending = { default: own("default"), decisions: own("decision") }
        openRole = undefined
        yield* render
        return { notice: mode === "providers" ? "provider connections · /models to assign model roles" : action === "cancel" ? "model choices discarded" : "review both roles, then s to save" }
      }
      // @scenario S-0132 S-0133
      if (action === "role") {
        const role = rows[0]
        if (role !== "default" && role !== "decisions") return { notice: "pick a role" }
        mode = "models"
        openRole = role
        selected = undefined
        yield* render
        return { notice: `choose ${role === "default" ? "the default model" : "the decision model"}` }
      }
      // @scenario S-0035 S-0133
      if (action === "pick") {
        const ref = rows[0]
        if (ref === undefined || openRole === undefined) return { notice: "pick a role, then a model" }
        const [provider, ...rest] = ref.split(":")
        const st = known.get(provider ?? "")
        const m = st?.ok === true ? st.models.find((x) => x.id === rest.join(":")) : undefined
        if (m === undefined) return { notice: `${ref} is not listed by a reachable provider` }
        // @scenario S-0036
        if (!m.supportsTools && !m.capabilities.includes("tools")) return { notice: `${ref} cannot fill a role: it has no tool calls, and every agent works through them` }
        const role = openRole
        pending[role] = ref
        openRole = undefined
        yield* render
        return { notice: `${role}: ${ref} pending — choose both roles, then s to save` }
      }
      // @scenario S-0132 S-0085
      if (action === "save") {
        if (mode !== "models") return { notice: "use /models to save model roles" }
        if (pending.default === undefined || pending.decisions === undefined) return { notice: `both roles are needed: ${pending.default === undefined ? "default" : "decisions"} is not chosen` }
        const before = yield* d.writeUserConfig({ default: pending.default, decision: pending.decisions })
        yield* d.reloadConfig.pipe(Effect.catch((e) => Effect.andThen(Effect.andThen(d.restoreUserConfig(before), Effect.ignore(d.reloadConfig)), Effect.fail(e))))
        failure = undefined
        openRole = undefined
        yield* render
        // @scenario S-0126
        // Paused saves never warm or resume inference, including the first provider setup.
        if (d.onDefault !== undefined && d.paused?.() !== true) {
          const warm = yield* Effect.result(d.onDefault)
          if (warm._tag === "Failure" || !warm.success) {
            failure ??= warm._tag === "Failure" ? why(warm.failure) : "the default model did not start"
            yield* render
            return { notice: failure }
          }
        }
        d.agentEvents("core", { event: "close", surface: "setup", id: AGENT })
        return { notice: `roles saved: default ${pending.default} · decisions ${pending.decisions}${d.paused?.() === true ? " · warming waits for /resume" : ""}` }
      }
      return { notice: `setup has no action ${action}` }
    }).pipe(Semaphore.withPermits(lock, 1), Effect.catch((e: unknown) => Effect.succeed({ notice: e instanceof ModelError ? why(e) : String((e as { message?: unknown })?.message ?? e) })))
  // @scenario S-0084
  /** Open only while setup is needed (a client joining a core that started earlier). */
  const openIfNeeded = Effect.flatMap(needed, (n) => (n ? open("providers") : Effect.void))
  // @scenario S-0039
  /** The default model did not start: setup reopens on the roles, saying why. */
  const failed = (reason: string) => Effect.andThen(Effect.sync(() => void (failure = reason)), open())
  return { needed, open, openIfNeeded, act, failed, close: () => auth?.close() }
}
