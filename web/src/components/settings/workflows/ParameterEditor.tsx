import { useT } from '../../../hooks/useT'
import type { WorkflowParameter } from '@shared/types.js'
import { WORKFLOW_PARAMETER_TYPES, parameterDefault, parameterType } from '@shared/workflow-params.js'

const inputClass =
  'px-2 py-1 bg-bg-tertiary border border-border rounded text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary'
const labelClass = 'text-[10px] text-text-muted uppercase tracking-wider'

export const PARAMETER_TYPE_LABELS: Record<string, { en: string; fr: string }> = {
  text: { en: 'Text', fr: 'Texte' },
  textarea: { en: 'Textarea', fr: 'Zone de texte' },
  number: { en: 'Number', fr: 'Nombre' },
  boolean: { en: 'Boolean', fr: 'Booléen' },
  select: { en: 'Select', fr: 'Liste' },
}

/** Split a comma-separated options field into the stored option list. */
export function parseOptions(raw: string): string[] {
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o !== '')
}

function defaultEditor(
  param: WorkflowParameter,
  onChange: (next: WorkflowParameter) => void,
  t: ReturnType<typeof useT>,
): React.ReactNode {
  const type = parameterType(param)
  if (type === 'boolean') {
    const current = parameterDefault(param) ?? 'false'
    return (
      <select
        value={current}
        onChange={(e) => onChange({ ...param, defaultValue: e.target.value })}
        className={inputClass}
      >
        <option value="false">{t({ en: 'false', fr: 'faux' })}</option>
        <option value="true">{t({ en: 'true', fr: 'vrai' })}</option>
      </select>
    )
  }
  if (type === 'select') {
    const options = param.options ?? []
    return (
      <select
        value={parameterDefault(param) ?? ''}
        onChange={(e) => onChange({ ...param, defaultValue: e.target.value || undefined })}
        disabled={options.length === 0}
        className={inputClass}
      >
        <option value="">{t({ en: '(none)', fr: '(aucune)' })}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    )
  }
  return (
    <input
      type={type === 'number' ? 'number' : 'text'}
      value={param.defaultValue ?? ''}
      onChange={(e) => onChange({ ...param, defaultValue: e.target.value || undefined })}
      placeholder={t({ en: 'Default', fr: 'Défaut' })}
      className={`${inputClass} w-full`}
    />
  )
}

interface ParameterEditorProps {
  parameter: WorkflowParameter
  onChange: (next: WorkflowParameter) => void
  onRemove: () => void
  onMoveUp?: () => void
  onMoveDown?: () => void
  canMoveUp: boolean
  canMoveDown: boolean
}

export function ParameterEditor({
  parameter,
  onChange,
  onRemove,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
}: ParameterEditorProps) {
  const t = useT()
  const type = parameterType(parameter)

  return (
    <div className="flex items-end gap-1.5 flex-nowrap">
      <div className="w-[72px] shrink-0">
        <label className={labelClass} htmlFor={`param-id-${parameter.id}`}>
          {t({ en: 'ID', fr: 'ID' })}
        </label>
        <input
          id={`param-id-${parameter.id}`}
          value={parameter.id}
          onChange={(e) => onChange({ ...parameter, id: e.target.value })}
          placeholder={t({ en: 'param_id', fr: 'param_id' })}
          className={`${inputClass} w-full font-mono`}
        />
      </div>
      <div className="w-[88px] shrink-0">
        <label className={labelClass} htmlFor={`param-label-${parameter.id}`}>
          {t({ en: 'Label', fr: 'Libellé' })}
        </label>
        <input
          id={`param-label-${parameter.id}`}
          value={parameter.label}
          onChange={(e) => onChange({ ...parameter, label: e.target.value })}
          className={`${inputClass} w-full`}
        />
      </div>
      <div className="w-[88px] shrink-0">
        <label className={labelClass}>{t({ en: 'Type', fr: 'Type' })}</label>
        <select
          value={type}
          onChange={(e) => onChange({ ...parameter, type: e.target.value as WorkflowParameter['type'] })}
          className={`${inputClass} w-full`}
          aria-label={t({
            en: `Type of ${parameter.label || parameter.id}`,
            fr: `Type de ${parameter.label || parameter.id}`,
          })}
        >
          {WORKFLOW_PARAMETER_TYPES.map((value) => (
            <option key={value} value={value}>
              {t(PARAMETER_TYPE_LABELS[value]!)}
            </option>
          ))}
        </select>
      </div>
      <div className="w-[104px] shrink-0">
        <label className={labelClass}>{t({ en: 'Default', fr: 'Défaut' })}</label>
        {defaultEditor(parameter, onChange, t)}
      </div>
      {type === 'select' && (
        <div className="w-[104px] shrink-0">
          <label className={labelClass} htmlFor={`param-options-${parameter.id}`}>
            {t({ en: 'Options', fr: 'Options' })}
          </label>
          <input
            id={`param-options-${parameter.id}`}
            value={(parameter.options ?? []).join(', ')}
            onChange={(e) => {
              const options = parseOptions(e.target.value)
              const current = parameterDefault(parameter)
              const keep = current && options.includes(current) ? current : undefined
              onChange({ ...parameter, options, defaultValue: keep })
            }}
            placeholder={t({ en: 'a, b, c', fr: 'a, b, c' })}
            className={`${inputClass} w-full`}
          />
        </div>
      )}
      <div className="flex-1 min-w-[90px]">
        <label className={labelClass}>{t({ en: 'Description', fr: 'Description' })}</label>
        <input
          value={parameter.description ?? ''}
          onChange={(e) => onChange({ ...parameter, description: e.target.value || undefined })}
          className={`${inputClass} w-full`}
        />
      </div>
      <label className="flex items-center gap-1 text-[10px] text-text-muted whitespace-nowrap pb-1.5">
        <input
          type="checkbox"
          checked={parameter.required ?? false}
          onChange={(e) => onChange({ ...parameter, required: e.target.checked || undefined })}
          className="rounded border-border"
        />
        {t({ en: 'Req.', fr: 'Oblig.' })}
      </label>
      <div className="flex gap-0.5">
        <button
          onClick={onMoveUp}
          disabled={!canMoveUp}
          className="p-1 text-text-muted hover:text-text-primary disabled:opacity-30 transition-colors"
          title={t({ en: 'Move up', fr: 'Monter' })}
          aria-label={t({
            en: `Move ${parameter.label || parameter.id} up`,
            fr: `Monter ${parameter.label || parameter.id}`,
          })}
        >
          ▲
        </button>
        <button
          onClick={onMoveDown}
          disabled={!canMoveDown}
          className="p-1 text-text-muted hover:text-text-primary disabled:opacity-30 transition-colors"
          title={t({ en: 'Move down', fr: 'Descendre' })}
          aria-label={t({
            en: `Move ${parameter.label || parameter.id} down`,
            fr: `Descendre ${parameter.label || parameter.id}`,
          })}
        >
          ▼
        </button>
      </div>
      <button
        onClick={onRemove}
        className="p-1 text-text-muted hover:text-accent-error transition-colors"
        title={t({ en: 'Remove parameter', fr: 'Supprimer le paramètre' })}
        aria-label={t({
          en: `Remove ${parameter.label || parameter.id}`,
          fr: `Supprimer ${parameter.label || parameter.id}`,
        })}
      >
        ✕
      </button>
    </div>
  )
}
