# Provider browser login

Status: implemented and fixture-verified on the provider-browser-login branch. See the implementation plan and `.superpowers/provider-browser-login-review.md` for verification, rulings, and limitations. Real account authorization is operator-driven and has not been exercised by the automated tests.

## Intent and agreed behavior

The operator can connect OpenAI using their ChatGPT account, or authorize zarg-router in a browser, instead of having to find and paste a key. Manual credentials remain available in `/providers`. Model-role selection remains exclusively in `/models`.

The operator approved independent, zarg-owned sign-ins: the same account may be used in Pi, but zarg never reads or changes Pi's credentials. Local logout removes zarg's login, not Pi's. Provider-wide revocation remains outside that promise.

This is a provider-authentication feature, not only a new button: it includes credential persistence and refresh, asynchronous interaction, and an OpenAI model adapter. It merits a written design and implementation plan. No new visual language or separate web application is needed.

## Builder decisions

These are implementation recommendations, not additional choices attributed to the operator.

- **Ruling: use Pi's current OpenAI provider library, not its legacy Codex provider — it already supports ChatGPT and API-key authentication together — cost if wrong: upstream compatibility or dependency weight requires a different adapter before shipping.** Import the focused OpenAI factory from `@earendil-works/pi-ai`, not the Pi application or the all-provider registry. Verify the published dependency exposes the inspected API before selecting it; do not silently replace it with the older Codex-only flow.
- **Ruling: put auth interaction and credential ownership in the trusted host — provider code supplies the protocol, while the host controls storage and UI — cost if wrong: provider-specific UI work leaks into the core.** Keep the contract small; do not create a general plugin login platform beyond what these providers need.
- **Ruling: retain one explicitly selected authentication method per provider — there is no silent switch from ChatGPT to a billable API key — cost if wrong: operators who need simultaneous connections will need a later named-connections feature.** An inactive manually supplied key may remain stored, but is not used as fallback. Switching methods must be explicit and identified in the connection status.
- **Ruling: reuse the router's PKCE protocol, not its Pi extension wrapper — its extension hardcodes localhost and lacks the host lifecycle we need — cost if wrong: router protocol differences must fail visibly without losing existing credentials.** No changes to the zarg-router repository are included.

## Connection flow

### OpenAI

1. `/providers` includes an OpenAI entry with **Sign in with ChatGPT** and **Use API key** choices. Manual settings retain URL/key support where the provider's API-key transport supports it.
2. Browser login uses the current SDK's OpenAI OAuth flow, identifies the application as `zarg`, and supplies a stable, zarg-owned installation UUID. It does not reuse Pi's host identifier.
3. On an explicit login action, the connected TUI opens the authorization URL using the operator's default browser. It also shows the link and a way to paste the final callback URL. Browser-launch failure leaves that fallback usable.
4. The login remains cancellable while waiting for the browser and during exchange. Success is not reported until the credential is durably saved and the active authentication method has been committed.
5. The provider's supported chat models become available to `/models`. No roles are selected automatically. Do not expose classifiers or other SDK model types through zarg's chat-model interface.
6. **Use API key** follows the existing manual-settings pattern. Choosing it clearly changes the active connection to API-key access; an expired ChatGPT login never makes that switch automatically.

The inspected current Pi implementation uses direct OpenAI Responses API token sharing, including a dynamically issued client ID; it is not the legacy ChatGPT/Codex backend flow. Preserve the SDK's complete credential shape, including its issued client ID and scopes. Do not construct a refresh credential from only access/refresh strings.

### zarg-router

1. Keep the configured router URL and manual secret-key option. Add **Sign in through browser**.
2. Derive the authorization origin from the configured `/api/v1` base, rather than hardcoding `localhost:11435`. Preserve configured reverse-proxy prefixes; reject unsupported or ambiguous URLs before opening a browser.
3. Use PKCE S256, a fresh random state, and a loopback callback listener. The router supports state forwarding; validate it even though the older Pi extension omits that check.
4. Exchange the code at that same router's `/api/v1/auth/keys`. Bind the attempt and resulting credential to the exact configured router base. Changing that base invalidates the attempt; never send a key issued by one router to another router implicitly.
5. Save the returned key through zarg's encrypted credential path. Display completion only after durable save. A failed or cancelled replacement leaves the previous connection usable.
6. The router's current keys have no refresh protocol. Do not invent expiry or pretend that a synthetic long lifetime is an OAuth refresh capability.

For a remote terminal, show the authorization link and accept the final callback URL. The browser need not run on the machine hosting the core. An unavailable local callback port must produce an actionable error, not a false successful sign-in. The current OpenAI flow requires its fixed loopback port; do not promise automatic device-code fallback from the legacy Codex implementation.

## Interaction, lifecycle, and accessibility

Preserve the current terminal setup sheet, theme, tables, focus behavior, and keyboard/mouse parity. Authentication adds a bounded progress state inside provider management, not another global `/login` command.

