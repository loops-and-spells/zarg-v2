# Inbox change review implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Implement the approved per-finding inbox review and filters without authorizing code changes.
**Architecture:** Backlog owns feedback and review history; core owns durable drafts and validated dispatch; client/TUI render structured review entries; triage processes accepted and refine-only work through existing paused-session gating.
**Tech Stack:** Bun, Effect, sandboxed plugins, OpenTUI React.
**Spec:** ../specs/2026-10-12-inbox-change-review-design.md

## Global constraints
- Isolated inbox-change-review worktree; preserve main checkout and user data.
- Use mise/Bun; graph edits only through zarg tool call; scenario tags and per-scenario plans.
- Accept queues planning only. No live inference, warming, merge or core restart.
- No subagents available: implementation and review are inline, not independent review.

## Review focus
- Stale/foreign/malformed submissions: no side effects; retain draft.
- Multiple accepted findings sharing a scenario with unaccepted siblings: scope by feedback ID.
- Concurrent review/restart/model failure: durable states, version checks and idempotent retry.
- Filtered/narrow terminal layouts: comments accessible, hidden counts explicit, no action outside filter.
- Legacy questions/grants/bulk feedback topics: preserve safety and migrate projection, not data loss.

## Task 1 — Contracts and durable core drafts
Files: entities/src/review.ts, core/src/inbox.ts, server.ts, live.ts, plugin-sdk/src/services.ts, client/src/inbox.ts/client.ts/session.ts; tests in entities/core/client.
Interfaces: ReviewEntry (stable ID/version/content/status/history), ReviewChoice (ID/version/decision/comment), Topic.review and Topic.reviewDraft; draftReview and submitReview core/client methods.
- [x] Add schema/validation and core persistence/dispatch tests; observe RED.
- [x] Implement checked projections, draft save/restore, refusal-safe serialized submission and owner routing; observe GREEN.

## Task 2 — Backlog review lifecycle and scoped triage
Files: plugin-backlog/src/review.ts, feedback.ts, contract.ts, index.ts; agent-triage/src/review.ts/index.ts/triage.ts; corresponding tests.
Interfaces: reviewed({id,key,entries}), reviewWork(), revised({id,version,note,error}); reviewWork queues accepted IDs and returns pending single-finding refinements.
- [x] Test projection, whole-request validation, retry, comments/history, locks/staleness, accepted-only rounds and revised-only return; observe RED.
- [x] Implement durable review metadata with legacy defaults, owner projection, planning queue and refinement worker; observe GREEN.

## Task 3 — Inbox filters and terminal review
Files: client/src/inbox-review.ts, view-tui/src/inbox-review.tsx, inbox-keys.ts, view.ts, app.tsx; client/TUI tests.
Interfaces: pure filtering/sorting/next-visible helpers; structured review UI and actions; draft persistence on comment/action, explicit submit.
- [x] Test defaults, filters/sorts, comment-before-action, auto-advance, hidden drafts, legacy topics and refusal handling; observe RED.
- [x] Implement keyboard and mouse controls with narrow layout; observe GREEN.

## Task 4 — Proof and handoff
Files: e2e/journeys/J-0006.test.ts, .zarg/plans, AGENTS.md; evidence produced only by runs or reviewed exact-diff carry-forward.
- [x] Focused fast terminal proofs for new scenarios; examine captured frames.
- [x] Self-review complete diff; active diagnostics and full mise run verify; record baseline failures separately and investigate rather than retry blindly.
- [x] Commit only after verification passes; retain isolated branch for morning review. Do not merge.

## Delivery evidence
- Full `mise run verify`: `/tmp/inbox-review-verify-delivery.log` (exit 0; 133/133 built proven, zero audit problems).
- Repeatable terminal command: `mise run e2e:inbox-review` (legacy inbox plus staged review, restart, refinement and accepted-only Backlog plan; no live inference).
- Execution/self-review and proof-carry notes: `.superpowers/inbox-change-review-progress.md`, `.superpowers/inbox-change-review-proof-review.md`.
- Morning checklist: `.superpowers/inbox-change-review-handoff.md`.
