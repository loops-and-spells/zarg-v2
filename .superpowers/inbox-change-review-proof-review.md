# Inbox change review: exact-diff proof review

Inline review, not independent or model-based judging. A byte-for-byte diff guard preceded carry-forward. No live model runs.

## S-0076
Inline exact-diff review: new inbox-only UI, review actions and test mocks do not run in the probe report view. Earlier table visibility changes affect explicitly hidden setup tables only; probe report tables are not hidden. RichText and Markdown rendering are unchanged; current TUI tests pass. Original report execution retained, not rerun.
Diff: /tmp/inbox-review-S-0076-proof.diff
SHA256: 53938fecf1fc3c1a902d6173ff88f31a18a3d8a563dbc49afa2819a234114323

## S-0098
Inline exact-diff review: review fields, serialized review routes and the reviewed callback are additive. Durable zarg questions have no review field; load/replay, raise, ordinary answer delivery and thread restart handling are unchanged. Current inbox/thread tests pass. Original live question/restart execution retained, not rerun.
Diff: /tmp/inbox-review-S-0098-proof.diff
SHA256: dd98b42d745f2eefb4547985a85523a9d157331affd5d6c966fac9c38e2c62d2

## S-0106
Inline exact-diff review: feedback filing now adds optional creation/update timestamps using the supplied Clock. Stable refs, finding IDs, merging/counts and rehearse execution are unchanged. Review methods are additive and not called by filing. Backlog and rehearse suites pass. Original live finding execution retained, not rerun.
Diff: /tmp/inbox-review-S-0106-proof.diff
SHA256: 68b7f4df789cb0a5632313e70deb349e0ec855d38db8cd7a1945f4b2718ded90

## S-0107
Inline exact-diff review: drift entries cannot enter per-finding review (reviewed explicitly refuses kind drift), so the new e.review branch cannot intercept them. Drift detection, code evidence, dedicated scenario-versus-code topic and its answers are unchanged. Backlog drift and rehearse tests pass. Original live drift execution retained, not rerun.
Diff: /tmp/inbox-review-S-0107-proof.diff
SHA256: 68b7f4df789cb0a5632313e70deb349e0ec855d38db8cd7a1945f4b2718ded90
