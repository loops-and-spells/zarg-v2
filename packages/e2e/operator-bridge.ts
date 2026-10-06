// A throwaway bridge: one real zarg TUI (real HOME and config) on a PTY, driven over HTTP by an operator script.
import { Terminal } from "@xterm/headless"
import { MAIN } from "./src/world"
import { keyBytes } from "./src/term"

const cwd = process.argv[2]!
const port = Number(process.argv[3] ?? 7531)
const term = new Terminal({ cols: 140, rows: 45, allowProposedApi: true })
const proc = Bun.spawn([process.execPath, MAIN], { cwd, env: { ...process.env, TERM: "xterm-256color" }, terminal: { cols: 140, rows: 45, data: (_t, b) => term.write(new TextDecoder().decode(b)) } })
const screen = () => { const b = term.buffer.active; return Array.from({ length: 45 }, (_, y) => b.getLine(b.viewportY + y)?.translateToString(true) ?? "").join("\n") }
Bun.serve({ port, hostname: "127.0.0.1", fetch: async (req) => {
  const u = new URL(req.url)
  if (u.pathname === "/screen") return new Response(screen())
  if (u.pathname === "/type") { proc.terminal!.write(u.searchParams.get("t") ?? ""); return new Response("ok") }
  if (u.pathname === "/press") { for (const k of decodeURIComponent((u.search.match(/[?&]k=([^&]*)/)?.[1] ?? "")).split(",")) { proc.terminal!.write(keyBytes(k)); await Bun.sleep(150) } return new Response("ok") }
  if (u.pathname === "/quit") { proc.terminal!.write(keyBytes("ctrl+d")); setTimeout(() => process.exit(0), 3000); return new Response("bye") }
  return new Response("?", { status: 404 })
} })
await proc.exited
process.exit(0)
