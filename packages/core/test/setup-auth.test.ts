import { expect, test } from "bun:test"
import { Effect } from "effect"
import { makeSetup } from "../src/setup"
import type { AuthRecord, AuthStore } from "@zarg/model"

// @scenario S-0139 S-0140 S-0141
test("provider login UI offers manual and browser, cancels promptly, never changes roles or warms", async () => {
  let record: AuthRecord | undefined, warm = 0
  const store: AuthStore = {read:async()=>record,modify:async(_p,f)=>(record=await f(record)),deviceId:async()=>crypto.randomUUID()}
  const events: any[] = []
  const provider: any = {name:"fake",envKeys:[],settings:{},schemaFile:"",auth:{label:"Sign in with ChatGPT",login:async (_s:any,i:any)=>{
    i.notify({type:"auth_url",url:"https://auth.invalid/start"})
    await i.prompt({message:"Paste redirect"})
    return {mode:"browser",credential:{type:"api_key",key:"zt-setup-private"}}
  }}}
  const roles = {default:"router:keep",decision:"router:judge"}
  const config: any = {providers:{fake:{}},roles}
  const setup = makeSetup({
    providers:[provider], authStore:store, config, paused:()=>true,
    env:{fields:()=>Effect.succeed([]),lookup:()=>Effect.succeed(undefined)} as any,
    secrets:{} as any, ensureUserSchema:Effect.void,secretsChanged:Effect.void,reloadConfig:Effect.void,
    writeUserConfig:()=>Effect.succeed(undefined),restoreUserConfig:()=>Effect.void,
    model:{client:()=>Effect.succeed({verify:Effect.void}),list:()=>Effect.succeed([]),reconnect:Effect.void,warm:()=>Effect.sync(()=>{warm++})} as any,
    agentEvents:(_p,e)=>events.push(e),onDefault:Effect.sync(()=>{warm++;return true}),
  })
  const run = <A>(e: Effect.Effect<A,unknown>)=>Effect.runPromise(e)
  await run(setup.open("providers"))
  await run(setup.act("login",["fake"],undefined))
  const section = ()=>events.filter(e=>e.section==="authentication").at(-1)?.data
  expect(section()?.actions).toContain("browser")
  expect(section()?.actions).toContain("auth-manual")
  const started = await run(setup.act("browser",[],undefined)) as any
  expect(started.openUrl).toBe("https://auth.invalid/start")
  await run(setup.act("back",[],undefined))
  expect(await store.read("fake")).toBeUndefined()
  await run(setup.act("login",["fake"],undefined))
  await run(setup.act("browser",[],undefined))
  await run(setup.act("auth-input",["callback"],"zt-callback-secret"))
  for(let n=0;!record && n<100;n++) await Bun.sleep(5)
  expect(record?.mode).toBe("browser")
  expect(JSON.stringify(events)).not.toContain("zt-")
  expect(JSON.stringify(events)).not.toContain("https://auth.invalid")
  await run(setup.act("auth-logout",[],undefined))
  expect((await store.read("fake"))?.mode).toBe("off")
  expect(config.roles).toEqual(roles)
  expect(warm).toBe(0)
  setup.close()
})
