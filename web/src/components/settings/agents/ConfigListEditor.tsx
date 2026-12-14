import { PlusIcon, TrashIcon } from '../../shared/icons'
import type { PluginAgentTypeConfigField } from '@shared/plugin.js'

type Translate = (value: { en: string; fr: string }) => string

const FIELD_CLASS =
  'w-full px-2 py-1 text-sm text-text-primary bg-bg-tertiary border border-border rounded focus:outline-none focus:ring-1 focus:ring-accent-primary'

interface ConfigListEditorProps {
  field: PluginAgentTypeConfigField
  /** The stored value: a JSON array of row objects. */
  value: string
  disabled: boolean
  onChange: (value: string) => void
  t: Translate
}

function parseRows(value: string): Array<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(value) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (row): row is Record<string, unknown> => typeof row === 'object' && row !== null && !Array.isArray(row),
    )
  } catch {
    return []
  }
}

function emptyRow(field: PluginAgentTypeConfigField): Record<string, unknown> {
  const row: Record<string, unknown> = {}
  for (const sub of field.itemFields ?? []) {
    row[sub.key] = typeof sub.default === 'string' ? sub.default : ''
  }
  return row
}

/**
 * Row editor for a plugin agent type's `list` config field.
 *
 * The value travels as a JSON array string, matching the plugin settings `list`
 * field, so a plugin can read it with a single `JSON.parse` on the engine side.
 */
export function ConfigListEditor({ field, value, disabled, onChange, t }: ConfigListEditorProps) {
  const rows = parseRows(value)
  const subFields = field.itemFields ?? []
  const addLabel = field.addLabel ? t(field.addLabel) : t({ en: 'Add', fr: 'Ajouter' })
  const removeLabel = field.removeLabel ? t(field.removeLabel) : t({ en: 'Remove', fr: 'Supprimer' })

  const commit = (next: Array<Record<string, unknown>>) => onChange(JSON.stringify(next))
  const updateRow = (index: number, key: string, next: unknown) =>
    commit(rows.map((row, position) => (position === index ? { ...row, [key]: next } : row)))

  return (
    <div className="flex flex-col gap-2">
      {rows.map((row, index) => (
        <div key={`${field.key}-${index}`} className="flex items-end gap-2">
          {subFields.map((sub) => (
            <div key={sub.key} className="flex-1 min-w-0 flex flex-col gap-0.5">
              <label className="text-[10px] text-text-muted">{t(sub.label)}</label>
              {sub.type === 'select' ? (
                <select
                  value={String(row[sub.key] ?? '')}
                  disabled={disabled}
                  onChange={(event) => updateRow(index, sub.key, event.target.value)}
                  className={FIELD_CLASS}
                >
                  {(sub.options ?? []).map((option) => (
                    <option key={option.value} value={option.value}>
                      {t(option.label)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type={sub.type === 'number' ? 'number' : 'text'}
                  value={String(row[sub.key] ?? '')}
                  disabled={disabled}
                  placeholder={sub.placeholder ? t(sub.placeholder) : undefined}
                  onChange={(event) => updateRow(index, sub.key, event.target.value)}
                  className={FIELD_CLASS}
                />
              )}
            </div>
          ))}
          <button
            type="button"
            aria-label={removeLabel}
            title={removeLabel}
            disabled={disabled}
            onClick={() => commit(rows.filter((_, position) => position !== index))}
            className="mb-0.5 rounded p-1.5 text-text-muted hover:text-accent-error hover:bg-bg-tertiary disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <TrashIcon />
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => commit([...rows, emptyRow(field)])}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-accent-primary bg-accent-primary/10 hover:bg-accent-primary/20 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          <PlusIcon className="w-3 h-3" />
          {addLabel}
        </button>
      </div>
    </div>
  )
}
