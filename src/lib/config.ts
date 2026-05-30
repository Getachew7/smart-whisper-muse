/**
 * Frontend runtime config.
 *
 * The backend base URL is read from VITE_API_URL (see .env). It defaults to
 * the local FastAPI dev server. This is PUBLIC config — it ships to the
 * browser — which is fine: the URL isn't a secret. The Google API key lives
 * only in the *backend's* .env and never reaches the client.
 */

export const API_URL: string =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ??
  "http://localhost:8000";
