# Provider Browser Login Implementation Plan

> **For agentic workers:** Use executing-plans inline. User explicitly authorized completion without further approval checkpoints.

**Goal:** Working browser sign-in for OpenAI and zarg-router alongside manual credentials in /providers.
**Architecture:** Host-owned encrypted credentials and cancellable login attempts; optional provider auth capability; focused Pi OpenAI adapter; explicit client-side browser launch via action response, never replayed events.
**Tech Stack:** Bun, Effect, varlock, focused @earendil-works/pi-ai provider, existing view system.
**Spec:** ../specs/2026-10-12-provider-browser-login-design.md

## Global constraints

No Pi credential access; no real sign-in/inference during tests; preserve roles and pause; no core restart or push. Work only in this worktree until verified integration. Graph changes through CLI. Full verify before commit. Inline self-review (no subagent available).

## Review focus

- Cross-process credential rotation versus logout/new login: serialize complete record transactions.
- Router URL changes: reject credentials bound to another origin/prefix.
- Callback secrets: transient inputs/action replies, never view or thread event content.
- Cancellation: no action lock held during browser wait; generation-check completion.
- Authentication mode: logged-out/expired browser auth must not fall back to manual keys.

## Task 1: Credentials and auth contract

Files: model/src/auth.ts, model/src/auth-store.ts, model/src/provider.ts, model/src/index.ts; model/test/auth-store.test.ts.
Interfaces: `AuthRecord { mode: 'browser'|'manual'|'off'; credential?: AuthCredential; binding?: string }`; `AuthStore.read(provider)`, `modify(provider, async current => next)`, `deviceId()`. `Provider.auth.login(settings, interaction)` returns a browser record; `AuthInteraction` supplies signal, notify(URL), and prompt(callback URL).
- [x] Write persistence, no-plaintext, transaction race, explicit off, and stable installation-ID tests; observe RED.
- [x] Dedicated user/auth provider records encrypted by varlock, independent from manual .env.local; mature cross-process file lock covers read/modify/write.
- [x] Run model tests; record GREEN.

## Task 2: Router and OpenAI adapters

Files: provider-zarg-router/src/auth.ts and index.ts; new provider-openai package (src/index.ts, src/stream.ts, schema, manifests/tasks); provider tests.
Interfaces: router auth capability uses PKCE, loopback state and callback paste; OpenAI factory binds AuthStore, delegates login/refresh to focused Pi provider, maps chat wire events.
- [x] Write router callback/state/exchange/cancel/binding tests and OpenAI mode/stream/refresh tests; observe RED.
- [x] Implement adapters; keep existing manual provider signatures compatible via optional store argument.
- [x] Add dependencies with Bun; inspect published SDK types; no API guessing. Run both provider suites and typechecks.

## Task 3: Host login lifecycle and setup

Files: core/src/provider-auth.ts, setup.ts, live.ts; core/test/provider-auth.test.ts and setup.test.ts.
Interfaces: controller `start`, `input`, `cancel`, `status`, `logout`, `manual`, with generation-checked store commit; setup actions return optional `openUrl` only to their caller. Safe status-only view events.
- [x] Write pending-login responsiveness, cancellation/late result, failed replacement, logout/manual/no-warm tests; observe RED.
- [x] Implement scoped attempts with ten-minute timeout; attach finalizer; register providers once with shared store.
- [x] Run core tests and typecheck; ensure role snapshots unchanged.

## Task 4: Acting-client browser and terminal UX

Files: client/src/client.ts, session.ts, browser.ts; view-tui setup keys as needed; client/TUI tests.
Interfaces: action result `{notice, openUrl?}`; session dependency `openUrl` injectable, default opener uses argv not shell and validates http(s).
- [x] Write opener-failure fallback, explicit-action-only opening, secret callback input, and Esc cancellation tests; observe RED.
- [x] Implement actions for browser, open link, callback input, cancel, use manual, logout. Preserve incumbent layout/theme.
- [x] Run client/TUI suites.

## Task 5: Graph proof, review, integration

Files: requirements via tool call, per-scenario plans, e2e J-0002 and focused browser-auth journey tests/tasks, AGENTS.md.
- [x] Add planned scenarios for sign-in, cancellation, sign-out through graph tools; add tags after scenarios exist.
- [x] Fake authorization services, real terminal captures, persistence and no-inference assertions; inspect frames.
- [x] Clear planned flags through tools after code/tests; record proofs after final tagged changes.
- [x] Whole-branch inline security/correctness review; regression tests for findings; full mise run verify.
- [ ] Commit verified feature, fast-forward master preserving its dirty files, frozen install, merged verification; no push/restart.

Commit once all tasks satisfy the repository-wide verification gate; per-task focused results and rulings live in .superpowers/provider-browser-login-progress.md.

Verification at commit preparation: `mise run verify` passed; 136/136 built proven, three planned. Final integration result is reported in the delivery message. Review: `.superpowers/provider-browser-login-review.md`.
