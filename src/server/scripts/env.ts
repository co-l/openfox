/**
 * Environment handed to a script so it can talk back to the running server.
 *
 * A script that needs to ask the human a question calls `openfox ask ...`,
 * which needs to know which session to ask in and how to authenticate against
 * the local API. Those three values are exactly what we inject here — nothing
 * else leaks from the server process into the script's environment.
 */

import { currentSessionToken, requiresAuth } from '../auth.js'
import { getServerBaseUrl } from '../server-info.js'

export const SCRIPT_ASK_ENV = {
  serverUrl: 'OPENFOX_SERVER_URL',
  sessionId: 'OPENFOX_SESSION_ID',
  sessionToken: 'OPENFOX_SESSION_TOKEN',
} as const

/**
 * Build the extra environment for a script run bound to `sessionId`.
 * Returns an empty object when the server is not listening yet (the script
 * then simply cannot ask a question — the CLI reports that clearly).
 */
export async function buildScriptEnv(sessionId: string): Promise<Record<string, string>> {
  const baseUrl = getServerBaseUrl()
  if (!baseUrl) return {}

  const env: Record<string, string> = {
    [SCRIPT_ASK_ENV.serverUrl]: baseUrl,
    [SCRIPT_ASK_ENV.sessionId]: sessionId,
  }

  if (requiresAuth()) {
    const token = await currentSessionToken()
    if (token) env[SCRIPT_ASK_ENV.sessionToken] = token
  }

  return env
}
