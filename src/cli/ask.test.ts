/**
 * Tests for the CLI `openfox ask` helper scripts call to reach the server.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { askOverHttp } from './ask.js'

const ORIGINAL_ENV = { ...process.env }

describe('askOverHttp', () => {
  beforeEach(() => {
    delete process.env['OPENFOX_SERVER_URL']
    delete process.env['OPENFOX_SESSION_ID']
    delete process.env['OPENFOX_SESSION_TOKEN']
    vi.restoreAllMocks()
  })

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV }
  })

  it('fails with a clear message when not running inside a script', async () => {
    const result = await askOverHttp({ question: 'Hi?' })
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('OPENFOX_SERVER_URL')
  })

  it('rejects a choice question without options', async () => {
    const result = await askOverHttp({
      question: 'Pick',
      type: 'choice',
      serverUrl: 'http://127.0.0.1:1',
      sessionId: 's1',
    })
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('--option')
  })

  it('prints the answer and exits 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ answer: 'vLLM', skipped: false }), { status: 200 })),
    )

    const result = await askOverHttp({ question: 'Backend?', serverUrl: 'http://127.0.0.1:9', sessionId: 's1' })

    expect(result).toEqual({ exitCode: 0, stdout: 'vLLM', stderr: '' })
  })

  it('exits 2 on a skipped question', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ answer: '', skipped: true }), { status: 200 })),
    )

    const result = await askOverHttp({ question: 'Go?', serverUrl: 'http://127.0.0.1:9', sessionId: 's1' })
    expect(result.exitCode).toBe(2)
  })

  it('surfaces a server error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'Session not found' }), { status: 404 })),
    )

    const result = await askOverHttp({ question: 'Go?', serverUrl: 'http://127.0.0.1:9', sessionId: 's1' })
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toBe('Session not found')
  })

  it('reads the connection settings from the script environment', async () => {
    process.env['OPENFOX_SERVER_URL'] = 'http://127.0.0.1:9'
    process.env['OPENFOX_SESSION_ID'] = 'env-session'
    process.env['OPENFOX_SESSION_TOKEN'] = 'tok'

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ answer: 'ok', skipped: false }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await askOverHttp({ question: 'Go?' })

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://127.0.0.1:9/api/ask')
    expect((init.headers as Record<string, string>)['x-session-token']).toBe('tok')
    expect(JSON.parse(init.body as string)).toMatchObject({ sessionId: 'env-session', question: 'Go?' })
  })
})
