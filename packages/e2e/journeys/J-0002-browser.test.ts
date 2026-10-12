import { afterAll, expect } from "bun:test"
import { chmodSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { command, journey, termOf } from "../src"

let calls = 0, warms = 0, exchanges = 0
const codes = new Map<string,string>()
const router = Bun.serve({hostname:"127.0.0.1",port:0,fetch:async req=>{
  const u = new URL(req.url)
  if(u.pathname==="/api/v1/models") return Response.json({data:[{id:"keep",context_length:32768,supported_parameters:["tools"]}]})
  if(u.pathname==="/auth") {
    const code = crypto.randomUUID(), callback = new URL(u.searchParams.get("callback_url")!)
    codes.set(code,u.searchParams.get("code_challenge")!)
    callback.searchParams.set("state",u.searchParams.get("state")!)
    callback.searchParams.set("code",code)
    return Response.json({callback:callback.toString()})
  }
  if(u.pathname==="/api/v1/auth/keys") {
    const body = await req.json() as any
    const challenge=Buffer.from(new Bun.CryptoHasher("sha256").update(body.code_verifier).digest()).toString("base64url")
    if(codes.get(body.code)!==challenge)return new Response("",{status:403})
    codes.delete(body.code);exchanges++
    return Response.json({key:"zr-browser-proof-only"})
  }
  if(u.pathname==="/admin/warm")warms++
  if(u.pathname==="/api/v1/chat/completions"||u.pathname==="/api/v1/systemone")calls++
  return new Response("",{status:404})
}})
afterAll(()=>router.stop(true))
const seed = `[providers.zarg-router]\nbase_url = "http://127.0.0.1:${router.port}/api/v1"\n[roles]\ndefault = "zarg-router:keep"\ndecision = "zarg-router:keep"\n[reconcile]\nenabled = false\n`
const wait = async (f:()=>boolean) => {for(let n=0;n<200;n++){if(f())return;await Bun.sleep(50)}throw new Error("authorization did not complete")}
journey("J-0002",{tier:"fast",seed:{".zarg/config.toml":seed}},proves=>{
  proves("S-0139",async s=>{
    const bin=join(s.w.home,"bin");mkdirSync(bin)
    writeFileSync(join(bin,"xdg-open"),'#!/bin/sh\nprintf "%s" "$1" > "$HOME/auth-url"\n');chmodSync(join(bin,"xdg-open"),0o700)
    ;(s.w.env as Record<string,string>).PATH=bin+":"+s.w.env.PATH
    let t=await s.open(["--yolo"])
    await t.waitFor("Plugin backlog wants to load",20000)
    await t.choose("Allow all 4 of zarg's own","right","Plugin backlog wants to load")
    for(let n=0;n<3;n++){t.press("esc");await Bun.sleep(200)}
    await command(t,"/providers")
    await t.waitFor("▍zarg-router")
    t.press("enter")
    await t.waitFor("▍Sign in through browser")
    expect(t.screen()).toContain("Use manual credentials")
    t.press("l")
    await t.waitFor("Waiting for browser approval")
    await wait(()=>existsSync(join(s.w.home,"auth-url")))
    const url=readFileSync(join(s.w.home,"auth-url"),"utf8")
    const response=await fetch(url).then(r=>r.json()) as {callback:string}
    expect((await fetch(response.callback)).status).toBe(200)
    await t.waitFor("Signed in",15000)
    const stored=join(s.w.userDir,"auth/zarg-router/.env.local")
    expect(readFileSync(stored,"utf8")).not.toContain("zr-browser-proof-only")
    expect(readFileSync(join(s.w.project,".zarg/config.toml"),"utf8")).toBe(seed)
    expect(calls).toBe(0);expect(warms).toBe(0);expect(exchanges).toBe(1)
    s.note("buffer","browser login, encrypted save, unchanged roles, no inference",t.screen())
    await t.exit();t=await s.open(["--yolo"])
    await command(t,"/providers");await t.waitFor("▍zarg-router");t.press("enter")
    await t.waitFor("Browser login saved",15000)
    expect(t.screen()).toContain("Sign out")
  })
  proves("S-0140",async s=>{
    const t=termOf(s.term,"S-0140"),stored=join(s.w.userDir,"auth/zarg-router/.env.local"),before=readFileSync(stored,"utf8")
    await t.waitFor("▍Sign in through browser")
    t.press("l")
    await t.waitFor("Waiting for browser approval")
    t.press("esc")
    await t.waitFor("▍zarg-router")
    t.press("enter")
    await t.waitFor("Sign-in cancelled")
    expect(readFileSync(stored,"utf8")).toBe(before)
    expect(exchanges).toBe(1);expect(calls).toBe(0);expect(warms).toBe(0)
  })
  proves("S-0141",async s=>{
    const t=termOf(s.term,"S-0141")
    const pi=join(s.w.home,".pi/agent");mkdirSync(pi,{recursive:true});writeFileSync(join(pi,"auth.json"),"pi-credential-sentinel")
    await t.click("Sign out")
    await t.waitFor("Signed out")
    expect(readFileSync(join(pi,"auth.json"),"utf8")).toBe("pi-credential-sentinel")
    expect(t.screen()).toContain("Use manual credentials")
    expect(calls).toBe(0);expect(warms).toBe(0)
    s.note("buffer","local logout does not affect Pi or resume the core",t.screen())
    t.press("esc");await t.waitFor("▍zarg-router")
    t.press("down");await t.waitFor("▍openrouter")
    t.press("down");await t.waitFor("▍openai")
    t.press("enter");await t.waitFor("Sign in with ChatGPT")
    await t.waitFor("OPENAI_API_KEY")
    expect(t.screen()).toContain("Use manual credentials")
    expect(calls).toBe(0);expect(warms).toBe(0)
    s.note("buffer","OpenAI offers ChatGPT browser login alongside manual settings",t.screen())
  })
})
