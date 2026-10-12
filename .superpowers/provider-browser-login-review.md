# Provider browser login review

Author's inline self-review; no independent reviewer or live account login.

## Evidence and outcomes
- Baseline setup/model: 84 pass.
- Focused integration suite: 166 pass (before later security regression tests).
- Existing J-0002: 39 pass, zero failure, no live inference.
- New real-terminal browser journey: login, encrypted persistence/restart, cancellation, local logout; loopback fake authorization only. OpenAI SDK identity/issued client, refresh and Responses transport tested with fake network responses.
- Complete package tests: passed (/tmp/provider-browser-login-suite.log); pre-existing React act warnings remain.
- Full typecheck passed (/tmp/provider-browser-login-typecheck-final.log).
- LSP primary probe: one unused-import hint removed. Auxiliary ast-grep reports style and throwing-call findings; URL construction is inside async login or an Effect.tryPromise boundary. These are not a clean-all-analyzers claim.

## Issues found and resolved
- OpenAI mode-switch race could send a browser token to a manual custom endpoint. Observed RED with sentinel browser token arriving at loopback proxy; bind credential and endpoint from one resolution, and explicitly pass that resolved auth to streaming. GREEN.
- A login waiting in one core could undo another core's completed logout. Observed RED; host connection generations checked under credential transaction lock. Token refresh preserves generation. GREEN.
- Browser launcher timeout could kill an attached default browser. Observed RED; launcher is unreferenced and handed off, never killed. GREEN.
- Managed credential components were missing from log redaction. Observed RED; store teaches access/refresh/key values to core log redactor, including rotations. GREEN.
- Esc dismissed the setup sheet during browser login rather than returning to provider management. Observed RED; authentication is a nested setup screen. GREEN.
- Terminal fixture clicked during partial layout/replay: action diagnostics showed browser action with no selected provider. Removed temporary diagnostics; fixture waits for the highlighted provider/method before keyboard actions. This is a condition-based synchronization, not a production delay. Logout still exercises a real mouse click.

## Rulings
- Dedicated user/auth backing files avoid collisions with legacy manual .env.local writers; proper-lockfile serializes complete read/refresh/write transactions across cores. Cost: a separate credential-store adapter.
- Incorporated the existing, in-scope router manual-key changes unchanged before extending them. Keep their original patch (/tmp/provider-browser-login-existing-router.patch) and a scoped stash during integration. Cost: those overlapping edits become part of the feature commit; unrelated dirty files remain untouched.
- OpenAI uses the focused current Pi provider, not its legacy Codex backend; no Pi installation or credential file needed. Cost: SDK dependency and upstream protocol compatibility.
- Do not run real sign-in or paid model smoke tests. Test transport/auth with deterministic fixtures; user performs actual account authorization. Cost: live account entitlement/availability remains untested.

## Proof carry review
Only S-0050 and S-0098 require carry rather than fast-tier execution. Read their complete exact diffs from each evidence file's latest commit, not only this branch diff:
- S-0050: /tmp/provider-browser-login-S-0050-review.diff (5,649 bytes). Changes are additive structured-inbox callback, managed-auth setup/registration/redaction, and cancellation finalizer. Landing and its approval gate, reconcile pass/merge/dirty-file checks are unchanged. Journey never uses a managed browser login. Existing reconcile tests and startup/warm terminal proofs pass. Prior landing execution retained, not rerun.
- S-0098: /tmp/provider-browser-login-S-0098-review.diff (4,857 bytes). Only provider setup/registration, managed-secret redaction, and cancellation finalizer changed. Durable question storage/reload/reply and agent thread implementation unchanged. Fixture has no managed login, so its redaction set is unchanged. Inbox/thread tests pass. Prior live question/restart execution retained, not rerun.

Carry uses byte-identical diff guards and records the rationale in evidence. It is an inline code review, not an LLM judge or a new model execution.

## Deferred minor
- After successful asynchronous login, the acting client's earlier browser-link notice can remain briefly until the normal notice expiry; the provider state itself immediately reports Signed in. No credential or callback code is shown.
