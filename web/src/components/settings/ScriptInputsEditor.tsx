import { useT } from '../../hooks/useT'
import { ParameterEditor } from './workflows/ParameterEditor'
import type { WorkflowParameter } from '@shared/types.js'

interface ScriptInputsEditorProps {
  inputs: WorkflowParameter[]
  onChange: (inputs: WorkflowParameter[]) => void
}

function nextInputId(inputs: WorkflowParameter[]): string {
  let i = 1
  while (inputs.some((p) => p.id === `input${i}`)) i++
  return `input${i}`
}

/**
 * Declares the launch inputs of a script: for each one, an id, a label, a type
 * (text / textarea / number / boolean / select), a default value, the select
 * options, a description and the required flag. Undeclared inputs fall back to
 * the `{{placeholders}}` of the command rendered as plain text fields.
 */
export function ScriptInputsEditor({ inputs, onChange }: ScriptInputsEditorProps) {
  const t = useT()

  const update = (index: number, next: WorkflowParameter) => {
    onChange(inputs.map((p, i) => (i === index ? next : p)))
  }

  const remove = (index: number) => onChange(inputs.filter((_, i) => i !== index))

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= inputs.length) return
    const next = [...inputs]
    ;[next[index], next[target]] = [next[target]!, next[index]!]
    onChange(next.map((p, i) => ({ ...p, position: i })))
  }

  const add = () => {
    const id = nextInputId(inputs)
    onChange([...inputs, { id, label: id, type: 'text', position: inputs.length }])
  }

  return (
    <div className="border-t border-border pt-3 mt-3">
      <div className="flex items-center justify-between mb-2">
        <label className="block text-xs text-text-secondary">{t({ en: 'Inputs', fr: 'Entrées' })}</label>
        <button type="button" onClick={add} className="text-[11px] text-accent-primary hover:text-accent-primary/80">
          {t({ en: '+ Add input', fr: '+ Ajouter une entrée' })}
        </button>
      </div>

      {inputs.length === 0 ? (
        <p className="text-text-muted text-[10px]">
          {t({
            en: 'No input declared — the {{placeholders}} of the command are asked as plain text when the script runs.',
            fr: 'Aucune entrée déclarée — les {{placeholders}} de la commande sont demandés en texte libre au lancement.',
          })}
        </p>
      ) : (
        <div className="space-y-1.5">
          {inputs.map((input, index) => (
            <ParameterEditor
              key={`${input.id}-${index}`}
              parameter={input}
              onChange={(next) => update(index, next)}
              onRemove={() => remove(index)}
              canMoveUp={index > 0}
              canMoveDown={index < inputs.length - 1}
              onMoveUp={() => move(index, -1)}
              onMoveDown={() => move(index, 1)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
