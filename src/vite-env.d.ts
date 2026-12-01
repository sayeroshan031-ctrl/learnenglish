/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" turns on the paid-login gate. Unset/anything else: the app works exactly as before. */
  readonly VITE_PAID_LOGIN?: string
  /** Base URL of the paid-login server, e.g. https://zabanyar-api.liara.run */
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
