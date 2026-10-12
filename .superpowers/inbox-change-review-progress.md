# Inbox change review execution ledger

## Boundary and decisions
- Base: 3b84c463; branch: inbox-change-review; worktree: .pi-worktrees/inbox-change-review.
- User authorized unattended implementation, with manual review/testing in the morning.
- Ruling: implement and review inline in an isolated worktree — no subagent tool available — cost if wrong: independent-review gap, not mutation of main.
- Ruling: keep the branch for morning review; no merge/push, main-core restart, real-inbox writes or live inference — preserve the operator's session.
- Ruling: proceed after recording the pre-edit harness timeout — isolated rerun passed — cost if wrong: final verification remains blocked; never bypass the gate.
- Ruling: terminal flags on assertion-only outcome states — the explicit follow-on states remain linked to Submit and returned-finding review — cost if wrong: graph-navigation completeness could hide an unspecified action.
- Ruling: link existing S-0110 into J-0006 too — accepted inbox findings now enter the same planning behavior — cost if wrong: duplicate journey membership, not different authorization.
- Ruling: carry only four unaffected proofs after exact-diff review with a byte-for-byte guard — avoid unrelated live model runs — cost if wrong: inherited coverage is narrower than assumed. Reasons and hashes are in inbox-change-review-proof-review.md.

## Completed checklist
- [x] Approved design and implementation plan.
- [x] S-0134–S-0138 recorded through gherkin tools, built flags updated, per-scenario plans written; S-0110 linked/planned for the accepted-review path.
- [x] Shared contracts; durable, versioned core drafts; owner routing; atomic validation; refusal/error preservation; concurrent submissions dispatch once.
- [x] Backlog per-finding states/history; accepted-ID-only rounds; interrupted scheduling recovery; refine-only worker and late-version rejection.
- [x] Overview/finding filters and sorting, comment-first controls, visible-order advance, hidden draft totals, keyboard/mouse/paste and narrow-terminal support.
- [x] Real CLI/TUI proof with a loopback scripted provider: restart preserves drafts, paused submission invokes no model, only Refine returns, accepted-only plan stays Backlog and graph unchanged.
- [x] Full diff self-review, actual terminal-frame inspection, typechecks, tests, strict audit.
- [x] Retain the verified feature branch and worktree for morning review, without integration.

## RED → GREEN evidence
- Initial contract/core lifecycle, backlog lifecycle, filter and keyboard tests observed RED before their implementation (logs: /tmp/inbox-review-core-green.log, backlog-green.log, filters-green.log, keys-green.log).
- Paste/Unicode support: /tmp/inbox-review-paste-red.log → paste-green.log.
- Self-review: incomplete Refine incorrectly disappeared; interrupted scheduling lacked its per-entry receipt; clicked filter navigation failed to save comments. /tmp/inbox-review-selfreview-red.log → selfreview-green.log (13 passed).
- Long comment pushed actions off a narrow terminal. /tmp/inbox-review-long-red.log → long-green.log (3 renderer tests passed).
- Accepted-scope regression: removing the new ID guard leaked an enabled sibling into the model prompt. /tmp/inbox-review-scope-red.log → scope-green.log (30 triage tests passed).
- Malformed null submit body threw instead of returning 409. /tmp/inbox-review-route-red.log → route-green.log (3 route tests passed).
- Added concurrency/owner-disconnection checks: /tmp/inbox-review-concurrency.log (6 review-core tests passed).
- Full package run caught a schema import pulling implementation into a plugin contract; schemas moved into the contract, import-rule tests passed. Empty-inbox wording regression fixed and S-0069 rerun passed.
- New test type errors caught by fresh typecheck/LSP were fixed before delivery.

## Verification
- Full mise run verify passed: /tmp/inbox-review-verify-delivery.log. Strict audit: 133/133 built proven, 3 planned, zero problems.
- Full package test run independently passed: /tmp/inbox-review-suite2.log.
- J-0006 fast: /tmp/inbox-review-J0006-final.log, 12 passed, 1 live-only step skipped. Final focused review/planning refresh: /tmp/inbox-review-proof-delivery2.log, 6 passed.
- J-0002: 38 passed initially; S-0069 empty-state regression then fixed and passed with S-0084 in /tmp/inbox-review-J0002-fix.log. Final pause proofs: /tmp/inbox-review-paused-final.log (3 passed).
- J-0003: /tmp/inbox-review-J0003.log (10 passed).
- J-0008 fast Feedback/queue: /tmp/inbox-review-J0008-fast.log (3 passed).
- Examined actual xterm frames for S-0134, S-0136 and S-0138: controls/comments/hidden totals and revision history visible. Flattened frames: /tmp/inbox-review-S-0134-frame.txt, S-0136-frame.txt, S-0138-frame.txt.
- Active LSP probe covered 36 paths: 12 confirmed clean, 20 initially inconclusive, one new TypeScript error fixed; its changed path subsequently confirmed clean. Five auxiliary error findings were in pre-existing untouched code (triage dictionary any, backlog cast, SDK dictionary any / throwing call). Full repository typecheck supplies the complete type-check verdict; do not call all auxiliary diagnostics clean.
- Baseline pre-edit harness timeout: /tmp/inbox-change-review-baseline.log. Isolated rerun and later full suites passed; original timing cause remains unconfirmed, no production workaround added.
- React act warnings from existing renderer fixtures remain; assertions pass.
- Main still has its existing dirty evidence and ongoing-session files; no main file was staged or reset.

## Handoff
See inbox-change-review-handoff.md. No independent reviewer and no live-model output-quality evaluation; those remain morning review surfaces.
