// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ParameterEditor, parseOptions } from './ParameterEditor'
import type { WorkflowParameter } from '@shared/types.js'

function param(overrides: Partial<WorkflowParameter> = {}): WorkflowParameter {
  return { id: 'branch', label: 'Branch', ...overrides }
}

function renderEditor(parameter: WorkflowParameter, onChange = vi.fn()) {
  render(
    <ParameterEditor
      parameter={parameter}
      onChange={onChange}
      onRemove={vi.fn()}
      canMoveUp={false}
      canMoveDown={false}
    />,
  )
  return onChange
}

afterEach(cleanup)

describe('parseOptions', () => {
  it('splits and trims a comma-separated list', () => {
    expect(parseOptions('a, b ,c')).toEqual(['a', 'b', 'c'])
  })

  it('drops empty entries', () => {
    expect(parseOptions('a,,b,')).toEqual(['a', 'b'])
  })
})

describe('ParameterEditor', () => {
  it('shows every supported type in the type selector', () => {
    const onChange = renderEditor(param())
    const select = screen.getByLabelText('Type of Branch') as HTMLSelectElement
    expect([...select.options].map((o) => o.value)).toEqual(['text', 'textarea', 'number', 'boolean', 'select'])
    fireEvent.change(select, { target: { value: 'number' } })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ type: 'number' }))
  })

  it('offers a true/false default for booleans', () => {
    renderEditor(param({ type: 'boolean' }))
    const options = screen.getAllByRole('option').filter((o) => o.textContent === 'true' || o.textContent === 'false')
    expect(options).toHaveLength(2)
  })

  it('edits the select option list', () => {
    const onChange = renderEditor(param({ type: 'select', options: ['a'] }))
    fireEvent.change(screen.getByLabelText('Options'), { target: { value: 'a, b' } })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ options: ['a', 'b'] }))
  })

  it('drops a default that is no longer in the option list', () => {
    const onChange = renderEditor(param({ type: 'select', options: ['a', 'b'], defaultValue: 'b' }))
    fireEvent.change(screen.getByLabelText('Options'), { target: { value: 'a, c' } })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ options: ['a', 'c'], defaultValue: undefined }))
  })

  it('keeps a default that is still offered', () => {
    const onChange = renderEditor(param({ type: 'select', options: ['a', 'b'], defaultValue: 'b' }))
    fireEvent.change(screen.getByLabelText('Options'), { target: { value: 'b, c' } })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ defaultValue: 'b' }))
  })

  it('clears the default when the select default is set to none', () => {
    const onChange = renderEditor(param({ type: 'select', options: ['a'], defaultValue: 'a' }))
    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[]
    const defaultSelect = selects[selects.length - 1]!
    fireEvent.change(defaultSelect, { target: { value: '' } })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ defaultValue: undefined }))
  })

  it('writes the default value for a text parameter', () => {
    const onChange = renderEditor(param())
    fireEvent.change(screen.getByPlaceholderText('Default'), { target: { value: 'main' } })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ defaultValue: 'main' }))
  })
})
