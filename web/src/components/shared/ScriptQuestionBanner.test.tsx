// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { PendingQuestion } from '../../stores/session'
import { ScriptQuestionBanner } from './ScriptQuestionBanner'
import { useSessionStore } from '../../stores/session'

function render(ui: React.ReactElement): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  flushSync(() => root.render(ui))
  return container
}

function seedQuestions(questions: PendingQuestion[]) {
  useSessionStore.setState({
    currentSession: { id: 'session-1' } as never,
    pendingQuestions: questions,
  })
}

describe('ScriptQuestionBanner', () => {
  beforeEach(() => {
    useSessionStore.setState({ currentSession: null, pendingQuestions: [] })
    document.body.innerHTML = ''
  })

  it('renders nothing without a script question', () => {
    seedQuestions([{ callId: 'agent-1', question: 'Agent?', type: 'text', options: undefined, source: 'agent' }])
    const container = render(<ScriptQuestionBanner />)
    expect(container.textContent).toBe('')
  })

  it('renders the script question with its option labels', () => {
    seedQuestions([
      {
        callId: 'script-1',
        question: 'Deploy to prod?',
        type: 'choice',
        options: [
          { value: 'yes', label: 'Oui, déployer' },
          { value: 'no', label: 'Non, annuler' },
        ],
        source: 'script',
      },
    ])

    const container = render(<ScriptQuestionBanner />)
    expect(container.textContent).toContain('Deploy to prod?')
    expect(container.textContent).toContain('Oui, déployer')
    expect(container.textContent).toContain('Non, annuler')
    expect(container.querySelector('[data-testid="script-question-banner"]')).not.toBeNull()
  })

  it('never renders agent questions', () => {
    seedQuestions([
      { callId: 'agent-1', question: 'Agent question?', type: 'text', options: undefined, source: 'agent' },
      { callId: 'script-1', question: 'Script question?', type: 'text', options: undefined, source: 'script' },
    ])

    const container = render(<ScriptQuestionBanner />)
    expect(container.textContent).toContain('Script question?')
    expect(container.textContent).not.toContain('Agent question?')
  })

  it('renders confirm controls for confirm questions', () => {
    seedQuestions([
      { callId: 'script-1', question: 'Delete branch?', type: 'confirm', options: undefined, source: 'script' },
    ])

    const container = render(<ScriptQuestionBanner />)
    expect(container.textContent).toContain('Yes')
    expect(container.textContent).toContain('No')
  })
})
