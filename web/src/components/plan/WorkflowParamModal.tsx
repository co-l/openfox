import { useT } from '../../hooks/useT'
import type { WorkflowParameter } from '@shared/types.js'
import { withParameterDefaults } from '@shared/workflow-params.js'
import { ParameterPromptModal } from './ParameterPromptModal'

interface WorkflowParamModalProps {
  workflowName: string
  parameters: WorkflowParameter[]
  onConfirm: (params: Record<string, string>) => void
  onCancel: () => void
  confirmLabel?: string
}

export function WorkflowParamModal({
  workflowName,
  parameters,
  onConfirm,
  onCancel,
  confirmLabel = 'Run workflow',
}: WorkflowParamModalProps) {
  const t = useT()
  const sorted = [...parameters].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  const initialValues = withParameterDefaults(sorted, {})

  const isComplete = (values: Record<string, string>) =>
    sorted.every((p) => {
      if (!p.required) return true
      return (values[p.id]?.trim() ?? '') !== ''
    })

  return (
    <ParameterPromptModal
      title={t({ en: 'Run: {{name}}', fr: 'Exécuter : {{name}}' }, { name: workflowName })}
      parameters={sorted}
      initialValues={initialValues}
      isComplete={isComplete}
      confirmLabel={
        confirmLabel === 'Run workflow' ? t({ en: 'Run workflow', fr: 'Exécuter le workflow' }) : confirmLabel
      }
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}