- States: unconfigured, manual settings, waiting for authorization, exchanging, saving, connected, cancelled, expired/reconnect required, and failed/retryable.
- Show the provider, active method, plain-language progress, **Cancel**, and the applicable fallback input. Long URLs wrap or scroll without obscuring cancellation or feedback.
- Esc from an active login cancels it and returns to provider management. Closing/reopening setup cannot revive an old attempt. Late callbacks cannot change credentials after cancellation, logout, or a newer attempt.
- Start/login returns promptly; a background task owns the browser wait. Do not hold setup's action semaphore while waiting for approval, or Cancel would deadlock.
- One active attempt per provider per core. Starting a replacement cancels the previous attempt. Persistence uses generation checks so a late result cannot overwrite newer state.
- Listener, timers, manual-input waiter, and SDK request cancellation all share the attempt lifetime. Release every resource on success, failure, cancellation, timeout, and core shutdown.
- Use a bounded login deadline of ten minutes for the overall attempt. A provider's shorter expiry wins.
- Browser opening happens in the explicitly acting client, never from replayed events or automatically on another attached client. A headless core supplies the link without trying to launch a GUI.
- Auth prompts and callback submissions are transient control traffic, not conversation messages or durable thread events. Reconnecting clients get safe progress and retry instructions, not a replay of callback codes.

## Credential storage and refresh

Use zarg's user configuration directory and varlock device-bound encryption. Preserve the existing manual `.env.local` workflow. The implementation plan must supply an application-owned credential-store adapter for the SDK; do not import Pi's `AuthStorage` or inspect its `auth.json`.

- Persist each OAuth credential as a complete encrypted record. Active method and new credentials must become effective together; failure keeps the previous active connection.
- Managed browser credentials are user-owned, not project-owned. Project schemas/configuration must not override an OAuth record, redirect OpenAI OAuth tokens to a custom URL, or cause refresh to write credentials into a project.
- The OpenAI OAuth route remains bound to the SDK's trusted OpenAI endpoints. A custom API-key base URL cannot override it. API-key custom endpoints are an explicit, separate connection choice.
- Keep a stable installation UUID outside project directories. It is not a secret, but it must not be regenerated on each login or copied from Pi.
- Credential writes are atomic, restrictive in permissions, and serialized across cores using the same user directory. The critical section includes read, refresh, and replacement, not only the final file write. Re-read after locking; do not refresh from another core's stale in-memory snapshot.
- Serialize login, logout, and refresh against one another. A completed logout or newer login must not be undone by an older refresh. Storage failures are surfaced, never swallowed as success.
- Request-time credential resolution refreshes expired OpenAI tokens using the SDK. Successfully rotated tokens must be durably persisted before subsequent requests use them. Terminal refresh refusal shows **Sign in again**, without switching authentication method.
- Distinguish local logout from provider revocation. Local logout clears the managed login and invalidates cached clients; it does not revoke all account sessions or delete Pi's credentials. Retained manual credentials remain inactive until explicitly selected. Externally supplied manual credentials cannot be claimed to have been deleted by local logout.
- No plaintext tokens, API keys, callback codes, complete callback URLs, or raw upstream authentication response bodies in logs, traces, evidence, or notices. Redact constituent token values, not just the serialized credential blob. Map SDK errors to safe local messages.

The existing `Secrets` service uses atomic rename but does not provide cross-process read/modify/write serialization. Adding a credential-store adapter must close that gap for all writers of any shared backing file; a separate lock around only the OpenAI writer would not protect it from manual-setting writes.

## Honest status and the pause boundary

Authentication, refresh, and connection metadata requests may run while paused. They must not call a model, warm a router model, save role choices, or resume the session.

Do not conflate **stored login**, **reachable endpoint**, and **successful model request**. In particular, zarg-router's `GET /api/v1/models` is public: listing models does not prove that a manually entered or previously issued key remains valid. Fresh successful code exchange proves issuance; later model authorization failures must ask the operator to reconnect. Do not invent an undocumented credential-check request or use paid inference as a connection test.

OpenAI model limits/capabilities come from the SDK's supported catalog, not invented values derived from plain `/models` IDs. Loading the catalog does not prove that every model is entitled or that a live completion was tested. Auth failures should not make unrelated configured providers unusable.

Preserve the operator's DeepSeek default/driver/plan/implement settings and the decision override. Authentication never rewrites those values.

## Architecture boundary

- `packages/model`: provider auth capability/types, application-owned credential-store service, and necessary secret-write serialization. Keep SDK-specific objects out of zarg's public model wire types.
- New `packages/provider-openai`: focused SDK integration, OpenAI metadata, authentication method handling, and translation between zarg messages/stream events and the SDK's Responses transport.
- `packages/provider-zarg-router`: browser PKCE protocol alongside the existing manual connection path; no change to router warming behavior.
- `packages/core`: asynchronous attempt controller, storage/config coordination, safe transient auth endpoints/events, and setup view state. Providers remain registered centrally rather than in scattered per-flow lists.
- `packages/client` and `packages/view-tui`: explicit client-side browser opening, transient input/progress/cancel handling, and provider-management rendering. No imports of core/server modules into clients.
- `packages/e2e`: fake authorization services and real CLI/TUI journeys. Fake credentials only, loopback-only servers, isolated home/user/project directories.

