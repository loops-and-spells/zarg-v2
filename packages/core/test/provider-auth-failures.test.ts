import { expect, test } from "bun:test"
import type { AuthRecord, AuthStore, Provider } from "@zarg/model"
import { makeProviderAuth } from "../src/provider-auth"
const memory=():AuthStore=>{let r:AuthRecord|undefined={mode:"manual"};return{read:async()=>r,modify:async(_id,f)=>(r=await f(r)),deviceId:async()=>crypto.randomUUID()}}
const provider=(login:NonNullable<Provider["auth"]>["login"]):Provider=>({name:"fake",settings:{},envKeys:[],schemaFile:"",connect:()=>{throw 0},auth:{label:"Browser",login}})

// @scenario S-0139 S-0140
test("failed connection commit preserves old credentials and hides upstream secrets",async()=>{
  const store=memory(), auth=makeProviderAuth(store,async()=>{throw new Error("zt-secret-error")},()=>{})
  const result=await auth.start(provider(async()=>({mode:"browser",credential:{type:"api_key",key:"zt-new"}})),{})
  expect(result.notice).not.toContain("zt-secret")
  expect(result.notice).toContain("failed")
  expect(await store.read("fake")).toEqual({mode:"manual"})
  auth.close()
})
test("deadline aborts the prompt, releases the attempt and preserves the old connection",async()=>{
  const store=memory(),auth=makeProviderAuth(store,async()=>{},()=>{},10)
  let signal:AbortSignal|undefined
  await auth.start(provider(async(_s,i)=>{signal=i.signal;i.notify({type:"auth_url",url:"https://login.invalid"});await i.prompt({message:"code"});throw 0}),{})
  await Bun.sleep(30)
  expect(signal?.aborted).toBe(true)
  expect(auth.status("fake").pending).toBe(false)
  expect(auth.status("fake").message).toContain("expired")
  expect(await store.read("fake")).toEqual({mode:"manual"})
  auth.close()
})
