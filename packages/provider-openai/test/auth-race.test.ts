import { expect, test } from "bun:test"
import { Effect, Redacted, Stream } from "effect"
import type { AuthStore } from "@zarg/model"
import { makeOpenAI } from "../src"

// @scenario S-0139
test("a mode switch during a request cannot send the browser token to a manual endpoint", async () => {
  let reads = 0, sent = ""
  const store: AuthStore = {
    read: async () => (++reads >= 2 ? {mode:"browser",credential:{type:"oauth",access:"zt-browser-never-to-proxy",refresh:"zt-refresh",expires:Date.now()+3600000,clientId:"zt-client",scopes:["chatgpt.tokens.use.direct"]}} : {mode:"manual"}),
    modify: async (_id,f) => await f(await store.read("openai")),
    deviceId: async () => crypto.randomUUID(),
  }
  const server = Bun.serve({hostname:"127.0.0.1",port:0,fetch:req=>{
    sent = req.headers.get("authorization") ?? ""
    return new Response("denied",{status:403})
  }})
  try {
    const c = await Effect.runPromise(makeOpenAI(store).connect({base_url:server.url.toString(),api_key:Redacted.make("zt-manual-key")}))
    await Effect.runPromise(Stream.runDrain(c.stream({model:"gpt-4.1",messages:[{role:"user",content:"test"}]})).pipe(Effect.ignore))
    expect(reads).toBe(1) // Request auth is frozen; streaming must not resolve a newer credential.
    expect(sent).toBe("Bearer zt-manual-key")
  } finally { server.stop(true) }
})
