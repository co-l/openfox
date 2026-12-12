// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScriptParamModal } from './ScriptParamModal'
import { scriptParameters } from '@shared/script-params.js'

describe('ScriptParamModal', () => {
  afterEach(cleanup)

  it('asks for every placeholder and blocks Run until all are filled', () => {
    const onConfirm = vi.fn()
    render(
      <ScriptParamModal
        scriptName="Jira setup"
        parameters={scriptParameters('jira assign {{issue}} --user {{user}}')}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    )

    expect(screen.getByText('Run: Jira setup')).toBeTruthy()
    const run = screen.getByRole('button', { name: 'Run script' })
    expect(run).toBeDisabled()

    fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: 'ABC-7' } })
    expect(run).toBeDisabled()

    fireEvent.change(screen.getAllByRole('textbox')[1]!, { target: { value: 'me' } })
    expect(run).not.toBeDisabled()

    fireEvent.click(run)
    expect(onConfirm).toHaveBeenCalledWith({ issue: 'ABC-7', user: 'me' })
  })

  it('does not call back on cancel', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <ScriptParamModal
        scriptName="S"
        parameters={scriptParameters('echo {{a}}')}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('renders a select with its options and pre-selects the default', () => {
    const onConfirm = vi.fn()
    render(
      <ScriptParamModal
        scriptName="Deploy"
        parameters={[
          { id: 'env', label: 'Environment', type: 'select', options: ['dev', 'prod'], defaultValue: 'prod' },
        ]}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    )

    const select = screen.getByRole('combobox') as HTMLSelectElement
    expect(select.value).toBe('prod')
    expect([...select.options].map((o) => o.value)).toEqual(['dev', 'prod'])
  })

  it('renders a boolean toggle pre-set to its default', () => {
    const onConfirm = vi.fn()
    render(
      <ScriptParamModal
        scriptName="Deploy"
        parameters={[{ id: 'dry', label: 'Dry run', type: 'boolean', defaultValue: 'true' }]}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    )

    const toggle = screen.getByRole('switch')
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(toggle)
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
  })

  it('renders a textarea for a textarea input', () => {
    render(
      <ScriptParamModal
        scriptName="Note"
        parameters={[{ id: 'note', label: 'Note', type: 'textarea' }]}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    )

    const box = screen.getAllByRole('textbox').at(-1)!
    expect(box.tagName).toBe('TEXTAREA')
  })

  it('only blocks Run on required inputs, letting defaults through', () => {
    const onConfirm = vi.fn()
    render(
      <ScriptParamModal
        scriptName="Deploy"
        parameters={[
          { id: 'env', label: 'Env', type: 'select', options: ['dev', 'prod'], required: true },
          { id: 'note', label: 'Note', type: 'textarea' },
        ]}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    )

    // The select default satisfies the required input; the free textarea is optional.
    const run = screen.getByRole('button', { name: 'Run script' })
    expect(run).not.toBeDisabled()
    fireEvent.click(run)
    expect(onConfirm).toHaveBeenCalledWith({ env: 'dev' })
  })

  it('trims values and drops empties', () => {
    const onConfirm = vi.fn()
    render(
      <ScriptParamModal
        scriptName="S"
        parameters={scriptParameters('echo {{a}} {{b}}')}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    )

    fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: '  spaced  ' } })
    fireEvent.change(screen.getAllByRole('textbox')[1]!, { target: { value: 'y' } })
    fireEvent.click(screen.getByRole('button', { name: 'Run script' }))

    expect(onConfirm).toHaveBeenCalledWith({ a: 'spaced', b: 'y' })
  })
})
