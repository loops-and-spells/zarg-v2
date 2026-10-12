import { expect, test } from "bun:test"
import type { AuthRecord, AuthStore, Provider } from "@zarg/model"

const load = async () => import("../src/provider-auth").catch(() => ({} as any))
const memory = (): AuthStore => { let r: AuthRecord | undefined; return {read:async()=>r,modify:async(_p,f)=>(r=await f(r)),deviceId:async()=>crypto.randomUUID()} }
const provider = (login: NonNullable<Provider["auth"]>["login"]): Provider => ({name:"fake",envKeys:[],schemaFile:"",settings:{},connect:()=>{throw 0},auth:{label:"Browser",login}})

// @scenario S-0139 S-0140 S-0141
test("pending authorization returns its link promptly; cancellation rejects late credentials", async () => {
  const api = await load()
  expect(typeof api.makeProviderAuth).toBe("function")
  const store = memory()
  await store.modify("fake",()=>({mode:"manual"}))
  let finish!: (r: AuthRecord) => void
  const p = provider(async (_s,i) => { i.notify({type:"auth_url",url:"https://login.invalid/start"}); return await new Promise(r=>{finish=r}) })
  const auth = api.makeProviderAuth(store, async()=>{}, ()=>{})
  const started = await auth.start(p,{})
  expect(started.openUrl).toBe("https://login.invalid/start")
  expect(auth.status("fake").pending).toBe(true)
  auth.cancel("fake")
  finish({mode:"browser",credential:{type:"api_key",key:"zt-late-secret"}})
  await Bun.sleep(10)
  expect(await store.read("fake")).toEqual({mode:"manual"})
  expect(auth.status("fake").pending).toBe(false)
  await auth.logout("fake")
  expect(await store.read("fake")).toMatchObject({mode:"off"})
  auth.close()
})

test("callback stays transient and successful login persists before announcing completion", async () => {
  const api = await load()
  expect(typeof api.makeProviderAuth).toBe("function")
  const store = memory(), snapshots: unknown[] = []
  const p = provider(async (_s,i) => {
    i.notify({type:"auth_url",url:"https://login.invalid/start"})
    const input = await i.prompt({message:"Paste redirect"})
    expect(input).toBe("zt-callback-secret")
    return {mode:"browser",credential:{type:"api_key",key:"zt-token-secret"}}
  })
  const auth = api.makeProviderAuth(store, async()=>{}, () => snapshots.push(auth.status("fake")))
  await auth.start(p,{})
  auth.input("fake","zt-callback-secret")
  for(let i=0;auth.status("fake").pending && i<100;i++)await Bun.sleep(5)
  expect((await store.read("fake"))?.mode).toBe("browser")
  expect(JSON.stringify(snapshots)).not.toContain("zt-")
  expect(auth.status("fake").message).toContain("Signed in")
  auth.close()
})
