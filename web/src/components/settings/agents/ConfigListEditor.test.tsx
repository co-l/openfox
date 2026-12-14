// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigListEditor } from './ConfigListEditor'
import type { PluginAgentTypeConfigField } from '@shared/plugin.js'

const t = (value: { en: string; fr: string }) => value.en

const choiceField: PluginAgentTypeConfigField = {
  key: 'criteriaChoice',
  label: { en: 'Criteria', fr: 'Critères' },
  type: 'list',
  addLabel: { en: 'Add option', fr: 'Ajouter une option' },
  removeLabel: { en: 'Remove option', fr: "Supprimer l'option" },
  itemFields: [
    { key: 'label', label: { en: 'Label', fr: 'Étiquette' }, type: 'text' },
    { key: 'description', label: { en: 'Covers', fr: 'Couvre' }, type: 'text' },
  ],
}

describe('ConfigListEditor', () => {
  it('renders one row per stored item', () => {
    const value = JSON.stringify([
      { label: 'billing', description: 'invoices' },
      { label: 'sales', description: 'pricing' },
    ])
    render(<ConfigListEditor field={choiceField} value={value} disabled={false} onChange={() => {}} t={t} />)

    expect(screen.getByDisplayValue('billing')).toBeTruthy()
    expect(screen.getByDisplayValue('sales')).toBeTruthy()
  })

  it('appends an empty row when the add button is clicked', async () => {
    const onChange = vi.fn()
    render(<ConfigListEditor field={choiceField} value="[]" disabled={false} onChange={onChange} t={t} />)

    await userEvent.click(screen.getByRole('button', { name: /Add option/i }))

    expect(onChange).toHaveBeenCalledWith(JSON.stringify([{ label: '', description: '' }]))
  })

  it('removes the clicked row', async () => {
    const onChange = vi.fn()
    const value = JSON.stringify([
      { label: 'billing', description: 'invoices' },
      { label: 'sales', description: 'pricing' },
    ])
    render(<ConfigListEditor field={choiceField} value={value} disabled={false} onChange={onChange} t={t} />)

    await userEvent.click(screen.getAllByRole('button', { name: /Remove option/i })[0]!)

    expect(onChange).toHaveBeenCalledWith(JSON.stringify([{ label: 'sales', description: 'pricing' }]))
  })

  it('updates a single sub-field without losing the others', async () => {
    const onChange = vi.fn()
    const value = JSON.stringify([{ label: 'billing', description: 'invoices' }])
    render(<ConfigListEditor field={choiceField} value={value} disabled={false} onChange={onChange} t={t} />)

    await userEvent.type(screen.getByDisplayValue('invoices'), '!')

    expect(onChange).toHaveBeenLastCalledWith(JSON.stringify([{ label: 'billing', description: 'invoices!' }]))
  })

  it('survives a corrupt stored value', () => {
    render(<ConfigListEditor field={choiceField} value="not json" disabled={false} onChange={() => {}} t={t} />)
    expect(screen.getByRole('button', { name: /Add option/i })).toBeTruthy()
  })

  it('disables every control when read-only', () => {
    render(
      <ConfigListEditor
        field={choiceField}
        value={JSON.stringify([{ label: 'billing', description: '' }])}
        disabled
        onChange={() => {}}
        t={t}
      />,
    )
    expect((screen.getByRole('button', { name: /Add option/i }) as HTMLButtonElement).disabled).toBe(true)
  })
})
