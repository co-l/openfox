/**
 * Ask route — lets an external process (a script) ask the human a question
 * through the same mechanism as the `ask_user` tool.
 *
 * The question is registered in the shared pending-question registry, the
 * `chat.ask_user` event is broadcast so every client renders the usual card,
 * and the HTTP response blocks until the human answers — exactly like the
 * `ask_user` tool awaits its answer.
 *
 * Scripts get here through `openfox ask ...` (which posts to this route), so
 * the shell command stays a one-liner and the protocol never leaks into
 * scripts.
 */

import { Router } from 'express'
import { normalizeAskOptions } from '../../shared/ask-options.js'
import { cancelQuestion, registerExternalQuestion } from '../tools/ask.js'
import { createChatAskUserMessage } from '../ws/protocol.js'
import { serverT } from '../i18n.js'

const ASK_TIMEOUT_MS = 30 * 60 * 1000

export interface AskRouteDeps {
  /** Broadcast a message scoped to a session, so subscribed clients render it. */
  broadcastForSession: (sessionId: string, msg: ReturnType<typeof createChatAskUserMessage>) => void
  /** Does this session exist and can it receive a question? */
  sessionExists: (sessionId: string) => boolean
}

export function createAskRoutes(deps: AskRouteDeps): Router {
  const router = Router()

  /**
   * POST /api/ask
   * body: { sessionId, question, type?, options? }
   * 200: { answer, skipped }
   * 408: the human never answered within the window
   * 404: unknown session
   */
  router.post('/', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    const sessionId = typeof body['sessionId'] === 'string' ? body['sessionId'] : undefined
    const question = typeof body['question'] === 'string' ? body['question'].trim() : ''
    const rawType = body['type']
    const type = rawType === 'choice' || rawType === 'confirm' || rawType === 'text' ? rawType : 'text'
    const options = normalizeAskOptions(body['options'])

    if (!sessionId) {
      return res.status(400).json({ error: serverT({ en: 'sessionId is required', fr: 'sessionId est requis' }) })
    }
    if (!question) {
      return res.status(400).json({ error: serverT({ en: 'question is required', fr: 'question est requise' }) })
    }
    if (type === 'choice' && (!options || options.length === 0)) {
      return res.status(400).json({
        error: serverT({
          en: 'choice questions require at least one option',
          fr: 'les questions de type choice requièrent au moins une option',
        }),
      })
    }
    if (!deps.sessionExists(sessionId)) {
      return res.status(404).json({ error: serverT({ en: 'Session not found', fr: 'Session introuvable' }) })
    }

    const { callId, answer } = registerExternalQuestion({ sessionId, question, type, options })

    deps.broadcastForSession(sessionId, createChatAskUserMessage(callId, question, type, options, 'script'))

    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), ASK_TIMEOUT_MS)
    })

    try {
      const settled = await Promise.race([
        answer.then((value) => ({ kind: 'answer' as const, value })).catch(() => ({ kind: 'cancelled' as const })),
        timeout,
      ])

      if (settled === 'timeout') {
        cancelQuestion(callId, 'Question timed out')
        return res.status(408).json({
          error: serverT({ en: 'Question timed out', fr: 'La question a expiré' }),
        })
      }
      if (settled.kind === 'cancelled') {
        return res.status(409).json({
          error: serverT({ en: 'Question cancelled', fr: 'Question annulée' }),
        })
      }
      const skipped = settled.value === '[user skipped]'
      return res.json({ answer: skipped ? '' : settled.value, skipped })
    } finally {
      if (timer) clearTimeout(timer)
    }
  })

  return router
}
