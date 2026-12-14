// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TransitionPanel } from './TransitionPanel'
import type { WorkflowStep } from '../../../lib/workflows-actions'
import type { PluginWorkflowStepTypeView } from '@shared/plugin.js'

const pluginStepTypes: PluginWorkflowStepTypeView[] = [
  {
    id: 'laya_decision',
    pluginId: 'openfox-laya',
    label: { en: 'Laya decision', fr: 'Décision Laya' },
    results: ['auto', 'review', 'failed'],
    parameters: [],
  },
]

function pluginStep(overrides: Partial<WorkflowStep> = {}): WorkflowStep {
  return {
    id: 'gate',
    name: 'Laya gate',
    type: 'plugin',
    pluginType: 'laya_decision',
    phase: 'build',
    transitions: [],
    ...overrides,
  }
}

function renderPanel(fromStep?: WorkflowStep, withTypes = true) {
  return render(
    <TransitionPanel
      fromLabel="Gate"
      toLabel="Next"
      condition={{ type: 'step_result', result: 'auto' }}
      fromStep={fromStep}
      agentTypes={[]}
      {...(withTypes ? { pluginStepTypes } : {})}
      transitionIndex={0}
      totalTransitions={1}
      onUpdateCondition={vi.fn()}
      onUpdateSubGroup={vi.fn()}
      onDelete={vi.fn()}
      onMoveUp={vi.fn()}
      onMoveDown={vi.fn()}
    />,
  )
}

describe('TransitionPanel plugin step results', () => {
  afterEach(cleanup)

  it('offers the declared result labels as a dropdown', () => {
    renderPanel(pluginStep())
    const select = screen.getByDisplayValue('auto') as HTMLSelectElement
    expect(select.tagName).toBe('SELECT')
    const values = Array.from(select.options).map((o) => o.value)
    expect(values).toEqual(['auto', 'review', 'failed'])
  })

  it('falls back to a free-text input when the plugin declares no results', () => {
    render(
      <TransitionPanel
        fromLabel="Gate"
        toLabel="Next"
        condition={{ type: 'step_result', result: 'auto' }}
        fromStep={pluginStep()}
        agentTypes={[]}
        pluginStepTypes={[{ ...pluginStepTypes[0]!, results: undefined }]}
        transitionIndex={0}
        totalTransitions={1}
        onUpdateCondition={vi.fn()}
        onUpdateSubGroup={vi.fn()}
        onDelete={vi.fn()}
        onMoveUp={vi.fn()}
        onMoveDown={vi.fn()}
      />,
    )
    const input = screen.getByDisplayValue('auto')
    expect(input.tagName).toBe('INPUT')
  })

  it('falls back to a free-text input when the plugin is not registered', () => {
    renderPanel(pluginStep({ pluginType: 'gone' }), false)
    const input = screen.getByDisplayValue('auto')
    expect(input.tagName).toBe('INPUT')
  })
})
