// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScriptInputsEditor } from './ScriptInputsEditor'
import type { WorkflowParameter } from '@shared/types.js'

function renderEditor(inputs: WorkflowParameter[], onChange = vi.fn()) {
  render(<ScriptInputsEditor inputs={inputs} onChange={onChange} />)
  return { onChange }
}

describe('ScriptInputsEditor', () => {
  afterEach(cleanup)

  it('explains the placeholder fallback when no input is declared', () => {
    renderEditor([])
    expect(screen.getByText(/No input declared/)).toBeTruthy()
  })

  it('adds a text input by default', () => {
    const { onChange } = renderEditor([])
    fireEvent.click(screen.getByRole('button', { name: '+ Add input' }))

    const next = onChange.mock.calls[0]![0] as WorkflowParameter[]
    expect(next).toEqual([{ id: 'input1', label: 'input1', type: 'text', position: 0 }])
  })

  it('auto-increments the added input id', () => {
    const { onChange } = renderEditor([{ id: 'input1', label: 'A' }])
    fireEvent.click(screen.getByRole('button', { name: '+ Add input' }))
    expect((onChange.mock.calls[0]![0] as WorkflowParameter[])[1]!.id).toBe('input2')
  })

  it('offers every input type', () => {
    renderEditor([{ id: 'env', label: 'Env' }])
    const types = [...screen.getAllByRole('option')].map((o) => (o as HTMLOptionElement).value)
    expect(types).toEqual(['text', 'textarea', 'number', 'boolean', 'select'])
  })

  it('switching to select reveals the options field', () => {
    const { onChange } = renderEditor([{ id: 'env', label: 'Env' }])
    const typeSelect = (screen.getAllByRole('combobox') as HTMLSelectElement[]).find((el) => el.value === 'text')!
    fireEvent.change(typeSelect, { target: { value: 'select' } })
    expect((onChange.mock.calls[0]![0] as WorkflowParameter[])[0]!.type).toBe('select')
  })

  it('switching to boolean emits the boolean type', () => {
    const { onChange } = renderEditor([{ id: 'dry', label: 'Dry' }])
    const typeSelect = (screen.getAllByRole('combobox') as HTMLSelectElement[]).find((el) => el.value === 'text')!
    fireEvent.change(typeSelect, { target: { value: 'boolean' } })
    expect((onChange.mock.calls[0]![0] as WorkflowParameter[])[0]!.type).toBe('boolean')
  })

  it('renders the options field for a declared select input', () => {
    renderEditor([{ id: 'env', label: 'Env', type: 'select', options: ['dev', 'prod'] }])
    expect(screen.getByLabelText('Options')).toHaveValue('dev, prod')
  })

  it('renders a true/false default picker for a declared boolean input', () => {
    renderEditor([{ id: 'dry', label: 'Dry', type: 'boolean', defaultValue: 'true' }])
    expect(screen.getByDisplayValue('true')).toBeTruthy()
  })

  it('renders a textarea when the type is textarea', () => {
    renderEditor([{ id: 'note', label: 'Note', type: 'textarea' }])
    expect(screen.getAllByRole('combobox').some((el) => (el as HTMLSelectElement).value === 'textarea')).toBe(true)
  })

  it('removes an input', () => {
    const { onChange } = renderEditor([
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Remove A' }))
    expect(onChange.mock.calls[0]![0]).toHaveLength(1)
  })

  it('moves an input down and renumbers positions', () => {
    const { onChange } = renderEditor([
      { id: 'a', label: 'A', position: 0 },
      { id: 'b', label: 'B', position: 1 },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Move A down' }))
    const next = onChange.mock.calls[0]![0] as WorkflowParameter[]
    expect(next.map((p) => p.id)).toEqual(['b', 'a'])
    expect(next.map((p) => p.position)).toEqual([0, 1])
  })
})
