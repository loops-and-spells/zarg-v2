# Inbox change review — morning handoff

Branch: `inbox-change-review` (based on `3b84c463`).
Worktree: `/home/demiurge/Git/zarg-v2/.pi-worktrees/inbox-change-review`.
Not merged or pushed. The original core/session was not restarted.

## Re-run safely
```sh
cd /home/demiurge/Git/zarg-v2/.pi-worktrees/inbox-change-review
mise run e2e:inbox-review
mise run verify
```
The focused task exercises real CLI/TUI behavior in disposable projects with a loopback scripted provider, never a paid/live model. It includes legacy inbox answers and the new review → isolated refinement → accepted-only Backlog plan. The existing live-only durable-question step is skipped; its previous evidence was reviewed and carried.

## Interactive review
Run `mise run zarg` from this worktree for its separate project session, not from master. It starts paused. Approve first-party plugin loads if prompted, close zarg's sheet with Esc, and open Inbox.
This worktree contains the committed feedback snapshot but not the original session's private inbox or its unsaved/live changes.

1. Overview defaults to Needs review / Priority first. Try status/type/source/search/sort and reset.
2. Open a feedback topic. Comment first (`c`); finish with Enter or click a decision.
3. Accept / Reject / Refine (`a/x/r`) stages and advances within the current filtered list. Refine without a comment stays put.
4. Change filters and topics; saved choices/comments remain. `d` shows all drafts; Backspace clears a decision.
5. Submit with Enter outside the comment editor. Hidden staged entries are included; undecided remain pending.
6. While paused, accepted/refined entries queue without inference. Only an explicit `/resume` starts the configured models.
7. A refinement returns only that finding with earlier text/comment; settled siblings remain settled. A failed model response returns a visible retryable finding.
8. Accepted findings become plans in Backlog, never Ready automatically. Do not move a plan to Ready unless you intend graph/code work.
9. Test a narrow terminal, long comment, paste, PgUp/PgDn detail scrolling, and restart after a saved draft.
10. Stale/conflicting saves show a notice without submitting. Shift-L explicitly reloads the saved draft (discarding local edits).

## Evidence and remaining review scope
- Full verification green; strict audit 133/133 built scenarios proven, zero problems.
- Self-review only: no independent reviewer was available.
- Real terminal frames were inspected; Firefox mockup is no longer the implementation artifact.
- No live-model quality test was run. Evaluate revision usefulness and plan quality deliberately in the morning.
- Four previous proofs retained after guarded exact-diff review: S-0076, S-0098, S-0106, S-0107. All reasons are in inbox-change-review-proof-review.md.
- Legacy feedback has no historical timestamps; date sorts use the safe legacy default until newly filed entries supply timestamps. Existing special drift topics keep their separate scenario-versus-code decisions.
- Changing or typing a comment is local until finishing the editor or clicking a decision/navigation control; the UI indicates saving, and completed saves survive restart.
