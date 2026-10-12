/** Open only an explicit authorization link, with argv (never a shell). */
export const openBrowser = async (value: string, handoffMs = 1_500): Promise<boolean> => {
  try {
    const url = new URL(value)
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return false
    const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? undefined : "xdg-open"
    if (!command || !Bun.which(command)) return false
    const proc = Bun.spawn([command, url.toString()], { stdin: "ignore", stdout: "ignore", stderr: "ignore" })
    // Some launchers remain attached to the browser. Never kill the user\'s browser.
    proc.unref()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([proc.exited.then(code => code === 0), new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(true), handoffMs) })])
    } finally { clearTimeout(timer) }
  } catch { return false }
}
