// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StepPanel } from './StepPanel'
import type { WorkflowStep, TemplateVariable } from '../../../lib/workflows-actions'
import type { AgentInfo } from '../../../lib/agents-actions'
import type { PluginWorkflowStepTypeView } from '@shared/plugin.js'

const agentTypes: AgentInfo[] = [
  { id: 'builder', name: 'Builder', description: '', subagent: false, allowedTools: [] },
  { id: 'verifier', name: 'Verifier', description: '', subagent: true, allowedTools: [] },
]

const templateVariables: TemplateVariable[] = [
  { name: 'workdir', description: 'Working directory' },
  { name: 'previousStepOutput', description: 'Previous shell output' },
]

const pluginStepTypes: PluginWorkflowStepTypeView[] = [
  {
    id: 'laya_decision',
    pluginId: 'openfox-laya',
    label: { en: 'Laya decision', fr: 'Décision Laya' },
    description: { en: 'Decide a typed choice', fr: 'Décide un choix typé' },
    color: '#6366f1',
    parameters: [
      {
        key: 'state',
        label: { en: 'State', fr: 'État' },
        type: 'textarea',
        templateVariables: ['previousStepOutput', 'stepOutput.stdout'],
      },
      {
        key: 'preset',
        label: { en: 'Preset', fr: 'Preset' },
        type: 'select',
        options: [
          { value: '', label: { en: '— none —', fr: '— aucun —' } },
          { value: 'triage', label: { en: 'triage', fr: 'triage' } },
        ],
      },
    ],
  },
]

function makePluginStep(overrides: Partial<WorkflowStep> = {}): WorkflowStep {
  return {
    id: 'gate',
    name: 'Laya gate',
    type: 'plugin',
    pluginType: 'laya_decision',
    phase: 'build',
    transitions: [],
    config: { state: 'hello' },
    ...overrides,
  }
}

function renderPanel(step: WorkflowStep, onUpdate = vi.fn()) {
  render(
    <StepPanel
      step={step}
      isEntry={false}
      agentTypes={agentTypes}
      pluginStepTypes={pluginStepTypes}
      scripts={[]}
      transitionCount={0}
      templateVariables={templateVariables}
      onUpdate={onUpdate}
      onRemove={vi.fn()}
      onSetEntry={vi.fn()}
    />,
  )
  return onUpdate
}

describe('StepPanel plugin step', () => {
  afterEach(cleanup)

  it('offers the contributed step type in the type dropdown', () => {
    renderPanel(makePluginStep())
    const select = screen.getByDisplayValue('Laya decision') as HTMLSelectElement
    const values = Array.from(select.options).map((o) => o.value)
    expect(values).toContain('plugin:laya_decision')
    expect(values).toContain('agent')
  })

  it('renders one field per declared parameter', () => {
    renderPanel(makePluginStep())
    expect(screen.getByText('State')).toBeInTheDocument()
    expect(screen.getByText('Preset')).toBeInTheDocument()
    expect(screen.getByDisplayValue('hello')).toBeInTheDocument()
  })

  it('writes config edits back through onUpdate', () => {
    const onUpdate = renderPanel(makePluginStep())
    fireEvent.change(screen.getByDisplayValue('hello'), { target: { value: 'billed twice' } })
    expect(onUpdate).toHaveBeenCalled()
    const next = onUpdate.mock.calls.at(-1)![0] as WorkflowStep
    expect(next.config?.['state']).toBe('billed twice')
    expect(next.pluginType).toBe('laya_decision')
  })

  it('switches to a plugin type when one is picked', () => {
    const shell: WorkflowStep = {
      id: 'sh',
      name: 'Shell',
      type: 'shell',
      phase: 'build',
      command: 'echo hi',
      transitions: [],
    }
    const onUpdate = renderPanel(shell)
    const select = (screen.getAllByRole('combobox') as HTMLSelectElement[]).find((el) => el.value === 'shell')!
    fireEvent.change(select, { target: { value: 'plugin:laya_decision' } })
    const next = onUpdate.mock.calls.at(-1)![0] as WorkflowStep
    expect(next.type).toBe('plugin')
    expect(next.pluginType).toBe('laya_decision')
    expect(next.command).toBeUndefined()
  })

  it('explains when the contributing plugin is missing', () => {
    renderPanel(makePluginStep({ pluginType: 'gone' }))
    expect(screen.getByText(/not available/i)).toBeInTheDocument()
  })

  it('shows a disabled placeholder option for a missing plugin type', () => {
    renderPanel(makePluginStep({ pluginType: 'gone' }))
    const select = (screen.getAllByRole('combobox') as HTMLSelectElement[]).find((el) =>
      Array.from(el.options).some((o) => o.value.startsWith('plugin:')),
    )!
    const placeholder = Array.from(select.options).find((o) => o.value === 'plugin:gone')
    expect(placeholder).toBeDefined()
    expect(placeholder!.disabled).toBe(true)
    expect(placeholder!.textContent).toContain('plugin missing')
    // The selected value resolves to the placeholder, not to the first option.
    expect(select.value).toBe('plugin:gone')
  })

  it('keeps the plugin config when switching to another step type', () => {
    const onUpdate = renderPanel(makePluginStep({ config: { state: 'long pasted text' } }))
    const select = (screen.getAllByRole('combobox') as HTMLSelectElement[]).find(
      (el) => el.value === 'plugin:laya_decision',
    )!
    fireEvent.change(select, { target: { value: 'shell' } })
    const next = onUpdate.mock.calls.at(-1)![0] as WorkflowStep
    expect(next.type).toBe('shell')
    expect(next.pluginType).toBeUndefined()
    // The typed config survives, so switching back does not lose a long textarea.
    expect(next.config).toEqual({ state: 'long pasted text' })
  })

  it('localizes the plugin step label in the type dropdown', () => {
    renderPanel(makePluginStep())
    const select = (screen.getAllByRole('combobox') as HTMLSelectElement[]).find((el) =>
      Array.from(el.options).some((o) => o.value === 'plugin:laya_decision'),
    )!
    const option = Array.from(select.options).find((o) => o.value === 'plugin:laya_decision')!
    // The fixture carries both locales; the default test locale is en.
    expect(option.textContent).toBe('Laya decision')
  })

  it('offers a dotted template variable by its exact name', () => {
    renderPanel(makePluginStep())
    expect(screen.getByText('{{stepOutput.stdout}}')).toBeInTheDocument()
  })
})
