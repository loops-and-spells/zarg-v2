import { expect, spyOn, test } from "bun:test"
import { openBrowser } from "../src/browser"

// @scenario S-0139
test("the opener never kills a long-running default browser",async()=>{
  let finish!:(n:number)=>void,killed=false
  const exited=new Promise<number>(r=>{finish=r})
  const which=spyOn(Bun,"which").mockReturnValue("/fake/xdg-open")
  const spawn=spyOn(Bun,"spawn").mockReturnValue({exited,kill:()=>{killed=true;finish(1)},unref:()=>{}} as never)
  try {
    expect(await openBrowser("https://auth.invalid",20)).toBe(true)
    expect(killed).toBe(false)
  } finally {finish(0);which.mockRestore();spawn.mockRestore()}
},7000)
test("the opener rejects non-web URLs",async()=>{expect(await openBrowser("javascript:alert(1)")).toBe(false)})
