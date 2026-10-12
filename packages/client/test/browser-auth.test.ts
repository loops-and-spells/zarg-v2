import { expect, test } from "bun:test"
import { Effect } from "effect"
import { makeSession, type Client } from "../src"

// @scenario S-0139
test("only an explicit setup action opens the browser; failed opener retains a usable link", async () => {
  const opened: string[] = []
  const client = { act: () => Effect.succeed({notice:"Waiting for approval",openUrl:"https://auth.invalid/start?state=test"}) } as unknown as Client
  const s = makeSession({client,threadId:"main",openUrl:async (url:string)=>{opened.push(url);return false}} as any)
  await s.act("core:setup","browser",undefined,[])
  expect(opened).toEqual(["https://auth.invalid/start?state=test"])
  expect(s.state().notice).toContain("https://auth.invalid/start?state=test")
  s.close()
})
test("a plugin action cannot use setup's browser-opening capability", async () => {
  const opened: string[] = []
  const client = { act: () => Effect.succeed({notice:"normal",openUrl:"https://auth.invalid/start"}) } as unknown as Client
  const s = makeSession({client,threadId:"main",openUrl:async (url:string)=>{opened.push(url);return true}} as any)
  await s.act("plugin","browser",undefined,[])
  expect(opened).toEqual([])
})
