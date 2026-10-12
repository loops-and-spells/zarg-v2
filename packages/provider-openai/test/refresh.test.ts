import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { Effect, Redacted } from "effect"
import { makeAuthStore } from "@zarg/model"
import { makeOpenAI } from "../src"

// @scenario S-0139 S-0141
test("two clients refresh once and persist the complete issued credential; refusal never selects a manual key", async () => {
  const dir=await mkdtemp(join(tmpdir(),"zarg-openai-refresh-"))
  const original=globalThis.fetch
  let refreshes=0, refuse=false
  globalThis.fetch=Object.assign(async (input: any, init: any) => {
    expect(String(input)).toBe("https://auth.openai.com/api/accounts/oauth/token")
    refreshes++
    expect(init.body.get("client_id")).toBe("zt-issued-client")
    await Bun.sleep(30)
    return refuse ? new Response("zt-do-not-display-token",{status:401}) : Response.json({
      access_token:"zt-new-access",refresh_token:"zt-rotated-refresh",expires_in:3600,scope:"chatgpt.tokens.use.direct",
    })
  }, {preconnect:original.preconnect}) as typeof fetch
  try {
    const a=makeAuthStore(dir),b=makeAuthStore(dir)
    await a.modify("openai",()=>({mode:"browser",credential:{type:"oauth",access:"zt-expired",refresh:"zt-old-refresh",expires:0,clientId:"zt-issued-client",scopes:["chatgpt.tokens.use.direct"]}}))
    const clients=await Promise.all([a,b].map(s=>Effect.runPromise(makeOpenAI(s).connect({api_key:Redacted.make("zt-inactive-manual")}))))
    await Promise.all(clients.map(c=>Effect.runPromise(c.verify)))
    expect(refreshes).toBe(1)
    const saved=await makeAuthStore(dir).read("openai")
    expect(saved?.credential).toMatchObject({access:"zt-new-access",refresh:"zt-rotated-refresh",clientId:"zt-issued-client"})
    await a.modify("openai",r=>({...r!,credential:{...r!.credential!,expires:0}}))
    refuse=true
    const error=await Effect.runPromise(Effect.flip(clients[0]!.verify))
    expect(error.message).not.toContain("zt-do-not-display-token")
    expect((await a.read("openai"))?.mode).toBe("browser")
    await a.modify("openai",()=>({mode:"off"}))
    const before=refreshes
    expect(await Effect.runPromise(Effect.flip(clients[1]!.verify))).toMatchObject({kind:"config"})
    expect(refreshes).toBe(before)
  } finally {globalThis.fetch=original;await rm(dir,{recursive:true,force:true})}
},20_000)
