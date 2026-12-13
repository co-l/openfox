/**
 * Tests for POST /api/ask — the channel a script uses to ask the human a
 * question. The route must register the question in the shared registry,
 * broadcast `chat.ask_user` (so every client renders the usual card) and
 * block until the human answers.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import express from 'express'
import { createServer, type Server } from 'node:http'
import { createAskRoutes, type AskRouteDeps } from './ask.js'
import { getPendingQuestionsForSession, provideAnswer } from '../tools/ask.js'

async function fetchJson(url: string, options?: RequestInit): Promise<{ status: number; body: unknown }> {
  const response = await fetch(url, options)
  const body = await response.json()
  return { status: response.status, body }
}

describe('POST /api/ask', () => {
  let server: Server
  let baseUrl: string
  let deps: { broadcastForSession: ReturnType<typeof vi.fn>; sessionExists: ReturnType<typeof vi.fn> }

  async function startServer() {
    const app = express()
    app.use(express.json())
    app.use('/api/ask', createAskRoutes(deps as unknown as AskRouteDeps))
    return new Promise<void>((resolve) => {
      server = createServer(app)
      server.listen(0, () => {
        const addr = server.address()
        baseUrl = `http://localhost:${(addr as { port: number }).port}`
        resolve()
      })
    })
  }

  beforeEach(async () => {
    deps = { broadcastForSession: vi.fn(), sessionExists: vi.fn(() => true) }
    await startServer()
  })

  afterEach(() => {
    server?.close()
  })

  function answerWhenAsked(sessionId: string, answer: string) {
    const waitForQuestion = async () => {
      for (let i = 0; i < 100; i++) {
        const pending = getPendingQuestionsForSession(sessionId)
        const question = pending.find((q) => q.source === 'script')
        if (question) return question
        await new Promise((r) => setTimeout(r, 10))
      }
      throw new Error('no script question registered')
    }
    return waitForQuestion().then((question) => provideAnswer(question.callId, answer))
  }

  it('returns 400 when sessionId is missing', async () => {
    const { status } = await fetchJson(`${baseUrl}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Hi?' }),
    })
    expect(status).toBe(400)
  })

  it('returns 400 when question is missing', async () => {
    const { status } = await fetchJson(`${baseUrl}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 's1' }),
    })
    expect(status).toBe(400)
  })

  it('rejects a choice question without options', async () => {
    const { status } = await fetchJson(`${baseUrl}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 's1', question: 'Pick', type: 'choice' }),
    })
    expect(status).toBe(400)
  })

  it('returns 404 when the session is unknown', async () => {
    deps.sessionExists.mockReturnValue(false)
    const { status } = await fetchJson(`${baseUrl}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 'nope', question: 'Hi?' }),
    })
    expect(status).toBe(404)
  })

  it('broadcasts the question and returns the human answer', async () => {
    const sessionId = 'session-ask-1'
    const answering = answerWhenAsked(sessionId, 'B')

    const { status, body } = await fetchJson(`${baseUrl}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        question: 'Which option?',
        type: 'choice',
        options: ['A', 'B'],
      }),
    })

    await answering

    expect(status).toBe(200)
    expect(body).toEqual({ answer: 'B', skipped: false })
    expect(deps.broadcastForSession).toHaveBeenCalledTimes(1)

    const [broadcastSessionId, message] = deps.broadcastForSession.mock.calls[0]!
    expect(broadcastSessionId).toBe(sessionId)
    expect(message.type).toBe('chat.ask_user')
    expect(message.payload.source).toBe('script')
    expect(message.payload.question).toBe('Which option?')
    expect(message.payload.options).toEqual([
      { value: 'A', label: 'A' },
      { value: 'B', label: 'B' },
    ])
  })

  it('reports skipped questions', async () => {
    const sessionId = 'session-ask-2'
    const answering = answerWhenAsked(sessionId, '[user skipped]')

    const { status, body } = await fetchJson(`${baseUrl}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, question: 'Anything?' }),
    })

    await answering

    expect(status).toBe(200)
    expect(body).toEqual({ answer: '', skipped: true })
  })
})
