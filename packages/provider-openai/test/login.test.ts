import { expect, test } from "bun:test"
import { makeOpenAI } from "../src"
import type { AuthStore } from "@zarg/model"

// @scenario S-0139
test("ChatGPT uses zarg's installation identity and preserves the dynamically issued client", async () => {
  const fetchBefore=globalThis.fetch
  let authUrl="", request: URLSearchParams | undefined
  globalThis.fetch=Object.assign(async (input:any, init:any)=>{
    expect(String(input)).toBe("https://auth.openai.com/api/accounts/oauth/token")
    request=init.body
    return Response.json({access_token:"zt-login-access",refresh_token:"zt-login-refresh",id_token:"zt-id-token",expires_in:3600,scope:"openid chatgpt.tokens.use.direct"})
  },{preconnect:fetchBefore.preconnect}) as typeof fetch
  const id="00000000-0000-4000-8000-000000000001"
  const store: AuthStore={read:async()=>undefined,modify:async()=>{throw new Error("Only the host may commit login")},deviceId:async()=>id}
  const abort=new AbortController()
  try {
    const result=await makeOpenAI(store).auth!.login({},{
      signal:abort.signal,notify:e=>{authUrl=e.url ?? authUrl},
      prompt:async()=>{
        const u=new URL(authUrl),callback=new URL(u.searchParams.get("redirect_uri")!)
        expect(u.searchParams.get("agent_name_hint")).toBe("zarg")
        expect(u.searchParams.get("ext_agent_host_id")).toBe("urn:uuid:"+id)
        callback.searchParams.set("state",u.searchParams.get("state")!)
        callback.searchParams.set("code","zt-one-shot-code")
        callback.searchParams.set("client_id","zt-issued-registration")
        return callback.toString()
      },
    })
    expect(request?.get("client_id")).toBe("zt-issued-registration")
    expect(request?.get("code_verifier")?.length).toBeGreaterThan(30)
    expect(result.credential).toMatchObject({type:"oauth",access:"zt-login-access",refresh:"zt-login-refresh",clientId:"zt-issued-registration"})
  } finally {abort.abort();globalThis.fetch=fetchBefore}
})
