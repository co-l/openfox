import { AutoTextarea } from '../settings/workflows/AutoTextarea'
import { useT } from '../../hooks/useT'
import { parameterType } from '@shared/workflow-params.js'
import type { WorkflowParameter } from '@shared/types.js'
import { shouldAutofocus } from '../../lib/device'

const fieldClass =
  'mt-1 w-full px-3 py-1.5 bg-bg-tertiary border border-border rounded text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-primary'

interface ParameterFieldsProps {
  parameters: WorkflowParameter[]
  values: Record<string, string>
  onChange: (id: string, value: string) => void
}

/**
 * Renders one type-aware widget per parameter: text, textarea, number, boolean
 * toggle or select. Shared by the workflow and script launch modals so both
 * ask for input the same way.
 */
export function ParameterFields({ parameters, values, onChange }: ParameterFieldsProps) {
  const t = useT()

  return (
    <>
      {parameters.map((p, index) => {
        const type = parameterType(p)
        const value = values[p.id] ?? ''
        const autofocus = index === 0 && shouldAutofocus()
        return (
          <label key={p.id} className="block">
            <span className="text-sm text-text-primary font-medium">
              {p.label || p.id}
              {p.required && <span className="text-accent-error ml-1">*</span>}
            </span>
            {p.description && <span className="block text-xs text-text-muted mt-0.5">{p.description}</span>}
            {type === 'textarea' ? (
              <AutoTextarea
                value={value}
                onChange={(e) => onChange(p.id, e.target.value)}
                rows={3}
                placeholder={p.label || p.id}
                className={`${fieldClass} resize-none`}
              />
            ) : type === 'number' ? (
              <input
                type="number"
                value={value}
                onChange={(e) => onChange(p.id, e.target.value)}
                placeholder={p.label || p.id}
                className={fieldClass}
                autoFocus={autofocus}
              />
            ) : type === 'boolean' ? (
              <div className="mt-1">
                <button
                  type="button"
                  role="switch"
                  aria-checked={value === 'true'}
                  aria-label={p.label || p.id}
                  onClick={() => onChange(p.id, value === 'true' ? 'false' : 'true')}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    value === 'true' ? 'bg-accent-primary' : 'bg-bg-tertiary'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      value === 'true' ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
                <span className="ml-2 text-xs text-text-muted">
                  {value === 'true' ? t({ en: 'true', fr: 'vrai' }) : t({ en: 'false', fr: 'faux' })}
                </span>
              </div>
            ) : type === 'select' ? (
              <select
                value={value}
                onChange={(e) => onChange(p.id, e.target.value)}
                className={fieldClass}
                autoFocus={autofocus}
              >
                {(p.options ?? []).map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={value}
                onChange={(e) => onChange(p.id, e.target.value)}
                placeholder={p.label || p.id}
                className={fieldClass}
                autoFocus={autofocus}
              />
            )}
          </label>
        )
      })}
    </>
  )
}