The OpenAI stream adapter must cover text, reasoning, complete tool calls, tool-result round trips, usage, finish reasons, cancellation, and error mapping. Preserve schema/reasoning controls only where supported; unsupported requests fail clearly instead of silently dropping controls. Do not leak incomplete tool-call fragments as complete calls.

## Verification contract

Define these oracles before implementation, observe focused RED → GREEN, then run repository verification:

| Surface | Required evidence |
| --- | --- |
| Provider UI | Both methods offered; manual URL/key still usable; browser failure retains link; long URL/narrow terminal still exposes Cancel; keyboard and mouse perform equivalent actions. |
| Router protocol | Configured origin/prefix used; PKCE and state validated; wrong/missing state, malformed code, duplicate callback, expired code, changed URL, and exchange failure cannot save credentials. |
| OpenAI integration | Current unified provider used; zarg installation identity passed; full credential round trip; API-key and OAuth modes do not silently fall back; custom API base cannot receive OAuth credentials. |
| Refresh/storage | Concurrent requests and two cores produce one rotation; restart reads the saved rotation; logout/new login beats stale work; write/reload failures preserve the prior usable state; no lost unrelated secret edits. |
| Lifecycle | Cancel during browser wait, token exchange, and pre-commit save; late callback after cancel/reopen; fixed port occupied; ten-minute deadline; shutdown releases listeners and waiters. |
| Stream adapter | Text/reasoning/tool/usage/done conversion; repeated tool round trip; unsupported schema rejection; cancellation terminates network work; auth errors remain safe and actionable. |
| Security | Sentinel credentials absent from all logs, events, notices, evidence, and plaintext storage; active callback values are never durable thread content; Pi credential sentinel remains byte-identical. |
| Boundaries | Login/refresh/manual switching cause zero inference and zero warm calls while paused; roles remain byte-identical; logout does not reactivate a retained manual key. |
| Journey proof | Real terminal provider login, fallback, cancel/retry, restart persistence, explicit method switching, and logout against fake services; inspect actual frames. |

Record planned scenarios in J-0002 through `zarg tool call` after approval, reusing the existing provider-management states. Do not edit graph JSON by hand. Assign new scenario IDs through the tool rather than preallocating them here. Tag implementation and tests, then collect fast-tier evidence after final tagged edits.

No real account login, router key creation, model warming, or paid inference is part of automated verification. A real-provider smoke test requires the operator's participation and explicit authorization; delivery must distinguish fixture-tested behavior from any live-provider check.

## Non-goals and delivery constraints

- No Pi credential import/synchronization, account-wide logout, account switching UI, multiple named connections, or new public `/login` alias.
- No legacy Codex device-flow feature merely because an older library module has one.
- No modifications to the zarg-router repository, Linux/browser configuration, or unrelated inbox work.
- No running-core restart, push, or overwrite of the existing dirty main worktree.
- Use mise, Bun, Effect, package-name imports, locked dependencies, and the existing platform-independent view contracts.
- Implement in an isolated worktree after design/plan approval. No subagent capability is available; implementation and review are inline, with that limitation reported honestly.

## Builder self-review

Performed inline against the inspected sources; not an independent review or a runtime test. The review identified and included: unified OpenAI versus legacy Codex authentication, dynamically issued client IDs, fixed-port conflict behavior, router model-list authentication limits, cross-core refresh serialization, local logout versus retained keys, router URL credential binding, and avoiding the setup action-lock cancellation deadlock. No remaining product question requires another interview; the plan must settle exact storage/interfaces and test fixtures within these constraints.

## Sources

Inspected on 2026-10-12. External source describes available integration code, not a successful live sign-in from zarg.

- [Pi current OpenAI provider](https://github.com/earendil-works/pi/blob/7bd01fb92485c06f92ecfff7ccf3197148bc16af/packages/ai/src/providers/openai.ts)
- [Pi ChatGPT token-sharing login and refresh](https://github.com/earendil-works/pi/blob/7bd01fb92485c06f92ecfff7ccf3197148bc16af/packages/ai/src/auth/oauth/openai-chatgpt.ts)
- [Pi application-owned credential store and interaction contracts](https://github.com/earendil-works/pi/blob/7bd01fb92485c06f92ecfff7ccf3197148bc16af/packages/ai/src/auth/types.ts)
- [Router Pi extension](https://github.com/zargscale/zarg-router/blob/04f02d2c4faeefb6a664686d3b0ab8eaa25bd127/packages/pi-zarg-router/extensions/zarg-login.ts)
- [Router authentication and key issuance](https://github.com/zargscale/zarg-router/blob/04f02d2c4faeefb6a664686d3b0ab8eaa25bd127/apps/gateway/src/auth.ts)
- [Current provider contract](../../../packages/model/src/provider.ts), [secrets](../../../packages/model/src/secrets.ts), [setup workflow](../../../packages/core/src/setup.ts), and [router adapter](../../../packages/provider-zarg-router/src/index.ts).
