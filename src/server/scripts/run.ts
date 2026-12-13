/**
 * Run a stored script and surface the execution in the session conversation.
 */

import { serverT } from '../i18n.js'
import type { SessionManager } from '../session/index.js'
import { executeShellCommand } from '../workflows/shell.js'
import { buildScriptEnv } from './env.js'
import type { ScriptDefinition } from './types.js'

/** Colour used for script messages in the chat feed. */
export const SCRIPT_MESSAGE_COLOR = '#22c55e'

export interface ScriptRunResult {
  exitCode: number
  stdout: string
  stderr: string
  success: boolean
}

interface RunScriptOptions {
  sessionManager: SessionManager
  sessionId: string
  script: ScriptDefinition
  command: string
  params: Record<string, string>
}

/**
 * Append a message to the session and push `session_updated` so every client
 * subscribed to that session re-renders the conversation.
 */
function appendMessage(
  sessionManager: SessionManager,
  sessionId: string,
  content: string,
  messageKind: 'auto-prompt' | 'correction',
): void {
  sessionManager.addMessage(sessionId, {
    role: 'user',
    content,
    isSystemGenerated: true,
    messageKind,
    metadata: { type: 'script', name: 'Script', color: SCRIPT_MESSAGE_COLOR },
  })
  // `addMessage` only emits `message_added`; the WebSocket layer rebuilds the
  // conversation from `session_updated`, which is what this emits.
  sessionManager.emitBranchChange(sessionId)
}

/**
 * Execute the script in the session workdir, echoing the command and its
 * output into the conversation as system messages. Returns the raw result.
 */
export async function runScriptInSession(options: RunScriptOptions): Promise<ScriptRunResult> {
  const { sessionManager, sessionId, script, command } = options
  const workdir = sessionManager.getEffectiveWorkdir(sessionId)

  const runningContent = serverT(
    {
      en: 'Running script `{{name}}`:\n```\n{{command}}\n```',
      fr: 'Exécution du script `{{name}}` :\n```\n{{command}}\n```',
    },
    { name: script.metadata.id, command },
  )
  appendMessage(sessionManager, sessionId, runningContent, 'auto-prompt')

  // Scripts may ask the human a question mid-run (`openfox ask ...`). The
  // helper needs the server URL, the target session and — when a password is
  // set — a session token; nothing else is injected into the child.
  const env = await buildScriptEnv(sessionId)

  const result = await executeShellCommand(
    command,
    workdir,
    script.metadata.timeout ?? 60_000,
    undefined,
    Object.keys(env).length > 0 ? { env } : undefined,
  )

  const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim()
  const outputContent = output
    ? serverT(
        { en: 'Exit code: {{code}}\n```\n{{output}}\n```', fr: 'Code de sortie : {{code}}\n```\n{{output}}\n```' },
        { code: result.exitCode, output: output.slice(0, 10000) },
      )
    : serverT({ en: 'Exit code: {{code}}', fr: 'Code de sortie : {{code}}' }, { code: result.exitCode })
  appendMessage(sessionManager, sessionId, outputContent, 'correction')

  return result
}
