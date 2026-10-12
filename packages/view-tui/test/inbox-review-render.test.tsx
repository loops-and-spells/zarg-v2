import { expect, test } from "bun:test"
import { testRender } from "@opentui/react/test-utils"
import type { Topic } from "@zarg/client"
import { InboxReview } from "../src/inbox-review"
import { initialUi } from "../src/view"
const topic: Topic = {
  id: "T-1",
  kind: "feedback",
  title: "Review findings",
  why: "review",
  from: { plugin: "backlog" },
  about: [],
  blocking: false,
  messages: [],
  state: "open",
  created: 1,
  updated: 1,
  review: [
    {
      id: "F-1",
      version: "v1",
      ref: "gherkin/scenario:S-1",
      title: "Missing denial",
      note: "Explain what happens after denial.",
      kind: "gap",
      severity: "high",
      created: 1,
      updated: 1,
      status: "pending",
      history: [],
    },
  ],
}
test("a long draft comment cannot push decisions and Submit off the narrow screen", async () => {
  const ui = {
    ...initialUi,
    inbox: {
      ...initialUi.inbox,
      reviews: { "T-1": { draft: { revision: 1, entries: [{ id: "F-1", version: "v1", comment: "Keep this context. ".repeat(150) }] } } },
    },
  }
  const t = await testRender(<InboxReview topic={topic} ui={ui} width={60} press={() => {}} select={() => {}} />, {
    width: 60,
    height: 30,
    exitOnCtrlC: false,
    exitSignals: [],
  })
  try {
    await t.renderOnce()
    const frame = t.captureCharFrame()
    expect(frame).toContain("a Accept")
    expect(frame).toContain("Submit review")
  } finally {
    t.renderer.destroy()
  }
})
// @scenario S-0134 S-0138
for (const width of [96, 60])
  test("review draws comment above actions at " + width + " columns", async () => {
    const t = await testRender(<InboxReview topic={topic} ui={initialUi} width={width} press={() => {}} select={() => {}} />, {
      width,
      height: 30,
      exitOnCtrlC: false,
      exitSignals: [],
    })
    try {
      await t.renderOnce()
      const frame = t.captureCharFrame()
      expect(frame).toContain("Needs review")
      expect(frame).toContain("Priority first")
      expect(frame).toContain("Comment")
      expect(frame).toContain("Accept")
      expect(frame).toContain("Submit review")
      expect(frame.indexOf("Comment")).toBeLessThan(frame.indexOf("a Accept"))
    } finally {
      t.renderer.destroy()
    }
  })
