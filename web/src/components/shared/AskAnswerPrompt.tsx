import { useState, useRef, useCallback } from 'react'
import type { ChoiceOption } from '@shared/protocol.js'
import type { PendingQuestion } from '../../stores/session'
import { useSessionStore } from '../../stores/session'
import { shouldAutofocus } from '../../lib/device'
import { useT } from '../../hooks/useT'

interface AskAnswerPromptProps {
  /** The live pending question to answer. */
  pendingQuestion: PendingQuestion
  /** Session the answer is posted to. */
  sessionId: string
  /** Question kind; decides which controls render. */
  type: 'text' | 'confirm' | 'choice'
  /** Normalized options for `choice` questions. */
  choiceOptions: ChoiceOption[] | undefined
}

/**
 * The answer controls for a pending question (choice buttons, confirm
 * yes/no, free-text box, skip). Shared by the in-feed `AskUserCard` and the
 * composer banner so both ask paths behave identically.
 */
export function AskAnswerPrompt({ pendingQuestion, sessionId, type, choiceOptions }: AskAnswerPromptProps) {
  const t = useT()
  const answerQuestion = useSessionStore((state) => state.answerQuestion)
  const [answer, setAnswer] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const handleSubmit = useCallback(() => {
    if (!answer.trim()) return
    if (!sessionId) return
    void answerQuestion(sessionId, pendingQuestion.callId, answer)
  }, [pendingQuestion.callId, answer, answerQuestion, sessionId])

  const handleSkip = useCallback(() => {
    if (!sessionId) return
    void answerQuestion(sessionId, pendingQuestion.callId, '', true)
  }, [pendingQuestion.callId, answerQuestion, sessionId])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        handleSubmit()
      }
      if (e.key === 'Escape' && !e.shiftKey) {
        e.preventDefault()
        handleSkip()
      }
    },
    [handleSubmit, handleSkip],
  )

  const handleOptionSelect = useCallback(
    (option: string) => {
      void answerQuestion(sessionId, pendingQuestion.callId, option)
    },
    [pendingQuestion.callId, answerQuestion, sessionId],
  )

  const btnBase = 'px-3 py-1.5 text-xs font-medium rounded transition-colors'

  if (type === 'confirm') {
    return (
      <div className="flex gap-2">
        <button
          onClick={() => handleOptionSelect('yes')}
          className={`${btnBase} flex-1 bg-accent-success/20 hover:bg-accent-success/30 text-accent-success border border-accent-success/30`}
        >
          {t({ en: 'Yes', fr: 'Oui' })}
        </button>
        <button
          onClick={() => handleOptionSelect('no')}
          className={`${btnBase} flex-1 bg-accent-error/20 hover:bg-accent-error/30 text-accent-error border border-accent-error/30`}
        >
          {t({ en: 'No', fr: 'Non' })}
        </button>
        <button
          onClick={handleSkip}
          className={`${btnBase} bg-bg-tertiary hover:bg-bg-tertiary/80 text-text-secondary border border-border`}
        >
          {t({ en: 'Skip', fr: 'Passer' })}
        </button>
      </div>
    )
  }

  if (type === 'choice' && choiceOptions !== undefined && choiceOptions.length > 0) {
    return (
      <>
        <div className="flex flex-col gap-1.5">
          {choiceOptions.map((opt, index) => (
            <button
              key={index}
              onClick={() => handleOptionSelect(opt.value)}
              className={`${btnBase} text-left w-full bg-bg-tertiary hover:bg-accent-primary/20 text-text-primary border border-border hover:border-accent-primary/50`}
            >
              <span className="block font-medium">{opt.label}</span>
              {opt.description !== undefined && (
                <span className="block text-xs text-text-muted mt-0.5">{opt.description}</span>
              )}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <textarea
            ref={inputRef}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t({
              en: 'Or type your own answer... (Enter to submit)',
              fr: 'Ou saisissez votre propre réponse... (Entrée pour envoyer)',
            })}
            className="flex-1 min-h-[36px] max-h-[80px] px-2 py-1.5 bg-bg-tertiary border border-border rounded text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent-primary/50 resize-y"
            rows={1}
          />
          <button
            onClick={handleSubmit}
            disabled={!answer.trim()}
            className={`${btnBase} bg-accent-primary/25 hover:bg-accent-primary/40 text-text-primary disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            {t({ en: 'Send', fr: 'Envoyer' })}
          </button>
          <button
            onClick={handleSkip}
            className={`${btnBase} bg-bg-tertiary hover:bg-bg-tertiary/80 text-text-secondary border border-border`}
          >
            {t({ en: 'Skip', fr: 'Passer' })}
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      <textarea
        ref={inputRef}
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={t({
          en: 'Type your answer here... (Enter to submit, Shift+Enter for new line)',
          fr: 'Saisissez votre réponse ici... (Entrée pour envoyer, Maj+Entrée pour une nouvelle ligne)',
        })}
        className="w-full min-h-[80px] px-3 py-2 bg-bg-tertiary border border-border rounded text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent-primary/50 resize-y"
        autoFocus={shouldAutofocus()}
      />
      <div className="flex justify-end gap-2">
        <button
          onClick={handleSkip}
          className={`${btnBase} bg-bg-tertiary hover:bg-bg-tertiary/80 text-text-secondary border border-border`}
        >
          {t({ en: 'Skip', fr: 'Passer' })}
        </button>
        <button
          onClick={handleSubmit}
          disabled={!answer.trim()}
          className={`${btnBase} bg-accent-primary/25 hover:bg-accent-primary/40 text-text-primary disabled:opacity-50 disabled:cursor-not-allowed`}
        >
          {t({ en: 'Send Answer', fr: 'Envoyer la réponse' })}
        </button>
      </div>
    </>
  )
}
