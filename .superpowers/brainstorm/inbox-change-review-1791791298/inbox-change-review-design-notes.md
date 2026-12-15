# Inbox change review — working design

## Approved
- Per-finding Accept (planning only), Reject, Refine and attached comments.
- Stage choices; Submit review once per topic. Unreviewed findings remain pending.
- Comment precedes action. An action advances to the next unresolved finding.
- Filters and sorting on the overview and inside each topic; default Needs review / Priority first.
- Advance through the filtered, sorted list. Hidden draft decisions remain in submission totals.
- Refined findings return independently; settled siblings stay settled.

## Preview scope
- Browser-only mockup, compatible with the user’s Firefox; no production or graph writes, no inference.
- Up to six sample findings per real topic. Original topic evidence is itself truncated for the two largest groups, so this is not the complete feedback dataset.
- Topic dates come from the snapshot. Finding received times are illustrative for the sort demonstration.
- No persistence beyond this browser page yet; switching topics/filters preserves drafts, refreshing resets the demo.

## Verification checklist before presenting filters
- [x] Default filters and priority ordering at both levels.
- [x] Search/status/type/severity/source filtering and all sort choices.
- [x] Comments remain attached, including across topic/filter changes.
- [x] Action advances in visible order; skips staged and settled siblings; wraps.
- [x] Empty filtered view offers recovery; never secretly jumps outside the filter.
- [x] Submit includes hidden drafts and flags missing refinement comments.
- [x] Returned revision re-enters Needs review; accepted/rejected siblings remain settled.
- [x] Local script checks only unless a browser is actually exercised; no claim of Firefox automation.

## Recorded checks
- `mise x -- bun .superpowers/brainstorm/inbox-change-review-1791791298/inbox-change-review-v3-check.mjs`: 12 checks passed against the actual controller, using a small DOM double. Results: `inbox-change-review-v3-checks.json`.
- HTTP GETs returned 200 for the page and its controller, served as `application/javascript`.
- Firefox visual rendering remains unverified by automation; the user is reviewing the live preview there. No Chromium launched for this iteration.
