import { useEffect, useRef } from 'react'
import type { ToolCall } from '@shared/types.js'
import { normalizeAskOptions } from '@shared/ask-options.js'
import { usePendingQuestions, type PendingQuestion } from '../../stores/session'
import { shouldAutofocus } from '../../lib/device'
import { useSessionScope } from '../../stores/session/session-scope'
import { Markdown } from './Markdown'
import { AskAnswerPrompt } from './AskAnswerPrompt'
import { useT } from '../../hooks/useT'

interface AskUserCardProps {
  toolCall: ToolCall
}

export function AskUserCard({ toolCall }: AskUserCardProps) {
  const t = useT()
  const sessionId = useSessionScope()
  const pendingQuestions = usePendingQuestions(sessionId)
  const containerRef = useRef<HTMLDivElement>(null)

  const pendingQuestion: PendingQuestion | undefined = pendingQuestions.find((q) => q.callId === toolCall.id)

  const question = (toolCall.arguments['question'] as string | undefined) ?? pendingQuestion?.question ?? ''
  const type =
    (toolCall.arguments['type'] as 'text' | 'confirm' | 'choice' | undefined) ?? pendingQuestion?.type ?? 'text'
  // LLM outputs sometimes arrive as `string[]`, sometimes as a string ("A, B"),
  // sometimes as `[{label, description}]` objects (LLM quirk, see issue #31).
  // We accept all three: coerce + drop malformed entries. We never render an
  // object directly as a React child (that crashes React).
  const rawOptions: unknown = (toolCall.arguments['options'] as unknown) ?? pendingQuestion?.options ?? undefined
  const choiceOptions = normalizeAskOptions(rawOptions)

  const hasResult = toolCall.result !== undefined
  const isPending = pendingQuestion !== undefined && !hasResult

  const resultText = toolCall.result?.output ?? ''
  const isSkipped = resultText === '[user skipped]'

  useEffect(() => {
    if (isPending && shouldAutofocus()) {
      const focusable = containerRef.current?.querySelector<HTMLElement>('textarea')
      focusable?.focus()
    }
  }, [isPending])

  useEffect(() => {
    if (isPending && containerRef.current) {
      containerRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [isPending])

  return (
    <div ref={containerRef} className="my-1">
      <div className="text-sm">
        <Markdown content={question} />
      </div>

      {isPending && pendingQuestion && (
        <div className="mt-2 border border-border rounded overflow-hidden">
          <div className="p-3 bg-primary space-y-2">
            <AskAnswerPrompt
              pendingQuestion={pendingQuestion}
              sessionId={sessionId ?? ''}
              type={type}
              choiceOptions={choiceOptions}
            />
          </div>
        </div>
      )}

      {hasResult && (
        <div className="mt-1 flex items-center gap-2">
          <span className={`text-xs ${isSkipped ? 'text-amber-400' : 'text-accent-success'}`}>
            {isSkipped
              ? t({ en: 'Skipped', fr: 'Passée' })
              : t({ en: 'Answered: {{answer}}', fr: 'Réponse : {{answer}}' }, { answer: resultText })}
          </span>
        </div>
      )}
    </div>
  )
}
