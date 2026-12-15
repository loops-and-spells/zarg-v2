/// <reference types="bun" />
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
const dir = import.meta.dir
const info = await Bun.file(join(dir, "state/server-info")).json()
const profile = mkdtempSync(join(tmpdir(), "inbox-change-review-browser-"))
const chrome = Bun.spawn(["/home/demiurge/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome", "--headless", "--no-sandbox", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdout: "ignore", stderr: "inherit" })
let ws: WebSocket | undefined
const results: string[] = []
try {
  const portFile = Bun.file(join(profile, "DevToolsActivePort"))
  let port = ""
  for (let n=0;n<100;n++) {
    if (await portFile.exists()) port = (await Bun.file(join(profile, "DevToolsActivePort")).text()).split("\n")[0] ?? ""
    if (/^\d+$/.test(port)) break
    await Bun.sleep(50)
  }
  if (!port) throw new Error("browser did not publish its debugging port")
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as Array<{type:string;webSocketDebuggerUrl:string}>
  ws = new WebSocket(targets.find(t=>t.type==="page")!.webSocketDebuggerUrl)
  await new Promise<void>((resolve,reject)=>{ ws!.onopen=()=>resolve();ws!.onerror=reject })
  let next=0
  const pending=new Map<number,{resolve:(v:any)=>void;reject:(e:unknown)=>void}>()
  ws.onmessage=e=>{const m=JSON.parse(String(e.data));const p=pending.get(m.id);if(p){pending.delete(m.id);if(m.error)p.reject(m.error);else p.resolve(m.result)}}
  const call=(method:string,params:unknown={})=>new Promise<any>((resolve,reject)=>{const id=++next;pending.set(id,{resolve,reject});ws!.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(pending.delete(id))reject(new Error(`timeout: ${method}`))},10000).unref()})
  const evaluate=async(expression:string)=>{const r=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value}
  const assert=async(name:string,expression:string)=>{if(!await evaluate(expression))throw new Error(name);results.push(name)}
  await call("Emulation.setDeviceMetricsOverride",{width:1440,height:1100,deviceScaleFactor:1,mobile:false})
  await call("Page.navigate",{url:info.url})
  for(let n=0;n<100;n++){if(await evaluate('!!document.getElementById("submit")'))break;await Bun.sleep(50)}
  await assert("Initial review has six entries and no submitted decisions",'document.querySelectorAll(".entry").length===6 && document.getElementById("submit").disabled')
  await assert("No horizontal overflow at desktop size",'document.documentElement.scrollWidth <= innerWidth')
  const shot=async(name:string)=>{const r=await call("Page.captureScreenshot",{format:"png",captureBeyondViewport:true});await Bun.write(join(dir,`inbox-change-review-${name}.png`),Buffer.from(r.data,"base64"))}
  await shot("initial")
  await evaluate('document.getElementById("example").click()')
  await assert("Accept, reject and refinement remain drafts before submission",'document.getElementById("counts").textContent==="1 accept · 1 reject · 1 refine" && document.querySelectorAll(".entry[data-status=planning]").length===0')
  await evaluate('document.getElementById("comment").value="";document.getElementById("comment").dispatchEvent(new Event("input"))')
  await assert("Refine requires a nonblank comment",'document.getElementById("submit").disabled')
  await evaluate('document.getElementById("comment").value="Keep other sections visible; scroll the report.";document.getElementById("comment").dispatchEvent(new Event("input"))')
  await shot("staged")
  await evaluate('document.getElementById("submit").click()')
  await assert("Submission plans accepted entries, dismisses rejected entries and queues refinement",'document.querySelectorAll(".entry[data-status=planning]").length===1 && document.querySelectorAll(".entry[data-status=rejected]").length===1 && document.querySelectorAll(".entry[data-status=refining]").length===1')
  await evaluate('document.getElementById("return").click()')
  await assert("Returned revision needs review without reopening settled siblings",'document.querySelectorAll(".entry[data-status=returned]").length===1 && document.querySelectorAll(".entry[data-status=planning]").length===1 && document.querySelectorAll(".entry[data-status=rejected]").length===1 && document.getElementById("version").textContent==="Revision 2"')
  await assert("Earlier wording and its comment remain visible",'document.getElementById("prior").textContent.includes("Keep other sections visible; scroll the report.") && document.getElementById("prior").textContent.includes("Previous finding")')
  await shot("returned")
  await call("Emulation.setDeviceMetricsOverride",{width:720,height:1000,deviceScaleFactor:1,mobile:false})
  await assert("No horizontal overflow at narrow size",'document.documentElement.scrollWidth <= innerWidth')
  await shot("narrow")
  await Bun.write(join(dir,"inbox-change-review-checks.json"),JSON.stringify({status:"passed",checks:results},null,2))
  console.log(JSON.stringify({status:"passed",checks:results},null,2))
} finally { ws?.close();chrome.kill();await chrome.exited }
