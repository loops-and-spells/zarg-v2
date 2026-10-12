import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { lock } from "proper-lockfile"
import { internal } from "varlock"
import type { AuthRecord, AuthStore } from "./auth"

const NAME = "ZARG_MANAGED_PROVIDER_CREDENTIAL"
const cli = join(dirname(Bun.resolveSync("varlock/package.json", import.meta.dir)), "bin", "cli.js")
const schema = `# @defaultSensitive=true\n# ---\n${NAME}=\n`
const valid = (r: unknown): r is AuthRecord => typeof r === "object" && r !== null && ["browser", "manual", "off"].includes((r as AuthRecord).mode)

// @scenario S-0139 S-0141
/** Dedicated encrypted backing files: manual settings cannot race a token rotation. */
export const makeAuthStore = (userDir: string, remember: (value: string) => void = () => {}): AuthStore => {
  const learn = (record: AuthRecord) => {
    for (const field of ["access", "refresh", "key"]) {
      const value = record.credential?.[field]
      if (typeof value === "string" && value) remember(value)
    }
  }
  const root = join(userDir, "auth")
  const directory = (provider: string) => {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(provider)) throw new Error("Invalid authentication provider")
    return join(root, provider)
  }
  const read = async (provider: string): Promise<AuthRecord | undefined> => {
    const dir = directory(provider)
    if (!(await Bun.file(join(dir, ".env.local")).exists())) return undefined
    // Never let an ambient variable substitute a different account for the user-owned record.
    if (process.env[NAME] !== undefined) throw new Error("Managed authentication cannot be overridden by the environment")
    try {
      const graph = await internal.loadVarlockEnvGraph({ entryFilePaths: [dir], skipCache: true })
      await graph.resolveEnvValues()
      const value = graph.configSchema[NAME]?.resolvedValue
      if (typeof value !== "string") throw new Error()
      const record: unknown = JSON.parse(value)
      if (!valid(record)) throw new Error()
      learn(record)
      return record
    } catch { throw new Error("Could not read encrypted provider login; reconnect in /providers") }
  }
  return {
    read,
    modify: async (provider, f, options) => {
      const dir = directory(provider)
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const release = await lock(dir, { realpath: false, retries: { retries: 300, minTimeout: 20, maxTimeout: 100 }, stale: 30_000 })
      try {
        await writeFile(join(dir, ".env.schema"), schema, { mode: 0o600 })
        const before = await read(provider)
        const next = await f(before)
        if (next === undefined) return before
        if (!valid(next)) throw new Error("Invalid provider credential record")
        learn(next)
        const proc = Bun.spawn([process.execPath, cli, "encrypt"], { stdin: new TextEncoder().encode(JSON.stringify(next)), stdout: "pipe", stderr: "pipe" })
        const [out, , code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
        const encrypted = /varlock\("local:[^"]+"\)/.exec(out)?.[0]
        if (code !== 0 || !encrypted) throw new Error("Could not encrypt provider login")
        const tmp = join(dir, `.env.${crypto.randomUUID()}.tmp`)
        await writeFile(tmp, `${NAME}=${encrypted}\n`, { mode: 0o600 })
        if (options?.signal?.aborted) { await import("node:fs/promises").then(fs => fs.unlink(tmp)); options.signal.throwIfAborted() }
        await rename(tmp, join(dir, ".env.local"))
        return next
      } finally { await release() }
    },
    deviceId: async () => {
      await mkdir(root, { recursive: true, mode: 0o700 })
      const file = join(root, "device-id")
      try { await writeFile(file, crypto.randomUUID(), { flag: "wx", mode: 0o600 }) }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e }
      const id = (await readFile(file, "utf8")).trim()
      if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("Invalid zarg installation identity")
      return id
    },
  }
}
