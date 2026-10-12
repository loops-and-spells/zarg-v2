# Per-finding inbox review

## Approved outcome
The operator reviews structured feedback findings inside each inbox topic. Comments precede Accept / Reject / Refine. Each action stages a choice and advances to the next unresolved finding in the visible sorted subset, wrapping within that subset only. One Submit review sends the whole topic draft, including hidden choices. Undecided findings remain pending. Accept authorizes planning, never graph application or code changes; resulting plans stay in Backlog. Reject dismisses that finding. Refine requires a comment and queues only that finding for revision; the revision returns pending with its history, without reopening settled siblings.

## Navigation
Overview: search, status (Needs review, Refining, Settled, All), kind and source filters, priority/newest/oldest sort. Findings: search, decision status (Needs review, Drafts, Refining, Settled, All), severity/type filters, priority/newest/oldest/scenario sort. Defaults: Needs review / Priority first. Blocking grants stay visibly discoverable; filtering is not authorization. Drafts and comments survive filter/topic changes and reconnects. Summaries name hidden draft counts. Empty lists offer reset. Existing grant/question/report interactions remain available.

## Contracts and ownership
- Platform-free review contracts in @zarg/entities, used by SDK/core/client/backlog. Topics carry all structured entries, never a parsed/truncated evidence string.
- Backlog owns authoritative finding status/history and stable F- IDs. Content/version changes invalidate stale drafts. Legacy feedback remains readable.
- Core persists per-topic draft entries and serializes submission; it routes reviews to the topic owner's reviewed method, not the ordinary answer path. A review does not mark the whole topic answered. Refusals preserve drafts.
- Backlog validates the entire submission before mutating entries, rejects locked/stale/foreign/duplicate entries, records a deterministic submission identity for safe retry, and posts the resulting review projection.
- Accepted entries queue scoped triage rounds; the worker must use only their IDs, not every on-entry sharing a scenario. Existing running rounds complete before the next accepted batch.
- Refinement is durable work consumed by the Triage Agent on its existing session-gated tick. No model warming/inference from a paused review submission. Failures return a visible retryable finding with its comment. Restart reoffers unfinished work; late worker responses are version-checked.
- Existing topics upgrade when backlog synchronizes, keeping their stable topic key. No mutation of the user's real inbox during development.

## Verification / constraints
Tests first, including stale submissions, partial selections, hidden drafts, revision history, unavailable workers, restart and refusal behavior. Real terminal smoke via isolated fake-provider/core fixtures, no paid/live inference. Full verification before commits. Worktree only; no merging or restarting the main session. Review manually in the morning.
