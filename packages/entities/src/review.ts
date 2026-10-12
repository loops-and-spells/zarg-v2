import { Schema } from "effect"

/** Structured, versioned review of an entity. Shared by owners, the inbox and its clients. */
export const ReviewDecision = Schema.Literals(["accept", "reject", "refine"])
export const ReviewChoice = Schema.Struct({ id: Schema.String, version: Schema.String, decision: Schema.optionalKey(ReviewDecision), comment: Schema.String })
export type ReviewChoice = typeof ReviewChoice.Type
export const ReviewHistory = Schema.Struct({
  version: Schema.String,
  note: Schema.String,
  comment: Schema.String,
  decision: Schema.optionalKey(ReviewDecision),
  at: Schema.Number,
})
export const ReviewEntry = Schema.Struct({
  id: Schema.String,
  version: Schema.String,
  ref: Schema.String,
  title: Schema.String,
  kind: Schema.String,
  severity: Schema.Literals(["high", "medium", "low"]),
  note: Schema.String,
  created: Schema.Number,
  updated: Schema.Number,
  status: Schema.Literals(["pending", "accepted", "rejected", "refining"]),
  history: Schema.Array(ReviewHistory),
  notice: Schema.optionalKey(Schema.String),
})
export type ReviewEntry = typeof ReviewEntry.Type
export type ReviewDraft = { readonly revision: number; readonly entries: ReadonlyArray<ReviewChoice> }
export const ReviewChoices = Schema.Array(ReviewChoice)
export const ReviewEntries = Schema.Array(ReviewEntry)
