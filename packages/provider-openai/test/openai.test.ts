import { expect, test } from "bun:test"
import { Effect, Redacted, Stream } from "effect"
import type { AuthRecord, AuthStore } from "@zarg/model"
const load = async () => import("../src/index")
const memory = (): AuthStore => { let r: AuthRecord | undefined; return { read: async () => r, modify: async (_p,f) => (r = await f(r)), deviceId: async () => "00000000-0000-4000-8000-000000000000" } }

// @scenario S-0139 S-0141
test("OpenAI offers ChatGPT login; explicit logout never falls back to API keys", async () => {
  const module = await load().catch(() => ({} as any))
  expect(typeof module.makeOpenAI).toBe("function")
  const store = memory(), provider = module.makeOpenAI(store)
  expect(provider.auth.label).toBe("Sign in with ChatGPT")
  const c = await Effect.runPromise(provider.connect({ api_key: Redacted.make("zt-openai-manual"), base_url: "https://api.openai.com/v1" })) as any
  expect((await Effect.runPromise(c.models) as any[]).length).toBeGreaterThan(0)
  await store.modify("openai", () => ({ mode: "off" }))
  expect(await Effect.runPromise(Effect.flip(c.verify))).toMatchObject({ kind: "config" })
})

test("OpenAI Responses adapter sends tool context and returns text, tools and usage", async () => {
  const module = await load().catch(() => ({} as any))
  expect(typeof module.makeOpenAI).toBe("function")
  let request: any, authorization = ""
  const server = Bun.serve({hostname:"127.0.0.1",port:0,fetch: async req => {
    authorization = req.headers.get("authorization") ?? ""
    request = await req.json()
    const response = { id:"resp_test", model:"gpt-4.1", status:"completed", output: [{type:"message",id:"msg_test",role:"assistant",status:"completed",content:[{type:"output_text",text:"hello",annotations:[]}]}], usage:{input_tokens:4,output_tokens:2,total_tokens:6,input_tokens_details:{cached_tokens:0},output_tokens_details:{reasoning_tokens:0}} }
    const events = [
      {type:"response.created",response:{...response,status:"in_progress",output:[]}},
      {type:"response.output_item.added",output_index:0,item:{type:"message",id:"msg_test",role:"assistant",content:[]}},
      {type:"response.content_part.added",output_index:0,content_index:0,item_id:"msg_test",part:{type:"output_text",text:"",annotations:[]}},
      {type:"response.output_text.delta",output_index:0,content_index:0,item_id:"msg_test",delta:"hello"},
      {type:"response.completed",response},
    ]
    return new Response(events.map(e=>`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""),{headers:{"content-type":"text/event-stream"}})
  }})
  try {
    const p = module.makeOpenAI(memory())
    const c = await Effect.runPromise(p.connect({api_key:Redacted.make("zt-openai-key"),base_url:`${server.url}v1`})) as any
    const out = await Effect.runPromise(Stream.runCollect(c.stream({model:"gpt-4.1",messages:[{role:"user",content:"hello"}],tools:[{name:"read",description:"read a file",parameters:{type:"object",properties:{}}}]}))) as any[]
    expect(authorization).toBe("Bearer zt-openai-key")
    expect(request.tools[0].name).toBe("read")
    expect(out.find(e=>e.type==="text")?.delta).toBe("hello")
    expect(out.find(e=>e.type==="usage")?.usage.promptTokens).toBe(4)
    expect(out.at(-1)).toEqual({type:"done",finishReason:"stop"})
  } finally { server.stop(true) }
})
