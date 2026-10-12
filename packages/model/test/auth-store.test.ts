import { expect, test } from "bun:test"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as api from "../src"

// @scenario S-0139 S-0141
test("auth records are encrypted, durable, isolated, and serialize rotating credentials", async () => {
  expect(typeof (api as any).makeAuthStore).toBe("function")
  const dir = await mkdtemp(join(tmpdir(), "zarg-auth-test-"))
  try {
    const learned: string[] = []
    const a = (api as any).makeAuthStore(dir, (value: string) => learned.push(value)), b = (api as any).makeAuthStore(dir)
    expect(await a.read("test-provider")).toBeUndefined()
    const token = "zt-auth-private-token"
    await a.modify("test-provider", () => ({ mode: "browser", credential: { type: "oauth", access: token, refresh: token, expires: 1, count: 0 } }))
    expect((await b.read("test-provider")).credential.access).toBe(token)
    expect(learned).toContain(token)
    const file = join(dir, "auth", "test-provider", ".env.local")
    expect(await readFile(file, "utf8")).not.toContain(token)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    await Promise.all([a,b].map(s => s.modify("test-provider", async (r: any) => {
      await Bun.sleep(20)
      return { ...r, credential: { ...r.credential, count: r.credential.count + 1 } }
    })))
    expect((await a.read("test-provider")).credential.count).toBe(2)
    const code = `import { makeAuthStore } from "./src/auth-store"; await makeAuthStore(${JSON.stringify(dir)}).modify("test-provider", async r => { await Bun.sleep(40); return {...r, credential: {...r.credential, count:r.credential.count+1}} });`
    const children = [0,1].map(() => Bun.spawn([process.execPath, "-e", code], { cwd: join(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" }))
    const exits = await Promise.all(children.map(async p => { await Promise.all([new Response(p.stdout).text(),new Response(p.stderr).text()]); return await p.exited }))
    expect(exits).toEqual([0,0])
    expect((await a.read("test-provider")).credential.count).toBe(4)
    expect(await a.deviceId()).toBe(await b.deviceId())
    await b.modify("test-provider", () => ({ mode: "off" }))
    expect(await a.read("test-provider")).toEqual({ mode: "off" })
    expect(await a.read("other-provider")).toBeUndefined()
    await expect(a.read("../escape")).rejects.toThrow()
  } finally { await rm(dir, { recursive: true, force: true }) }
}, 20_000)
