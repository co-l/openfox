import { ConfigListEditor } from './ConfigListEditor'
import { InfoHint } from '../../shared/InfoHint'
import { Toggle } from '../../shared/Toggle'
import { useT } from '../../../hooks/useT'
import type { PluginAgentTypeConfigField } from '@shared/plugin.js'

interface AgentConfigFieldsProps {
  fields: PluginAgentTypeConfigField[]
  /** Current values, keyed by field key; a missing key falls back to `default`. */
  values: Record<string, unknown>
  isReadOnly: boolean
  onChange: (key: string, value: string | number | boolean) => void
}

/**
 * Renders the config fields a plugin agent type declares (boolean toggle,
 * select with hint, list editor, textarea, number/text input), including the
 * `visibleWhen` conditions evaluated against the current values.
 */
export function AgentConfigFields({ fields, values, isReadOnly, onChange }: AgentConfigFieldsProps) {
  const t = useT()

  const isVisible = (field: PluginAgentTypeConfigField): boolean => {
    const condition = field.visibleWhen
    if (!condition) return true
    const dependency = values[condition.key] ?? fields.find((f) => f.key === condition.key)?.default
    return condition.equals.includes(String(dependency ?? ''))
  }

  return (
    <>
      {fields.filter(isVisible).map((field) => {
        const value = values[field.key] ?? field.default
        const labelText = t(field.label)
        const description = field.description ? t(field.description) : undefined
        const selectedOptionHint = field.options?.find((option) => option.value === String(value ?? ''))?.hint
        const selectedOptionHintText = selectedOptionHint ? t(selectedOptionHint) : undefined

        if (field.type === 'boolean') {
          return (
            <div key={field.key} className="flex items-center gap-2">
              <Toggle
                enabled={value === true}
                onClick={() => !isReadOnly && onChange(field.key, !(value === true))}
                label={labelText}
              />
              <span className="text-xs text-text-secondary">{labelText}</span>
            </div>
          )
        }

        return (
          <div key={field.key}>
            <label className="block text-xs text-text-secondary mb-1">{labelText}</label>
            {field.type === 'select' ? (
              <div className="flex items-center gap-1.5">
                <select
                  value={String(value ?? '')}
                  disabled={isReadOnly}
                  onChange={(e) => onChange(field.key, e.target.value)}
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-sm text-text-primary bg-bg-tertiary border border-border rounded"
                >
                  {(field.options ?? []).map((option) => (
                    <option key={option.value} value={option.value}>
                      {t(option.label)}
                    </option>
                  ))}
                </select>
                {selectedOptionHintText && (
                  <InfoHint
                    hint={selectedOptionHintText}
                    label={t({ en: 'How this works', fr: 'Comment ça marche' })}
                  />
                )}
              </div>
            ) : field.type === 'list' ? (
              <ConfigListEditor
                field={field}
                value={String(value ?? '[]')}
                disabled={isReadOnly}
                onChange={(next) => onChange(field.key, next)}
                t={t}
              />
            ) : field.type === 'textarea' ? (
              <textarea
                value={String(value ?? '')}
                disabled={isReadOnly}
                placeholder={field.placeholder ? t(field.placeholder) : undefined}
                onChange={(e) => onChange(field.key, e.target.value)}
                rows={4}
                className="w-full px-2.5 py-1.5 text-sm font-mono text-text-primary bg-bg-tertiary border border-border rounded resize-y"
              />
            ) : (
              <input
                type={field.type === 'number' ? 'number' : 'text'}
                value={String(value ?? '')}
                disabled={isReadOnly}
                placeholder={field.placeholder ? t(field.placeholder) : undefined}
                onChange={(e) => onChange(field.key, e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm text-text-primary bg-bg-tertiary border border-border rounded"
              />
            )}
            {description && <p className="text-[10px] text-text-muted mt-0.5">{description}</p>}
          </div>
        )
      })}
    </>
  )
}
