import { expect, test } from "bun:test"
import type { AuthRecord, AuthStore, Provider } from "@zarg/model"
import { makeProviderAuth } from "../src/provider-auth"

// @scenario S-0139 S-0141
test("a login started in another core cannot undo a completed logout",async()=>{
  let record:AuthRecord|undefined={mode:"manual"},finish!:(r:AuthRecord)=>void
  const store:AuthStore={read:async()=>record,modify:async(_id,f)=>(record=await f(record)),deviceId:async()=>crypto.randomUUID()}
  const provider:Provider={name:"fake",settings:{},envKeys:[],schemaFile:"",connect:()=>{throw 0},auth:{label:"Browser",login:async(_s,i)=>{i.notify({type:"auth_url",url:"https://auth.invalid"});return new Promise(r=>{finish=r})}}}
  const left=makeProviderAuth(store,async()=>{},()=>{}),right=makeProviderAuth(store,async()=>{},()=>{})
  await left.start(provider,{})
  await right.logout("fake")
  finish({mode:"browser",credential:{type:"api_key",key:"zt-stale-token"}})
  await Bun.sleep(10)
  expect((await store.read("fake"))?.mode).toBe("off")
  left.close();right.close()
})
