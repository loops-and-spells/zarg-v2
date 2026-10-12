import { useRef, useEffect, type Ref } from "react"
import type { ScrollBoxRenderable } from "@opentui/core"
import { REVIEW_DEFAULTS, TOPIC_DEFAULTS, reviewSummary, type Topic, type TopicFilters } from "@zarg/client"
import type { Ui } from "./view"
import { draftOf, reviewUi, rowsOf, selectedReview } from "./inbox-review-keys"
import { RichText } from "./markdown"
import { useColors } from "./theme"
import { fit } from "./look"
const label = (s: string) =>
  ({
    needs: "Needs review",
    draft: "Draft decisions",
    refining: "Refining",
    settled: "Settled",
    all: "All",
    priority: "Priority first",
    newest: "Newest first",
    oldest: "Oldest first",
    scenario: "Scenario",
  })[s] ?? s
type Press = (key: string, shift?: boolean) => void
export const InboxFilters = (p: { filters: TopicFilters; press: Press; searching?: string }) => {
  const C = useColors(),
    f = p.filters
  return (
    <box style={{ flexDirection: "column", flexShrink: 0, marginTop: 1, marginBottom: 1 }}>
      <box style={{ flexDirection: "row", gap: 2, flexWrap: "wrap" }}>
        <text fg={C.accent} onMouseDown={() => p.press("v")}>
          v Status: {label(f.status)}
        </text>
        <text fg={C.accent} onMouseDown={() => p.press("s")}>
          s Sort: {label(f.sort)}
        </text>
        <text fg={C.accent} onMouseDown={() => p.press("k")}>
          k Type: {label(f.kind)}
        </text>
        <text fg={C.accent} onMouseDown={() => p.press("o")}>
          o Source: {label(f.source)}
        </text>
      </box>
      <text fg={C.dim} onMouseDown={() => p.press("f")}>
        f Search: {p.searching ?? (f.search || "topic or source")}
        {p.searching !== undefined ? "▏" : ""}
      </text>
      <text fg={C.dim} onMouseDown={() => p.press("0")}>
        0 Reset filters · click a control to cycle its options
      </text>
    </box>
  )
}
/** Per-entry review: no bulk answer, and the comment always precedes decision actions. */
// @scenario S-0134 S-0135 S-0136 S-0138
export const InboxReview = (p: { topic: Topic; ui: Ui; width: number; press: Press; select: (id: string) => void; scroller?: Ref<ScrollBoxRenderable> }) => {
  const C = useColors(),
    t = p.topic,
    r = reviewUi(p.ui, t),
    d = draftOf(p.ui, t),
    f = r.filters ?? REVIEW_DEFAULTS,
    rows = rowsOf(p.ui, t),
    e = selectedReview(p.ui, t),
    summary = reviewSummary(t, d.entries, rows)
  const listRef = useRef<ScrollBoxRenderable | null>(null)
  const index = rows.findIndex((row) => row.id === e?.id)
  useEffect(() => {
    if (index >= 0) listRef.current?.scrollTo(index * 3)
  }, [index, e?.id])
  const narrow = p.width < 80,
    left = narrow ? p.width : 30,
    right = Math.max(20, narrow ? p.width : p.width - left - 2)
  const choice = d.entries.find((x) => x.id === e?.id),
    typing = p.ui.inbox.typing,
    comment = typing?.reviewComment === e?.id ? typing?.text : choice?.comment
  return (
    <box style={{ flexGrow: 1, flexDirection: "column", paddingLeft: 1, paddingRight: 1 }}>
      <text fg={C.accent} style={{ flexShrink: 0 }} onMouseDown={() => p.press("escape")}>
        ← Inbox · {fit(t.title, p.width - 13)}
      </text>
      <text fg={C.dim} style={{ flexShrink: 0 }}>
        Accept approves planning, never code changes.
      </text>
      <box style={{ flexDirection: "row", gap: 2, flexWrap: "wrap", flexShrink: 0, marginTop: 1 }}>
        <text fg={C.accent} onMouseDown={() => p.press("v")}>
          v {label(f.status)}
        </text>
        <text fg={C.accent} onMouseDown={() => p.press("s")}>
          s {label(f.sort)}
        </text>
        <text fg={C.accent} onMouseDown={() => p.press("p")}>
          p Severity: {label(f.severity)}
        </text>
        <text fg={C.accent} onMouseDown={() => p.press("k")}>
          k Type: {label(f.kind)}
        </text>
      </box>
      <box style={{ flexDirection: "row", gap: 2, flexShrink: 0, marginBottom: 1 }}>
        <text fg={C.dim} onMouseDown={() => p.press("f")}>
          f Search: {typing?.search === "findings" ? typing.text + "▏" : f.search || "scenario or text"}
        </text>
        <text fg={C.dim} onMouseDown={() => p.press("0")}>
          0 Reset
        </text>
      </box>
      <box style={{ flexGrow: 1, flexDirection: narrow ? "column" : "row", gap: 1 }}>
        <box style={{ width: left, flexDirection: "column", ...(narrow ? { height: 6, flexShrink: 0 } : {}) }}>
          <text fg={C.dim}>
            {rows.length} / {t.review?.length ?? 0} findings
          </text>
          <scrollbox ref={listRef} focusable={false} style={{ flexGrow: 1 }}>
            {rows.map((row) => (
              <box
                key={row.id}
                style={{ flexDirection: "column", flexShrink: 0, backgroundColor: row.id === e?.id ? C.selection : C.bg }}
                onMouseDown={() => p.select(row.id)}
              >
                <text fg={C.accent} wrapMode="none">
                  {fit((row.ref.split(":")[1]?.split("@")[0] ?? row.id) + " · " + row.severity, left)}
                </text>
                <text fg={C.text} wrapMode="none">
                  {fit(row.title, left)}
                </text>
                <text fg={C.dim} wrapMode="none">
                  {d.entries.find((x) => x.id === row.id)?.decision ?? row.status}
                  {d.entries.some((x) => x.id === row.id) ? " · draft" : ""}
                </text>
              </box>
            ))}
          </scrollbox>
        </box>
        <box style={{ flexGrow: 1, flexDirection: "column", minWidth: 0 }}>
          <scrollbox {...(p.scroller ? { ref: p.scroller } : {})} focusable={false} style={{ flexGrow: 1, minHeight: 0 }}>
            {e ? (
              <>
                <text fg={C.text}>
                  <b>{e.title}</b>
                </text>
                <RichText content={e.note} width={right - 2} />
                {e.notice ? <text fg={C.attention}>{e.notice}</text> : null}
                {e.history.map((h, i) => (
                  <box key={i} style={{ flexDirection: "column", flexShrink: 0, marginTop: 1 }}>
                    <text fg={C.dim}>Earlier finding · {h.decision ?? "comment"}</text>
                    <RichText content={h.note} width={right - 2} />
                    <text fg={C.accent}>Your comment: {h.comment || "(none)"}</text>
                  </box>
                ))}
              </>
            ) : (
              <text fg={C.dim}>No unresolved finding selected. Adjust filters, review drafts (d), or submit.</text>
            )}
          </scrollbox>
          {e?.status === "pending" ? (
            <box style={{ flexDirection: "column", flexShrink: 0, marginTop: 1 }}>
              <text fg={C.accent} onMouseDown={() => p.press("c")}>
                c Comment · required for Refine
              </text>
              <scrollbox focusable={false} stickyScroll stickyStart="bottom" style={{ height: 3, flexShrink: 0 }}>
                <text fg={C.text} onMouseDown={() => p.press("c")}>
                  {comment || "Add context before choosing an action."}
                  {typing?.reviewComment === e.id ? "▏" : ""}
                </text>
              </scrollbox>
              {typing?.reviewComment === e.id ? <text fg={C.dim}>Enter / Esc saves the comment</text> : null}
              <box style={{ flexDirection: "row", gap: 2, flexWrap: "wrap", marginTop: 1 }}>
                <text fg={C.ok} onMouseDown={() => p.press("a")}>
                  a Accept →
                </text>
                <text fg={C.error} onMouseDown={() => p.press("x")}>
                  x Reject →
                </text>
                <text fg={C.attention} onMouseDown={() => p.press("r")}>
                  r Refine →
                </text>
              </box>
              <text fg={C.dim} onMouseDown={() => p.press("backspace")}>
                Backspace clears a draft decision
              </text>
            </box>
          ) : e ? (
            <text fg={C.dim} style={{ flexShrink: 0 }}>
              {e.status === "refining" ? "Refining: its revision will return here." : "Settled: " + e.status}
            </text>
          ) : null}
        </box>
      </box>
      <box style={{ flexDirection: "column", flexShrink: 0, marginTop: 1 }}>
        <text fg={C.text}>
          {summary.accept} accept · {summary.reject} reject · {summary.refine} refine · {summary.pending} pending
        </text>
        {summary.hidden > 0 ? <text fg={C.attention}>{summary.hidden} hidden draft entries included in submission</text> : null}
        {r.error ? <text fg={C.error}>{r.error} · ⇧L reloads saved draft (discards local draft)</text> : null}
        {summary.invalid ? <text fg={C.error}>Draft is stale or Refine needs a comment. Reload or amend it.</text> : null}
        <box style={{ flexDirection: "row", gap: 3 }}>
          <text fg={r.busy ? C.dim : C.accent} onMouseDown={() => p.press("return")}>
            {r.busy ? "Saving…" : "Enter Submit review"}
          </text>
          <text fg={C.dim} onMouseDown={() => p.press("d")}>
            d Review all drafts
          </text>
        </box>
      </box>
    </box>
  )
}
