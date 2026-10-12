import type { Context, Message, TSchema, Usage } from "@earendil-works/pi-ai"
import type { WireRequest } from "@zarg/model"

const empty: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
// @scenario S-0139
export const contextFor = (req: WireRequest): Context => ({
  messages: req.messages.map((m): Message => {
    if (m.role === "system") return { role: "system", content: m.content ?? "", timestamp: 0 }
    if (m.role === "user") return { role: "user", content: m.content ?? "", timestamp: 0 }
    if (m.role === "tool") return { role: "toolResult", toolCallId: m.toolCallId ?? "", toolName: m.name ?? req.messages.flatMap(x => x.toolCalls ?? []).find(t => t.id === m.toolCallId)?.function.name ?? "tool", content: [{ type: "text", text: m.content ?? "" }], isError: false, timestamp: 0 }
    return { role: "assistant", api: "openai-responses", provider: "openai", model: req.model, timestamp: 0, usage: empty, stopReason: m.toolCalls?.length ? "toolUse" : "stop", content: [
      ...(m.content ? [{ type: "text" as const, text: m.content }] : []),
      ...(m.toolCalls ?? []).map(t => ({ type: "toolCall" as const, id: t.id, name: t.function.name, arguments: JSON.parse(t.function.arguments) })),
    ] }
  }),
  ...(req.tools ? { tools: req.tools.map(t => ({ ...t, parameters: t.parameters as TSchema })) } : {}),
})
