/**
 * Tests for the script→human question channel.
 *
 * A script asks through `registerExternalQuestion`, which shares the exact
 * same registry as the `ask_user` tool: the question shows up in
 * `getPendingQuestionsForSession` tagged `source: 'script'` and is resolved by
 * the same `provideAnswer` used by `POST /api/sessions/:id/answer`.
 */

import { describe, expect, it } from 'vitest'
import { getPendingQuestionsForSession, provideAnswer, registerExternalQuestion } from './ask.js'

describe('registerExternalQuestion', () => {
  it('registers a script question in the shared pending registry', () => {
    const { callId } = registerExternalQuestion({
      sessionId: 'session-script',
      question: 'Deploy to prod?',
      type: 'confirm',
    })

    const pending = getPendingQuestionsForSession('session-script')
    const found = pending.find((q) => q.callId === callId)

    expect(found).toBeDefined()
    expect(found?.question).toBe('Deploy to prod?')
    expect(found?.type).toBe('confirm')
    expect(found?.source).toBe('script')

    provideAnswer(callId, 'yes')
  })

  it('is answered by the same provideAnswer used for ask_user', async () => {
    const { callId, answer } = registerExternalQuestion({
      sessionId: 'session-script',
      question: 'Pick one',
      type: 'choice',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    })

    const resolved = answer.then((value) => value)
    expect(provideAnswer(callId, 'b')).toBe(true)
    await expect(resolved).resolves.toBe('b')

    expect(getPendingQuestionsForSession('session-script').some((q) => q.callId === callId)).toBe(false)
  })

  it('returns [user skipped] when the human skips', async () => {
    const { callId, answer } = registerExternalQuestion({
      sessionId: 'session-script',
      question: 'Anything?',
    })

    const resolved = answer
    provideAnswer(callId, '', true)
    await expect(resolved).resolves.toBe('[user skipped]')
  })

  it('defaults the type to text', () => {
    const { callId } = registerExternalQuestion({ sessionId: 'session-script', question: 'Free form?' })
    const found = getPendingQuestionsForSession('session-script').find((q) => q.callId === callId)
    expect(found?.type).toBe('text')
    provideAnswer(callId, 'ok')
  })

  it('does not leak questions into another session', () => {
    const { callId } = registerExternalQuestion({ sessionId: 'session-a', question: 'A?' })
    expect(getPendingQuestionsForSession('session-b').some((q) => q.callId === callId)).toBe(false)
    provideAnswer(callId, 'ok')
  })
})
