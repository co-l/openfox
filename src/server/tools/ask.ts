import type { ToolResult } from '../../shared/types.js'
import type { Tool, ToolContext } from './types.js'
import type { PendingQuestionPayload, ChoiceOption } from '../../shared/protocol.js'
import { normalizeAskOptions } from '../../shared/ask-options.js'
import { createDeferred } from '../utils/async.js'

/** Where a pending question comes from: the LLM (`ask_user`) or a script. */
export type PendingQuestionSource = 'agent' | 'script'

// Store pending questions by call ID
const pendingQuestions = new Map<
  string,
  {
    promise: Promise<string>
    resolve: (answer: string) => void
    reject: (error: Error) => void
    sessionId: string
    question: string
    type: 'text' | 'confirm' | 'choice'
    options: ChoiceOption[] | undefined
    source: PendingQuestionSource
  }
>()

export const askUserTool: Tool = {
  name: 'ask_user',
  definition: {
    type: 'function',
    function: {
      name: 'ask_user',
      description:
        'Pause execution and ask the user a question. Use this when you need clarification or user input before proceeding.',
      parameters: {
        type: 'object',
        properties: {
          question: {
            type: 'string',
            description: 'The question to ask the user',
          },
          type: {
            type: 'string',
            enum: ['text', 'confirm', 'choice'],
            description: 'Type of question (text, confirm, or choice)',
          },
          options: {
            type: 'array',
            description:
              'Options for choice-type questions. Each entry may be a plain string or an object {value, label, description?} (or legacy {label, description?}). The server normalizes everything to {value, label, description?}.',
            items: {
              type: 'object',
              properties: {
                value: { type: 'string' },
                label: { type: 'string' },
                description: { type: 'string' },
              },
              required: ['label'],
            },
          },
        },
        required: ['question'],
      },
    },
  },

  async execute(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const question = args['question'] as string
    const type = (args['type'] as 'text' | 'confirm' | 'choice') ?? 'text'
    const options = normalizeAskOptions(args['options'])

    // Night mode: no one is home to answer. Give the agent a synthetic
    // response so it keeps going with its own judgment instead of blocking.
    if (context.nightMode) {
      return {
        success: true,
        output:
          'Night mode is active: the user is unavailable and will not answer. Make your best judgment and proceed without asking.',
        durationMs: 0,
        truncated: false,
      }
    }

    const callId = context.toolCallId ?? crypto.randomUUID()

    const deferred = createDeferred<string>()
    void deferred.promise.catch(() => {})

    pendingQuestions.set(callId, {
      promise: deferred.promise,
      resolve: deferred.resolve,
      reject: deferred.reject,
      sessionId: context.sessionId,
      question,
      type,
      options,
      source: 'agent',
    })

    throw new AskUserInterrupt(callId, question, type, options)
  },
}

export class AskUserInterrupt extends Error {
  constructor(
    public readonly callId: string,
    public readonly question: string,
    public readonly type: 'text' | 'confirm' | 'choice' = 'text',
    public readonly options?: ChoiceOption[],
  ) {
    super('Ask user interrupt')
    this.name = 'AskUserInterrupt'
  }
}

export function provideAnswer(callId: string, answer: string, skip?: boolean): boolean {
  const pending = pendingQuestions.get(callId)
  if (!pending) {
    return false
  }

  pending.resolve(skip ? '[user skipped]' : answer)
  pendingQuestions.delete(callId)
  return true
}

export function cancelQuestion(callId: string, reason: string): boolean {
  const pending = pendingQuestions.get(callId)
  if (!pending) {
    return false
  }

  pending.reject(new Error(reason))
  pendingQuestions.delete(callId)
  return true
}

export function cancelQuestionsForSession(sessionId: string, reason: string): number {
  let cancelledCount = 0

  for (const [callId, pending] of pendingQuestions.entries()) {
    if (pending.sessionId !== sessionId) {
      continue
    }

    pending.reject(new Error(reason))
    pendingQuestions.delete(callId)
    cancelledCount += 1
  }

  return cancelledCount
}

export function hasPendingQuestion(callId: string): boolean {
  return pendingQuestions.has(callId)
}

/**
 * Register a question asked by an external process (a script) and return a
 * `callId` plus the promise resolved when the human answers.
 *
 * This is deliberately the same registry `ask_user` uses: the pending question
 * shows up in `getPendingQuestionsForSession`, is answered through the same
 * `/api/sessions/:id/answer` route and `provideAnswer`, and is cleared the same
 * way. Scripts simply reach the registry without being an LLM tool call.
 */
export function registerExternalQuestion(options: {
  sessionId: string
  question: string
  type?: 'text' | 'confirm' | 'choice'
  options?: ChoiceOption[] | undefined
}): { callId: string; answer: Promise<string> } {
  const callId = `script-${crypto.randomUUID()}`
  const deferred = createDeferred<string>()
  void deferred.promise.catch(() => {})

  pendingQuestions.set(callId, {
    promise: deferred.promise,
    resolve: deferred.resolve,
    reject: deferred.reject,
    sessionId: options.sessionId,
    question: options.question,
    type: options.type ?? 'text',
    options: options.options,
    source: 'script',
  })

  return { callId, answer: deferred.promise }
}

export function awaitAnswer(callId: string): Promise<string> | null {
  const pending = pendingQuestions.get(callId)
  return pending?.promise ?? null
}

export function getPendingQuestionsForSession(sessionId: string): PendingQuestionPayload[] {
  const result: PendingQuestionPayload[] = []
  for (const [callId, pending] of pendingQuestions.entries()) {
    if (pending.sessionId === sessionId) {
      result.push({
        callId,
        question: pending.question,
        type: pending.type,
        options: pending.options,
        source: pending.source,
      })
    }
  }
  return result
}
