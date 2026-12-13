import { useMemo } from 'react'
import { usePendingQuestions } from '../../stores/session'
import { useSessionScope } from '../../stores/session/session-scope'
import { Markdown } from './Markdown'
import { AskAnswerPrompt } from './AskAnswerPrompt'
import { useT } from '../../hooks/useT'

/** Colour used for script messages in the chat feed (mirrors the server). */
const SCRIPT_COLOR = '#22c55e'

/**
 * Banner shown above the composer while a running script is waiting for the
 * human to answer a question.
 *
 * It renders only questions whose `source` is `script` — agent questions
 * (`ask_user` tool calls) keep rendering inline in the conversation feed via
 * `AskUserCard`, so they are never displayed twice. The answer goes through
 * the exact same store action and endpoint as the in-feed card.
 */
export function ScriptQuestionBanner() {
  const t = useT()
  const sessionId = useSessionScope()
  const pendingQuestions = usePendingQuestions(sessionId)

  const scriptQuestions = useMemo(() => pendingQuestions.filter((q) => q.source === 'script'), [pendingQuestions])

  if (!sessionId || scriptQuestions.length === 0) return null

  return (
    <div className="mb-2" data-testid="script-question-banner">
      {scriptQuestions.map((question) => (
        <div
          key={question.callId}
          className="rounded border-l-[3px] border border-border bg-bg-tertiary/50"
          style={{ borderLeftColor: SCRIPT_COLOR }}
        >
          <div className="p-3 space-y-2">
            <span className="text-[10px] block font-mono" style={{ color: SCRIPT_COLOR }}>
              {t({ en: 'script question', fr: 'question du script' })}
            </span>
            <div className="text-sm text-text-primary">
              <Markdown content={question.question} />
            </div>
            <AskAnswerPrompt
              pendingQuestion={question}
              sessionId={sessionId}
              type={question.type}
              choiceOptions={question.options}
            />
          </div>
        </div>
      ))}
    </div>
  )
}
