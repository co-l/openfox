import { useState } from 'react'
import { Modal } from '../shared/SelfContainedModal'
import { ParameterFields } from './ParameterFields'
import { useT } from '../../hooks/useT'
import type { WorkflowParameter } from '@shared/types.js'
import { isParameterSatisfied } from '@shared/workflow-params.js'
import { scriptInputDefaults } from '@shared/script-params.js'
import { shouldAutofocus } from '../../lib/device'

interface ScriptParamModalProps {
  scriptName: string
  parameters: WorkflowParameter[]
  onConfirm: (params: Record<string, string>) => void
  onCancel: () => void
}

/**
 * Asks for a script's inputs before running it — the same modal experience as
 * launching a workflow, so typed inputs (select / boolean / textarea / number)
 * and their declared defaults behave identically.
 */
export function ScriptParamModal({ scriptName, parameters, onConfirm, onCancel }: ScriptParamModalProps) {
  const t = useT()
  // Seed declared defaults (selects fall back to their first option, booleans
  // to their declared 'true'/'false'); inferred text fields start empty.
  const [values, setValues] = useState<Record<string, string>>(() => scriptInputDefaults(parameters))

  const setValue = (id: string, value: string) => setValues((prev) => ({ ...prev, [id]: value }))

  const allSatisfied = parameters.every((p) => isParameterSatisfied(p, values[p.id]))

  const handleSubmit = () => {
    const collected: Record<string, string> = {}
    for (const p of parameters) {
      const v = values[p.id]?.trim()
      if (v) collected[p.id] = v
    }
    onConfirm(collected)
  }

  return (
    <Modal
      isOpen
      onClose={onCancel}
      title={t({ en: 'Run: {{name}}', fr: 'Exécuter : {{name}}' }, { name: scriptName })}
      size="sm"
      closeOnEscape
      closeOnBackdropClick
      footer={
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 text-sm text-text-muted hover:text-text-primary transition-colors"
          >
            {t({ en: 'Cancel', fr: 'Annuler' })}
          </button>
          <button
            onClick={handleSubmit}
            disabled={!allSatisfied}
            autoFocus={shouldAutofocus() && parameters.length === 0}
            className="px-4 py-1.5 text-sm font-medium rounded bg-accent-primary/20 text-accent-primary hover:bg-accent-primary/30 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            {t({ en: 'Run script', fr: 'Exécuter le script' })}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <ParameterFields parameters={parameters} values={values} onChange={setValue} />
      </div>
    </Modal>
  )
}
