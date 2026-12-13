/**
 * Server network identity.
 *
 * Scripts run as child processes and talk back to the server over HTTP (to ask
 * the human a question). They need the base URL of the very process that
 * spawned them, which is only known once `listen()` succeeded — hence this
 * small registry instead of re-deriving the port from config.
 */

let baseUrl: string | null = null

export function setServerBaseUrl(url: string): void {
  baseUrl = url.replace(/\/$/, '')
}

/** Base URL of the running server, or null before it started listening. */
export function getServerBaseUrl(): string | null {
  return baseUrl
}
