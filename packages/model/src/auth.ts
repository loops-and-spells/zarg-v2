/** UI-neutral provider login. Credentials never travel through view events. */
export interface AuthCredential {
  readonly type: "oauth" | "api_key"
  readonly access?: string
  readonly refresh?: string
  readonly expires?: number
  readonly key?: string
  readonly [key: string]: unknown
}
export interface AuthRecord {
  readonly mode: "browser" | "manual" | "off"
  /** Host connection generation; token refresh preserves it. */
  readonly revision?: string
  readonly credential?: AuthCredential
  readonly binding?: string
}
export interface AuthStore {
  read(provider: string): Promise<AuthRecord | undefined>
  modify(provider: string, f: (current: AuthRecord | undefined) => Promise<AuthRecord | undefined> | AuthRecord | undefined, options?: { readonly signal?: AbortSignal }): Promise<AuthRecord | undefined>
  deviceId(): Promise<string>
}
export interface AuthInteraction {
  readonly signal: AbortSignal
  readonly notify: (event: { type: string; url?: string; message?: string; instructions?: string }) => void
  readonly prompt: (prompt: { message: string; signal?: AbortSignal }) => Promise<string>
}
export interface ProviderAuth {
  readonly label: string
  readonly login: (settings: Readonly<Record<string, import("./config").ConfigValue>>, interaction: AuthInteraction) => Promise<AuthRecord>
}
