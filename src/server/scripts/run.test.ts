/**
 * Script Run Tests
 *
 * Verifies that launching a script from a session echoes the command and its
 * output into the conversation, and that the run is still returned to the
 * caller.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../workflows/shell.js', () => ({
  executeShellCommand: vi.fn(async () => ({ stdout: 'out\n', stderr: '', exitCode: 0, success: true })),
}))

vi.mock('./env.js', () => ({
  buildScriptEnv: vi.fn(async () => ({})),
}))

import { runScriptInSession, SCRIPT_MESSAGE_COLOR } from './run.js'
import { executeShellCommand } from '../workflows/shell.js'
import { buildScriptEnv } from './env.js'

function makeSessionManager() {
  const added: { content: string; messageKind?: string; metadata?: { type: string; name: string; color: string } }[] =
    []
  return {
    added,
    getEffectiveWorkdir: vi.fn(() => '/tmp/wd'),
    addMessage: vi.fn((_sessionId: string, message: { content: string; messageKind?: string; metadata?: never }) => {
      added.push(message)
      return { id: 'msg', role: 'user', timestamp: '', content: message.content }
    }),
    emitBranchChange: vi.fn(),
  }
}

const script = { metadata: { id: 'jira-setup', name: 'Jira setup', timeout: 5000 }, command: 'echo hi' }

describe('runScriptInSession', () => {
  beforeEach(() => vi.clearAllMocks())

  it('echoes the command then the output into the session', async () => {
    const sm = makeSessionManager()

    const result = await runScriptInSession({
      sessionManager: sm as never,
      sessionId: 's1',
      script,
      command: 'jira assign ABC-1',
      params: {},
    })

    expect(result).toEqual({ stdout: 'out\n', stderr: '', exitCode: 0, success: true })
    expect(sm.added).toHaveLength(2)
    expect(sm.added[0]!.messageKind).toBe('auto-prompt')
    expect(sm.added[0]!.content).toContain('jira assign ABC-1')
    expect(sm.added[1]!.messageKind).toBe('correction')
    expect(sm.added[1]!.content).toContain('Exit code: 0')
    expect(sm.added[1]!.content).toContain('out')
    expect(sm.emitBranchChange).toHaveBeenCalledTimes(2)
  })

  it('tags both messages with the script metadata and colour', async () => {
    const sm = makeSessionManager()

    await runScriptInSession({
      sessionManager: sm as never,
      sessionId: 's1',
      script,
      command: 'echo hi',
      params: {},
    })

    for (const message of sm.added) {
      expect(message.metadata?.type).toBe('script')
      expect(message.metadata?.color).toBe(SCRIPT_MESSAGE_COLOR)
    }
  })

  it('shows only the resolved command, never the raw parameter list', async () => {
    const sm = makeSessionManager()

    await runScriptInSession({
      sessionManager: sm as never,
      sessionId: 's1',
      script,
      command: 'jira assign ABC-1',
      params: { issue: 'ABC-1' },
    })

    expect(sm.added[0]!.content).toContain('jira assign ABC-1')
    expect(sm.added[0]!.content).not.toContain('issue=ABC-1')
  })

  it('omits the code block when the script prints nothing', async () => {
    vi.mocked(executeShellCommand).mockResolvedValueOnce({ stdout: '', stderr: '', exitCode: 3, success: false })
    const sm = makeSessionManager()

    await runScriptInSession({
      sessionManager: sm as never,
      sessionId: 's1',
      script,
      command: 'false',
      params: {},
    })

    expect(sm.added[1]!.content).toContain('Exit code: 3')
    expect(sm.added[1]!.content).not.toContain('```')
  })

  it('runs in the session effective workdir with the script timeout', async () => {
    const sm = makeSessionManager()

    await runScriptInSession({
      sessionManager: sm as never,
      sessionId: 's1',
      script,
      command: 'echo hi',
      params: {},
    })

    expect(vi.mocked(executeShellCommand)).toHaveBeenCalledWith('echo hi', '/tmp/wd', 5000, undefined, undefined)
  })

  it('injects the script→server ask env when the server is listening', async () => {
    vi.mocked(buildScriptEnv).mockResolvedValueOnce({
      OPENFOX_SERVER_URL: 'http://127.0.0.1:10369',
      OPENFOX_SESSION_ID: 's1',
    })
    const sm = makeSessionManager()

    await runScriptInSession({ sessionManager: sm as never, sessionId: 's1', script, command: 'echo hi', params: {} })

    expect(vi.mocked(executeShellCommand)).toHaveBeenCalledWith('echo hi', '/tmp/wd', 5000, undefined, {
      env: { OPENFOX_SERVER_URL: 'http://127.0.0.1:10369', OPENFOX_SESSION_ID: 's1' },
    })
  })
})
