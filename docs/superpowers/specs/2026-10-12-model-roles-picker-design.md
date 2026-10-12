# Model roles picker — design

Date: 2026-10-12
Scenarios: S-0132, S-0133 (journey J-0002), S-0085 reworded, ST-0098 reworded
Approved direction: C — roles summary first, review before save; roles mandatory

## Problem

Clicking a model in the setup sheet set the default and the sheet vanished: no confirmation, no way
to choose the decision model (it was auto-picked via `decisionIfUnset`, editable only by hand in
config), and the only working path (⏎ on a row) was undiscoverable. The click-to-act fix
(S-0127) made the vanish worse by making success feel abrupt.

## The sheet (setup / `/models`)

- A **Model roles** section leads the sheet:
  `1 · default <pick>` and `2 · decisions <pick>` — both roles always explicit, no "auto" state.
  First run shows both as "not chosen". Existing configs open with both roles already shown.
- ⏎/click on a role opens the model list scoped to that role; esc returns to the roles. A model
  without tool calls is refused for either role (S-0036's contract, both roles).
- **✓ Save these roles** is enabled only when both roles are picked. It writes `roles.default` and
  `roles.decision` at once, warms the default — immediately when the session is live, deferred while
  paused (S-0126: the pick says it waits for `/resume`) — and closes the sheet — the only gesture that
  closes it. Esc anywhere before the save changes nothing.
- Existing behavior kept: models listed from every answering provider (ST-0033), search, click-acts.

## The vanish fix

Nothing auto-closes except an explicit Save. A warm failure shows the reason and keeps the sheet on
the roles (S-0039's contract). S-0085's close now belongs to the saved roles pair (its When is the
save; ST-0098 reworded to "the Setup sheet closes").

## Behind it

- The setup flow's `decisionIfUnset` auto-pick is removed: both roles are mandatory and explicit.
- The first-run setup sequence becomes: provider → default → decisions (the roles summary shows what
  is still missing; Save stays disabled until both are picked).
- While paused, model picks change nothing until `/resume` (S-0126's contract stands).

## Graph changes

- S-0132 Operator picks both model roles → ST-0148 "both roles are written at once" + ST-0098.
- S-0133 Operator chooses the decision model → new state "the decision model is set beside the default".
- S-0085 reworded: arrives the saved-pair state, When the save; ST-0098 reworded to "the Setup sheet closes".
- Both new cards planned (built in the implementation).

## Out of scope

- Per-role models beyond the two roles (driver/plan/implement stay as configured).
- Any web/native rendering — the terminal platform only.
