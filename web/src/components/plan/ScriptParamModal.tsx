import { useT } from '../../hooks/useT'
import type { WorkflowParameter } from '@shared/types.js'
import { isParameterSatisfied } from '@shared/workflow-params.js'
import { scriptInputDefaults } from '@shared/script-params.js'
import { ParameterPromptModal } from './ParameterPromptModal'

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
  const initialValues = scriptInputDefaults(parameters)

  return (
    <ParameterPromptModal
      title={t({ en: 'Run: {{name}}', fr: 'Exécuter : {{name}}' }, { name: scriptName })}
      parameters={parameters}
      initialValues={initialValues}
      isComplete={(values) => parameters.every((p) => isParameterSatisfied(p, values[p.id]))}
      confirmLabel={t({ en: 'Run script', fr: 'Exécuter le script' })}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}
