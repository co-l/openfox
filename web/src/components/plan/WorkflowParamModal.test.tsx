// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkflowParamModal } from './WorkflowParamModal'
import type { WorkflowParameter } from '@shared/types.js'

function renderModal(parameters: WorkflowParameter[], onConfirm = vi.fn()) {
  render(
    <WorkflowParamModal
      workflowName="Test"
      parameters={parameters}
      onConfirm={onConfirm}
      onCancel={vi.fn()}
      confirmLabel="Go"
    />,
  )
  return onConfirm
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Go' }))
}

afterEach(cleanup)

describe('WorkflowParamModal', () => {
  it('prefills the declared default of a text parameter', () => {
    const onConfirm = renderModal([{ id: 'branch', label: 'Branch', type: 'text', defaultValue: 'main' }])
    expect((screen.getByDisplayValue('main') as HTMLInputElement).value).toBe('main')
    submit()
    expect(onConfirm).toHaveBeenCalledWith({ branch: 'main' })
  })

  it('renders a textarea for textarea parameters', () => {
    renderModal([{ id: 'notes', label: 'Notes', type: 'textarea', defaultValue: 'hello' }])
    expect(screen.getByRole('textbox').tagName).toBe('TEXTAREA')
    expect(screen.getByDisplayValue('hello')).toBeInTheDocument()
  })

  it('renders a number input for number parameters', () => {
    renderModal([{ id: 'depth', label: 'Depth', type: 'number', defaultValue: '3' }])
    expect((screen.getByDisplayValue('3') as HTMLInputElement).type).toBe('number')
  })

  it('defaults a boolean to false when unspecified', () => {
    const onConfirm = renderModal([{ id: 'dry', label: 'Dry run', type: 'boolean' }])
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(screen.getByRole('switch'))
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    submit()
    expect(onConfirm).toHaveBeenCalledWith({ dry: 'true' })
  })

  it('honours a true boolean default', () => {
    renderModal([{ id: 'dry', label: 'Dry run', type: 'boolean', defaultValue: 'true' }])
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
  })

  it('selects the first option by default and lets the user pick another', () => {
    const onConfirm = renderModal([{ id: 'env', label: 'Env', type: 'select', options: ['dev', 'prod'] }])
    const select = screen.getByRole('combobox') as HTMLSelectElement
    expect(select.value).toBe('dev')
    fireEvent.change(select, { target: { value: 'prod' } })
    submit()
    expect(onConfirm).toHaveBeenCalledWith({ env: 'prod' })
  })

  it('honours a declared select default', () => {
    renderModal([{ id: 'env', label: 'Env', type: 'select', options: ['dev', 'prod'], defaultValue: 'prod' }])
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('prod')
  })

  it('blocks submit while a required parameter is empty', () => {
    renderModal([{ id: 'branch', label: 'Branch', type: 'text', required: true }])
    const button = screen.getByRole('button', { name: 'Go' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'dev' } })
    expect(button.disabled).toBe(false)
  })

  it('satisfies a required parameter with its default', () => {
    renderModal([{ id: 'branch', label: 'Branch', required: true, defaultValue: 'main' }])
    expect((screen.getByRole('button', { name: 'Go' }) as HTMLButtonElement).disabled).toBe(false)
  })
})
