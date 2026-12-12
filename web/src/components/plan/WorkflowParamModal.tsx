import { useState } from 'react'
import { Modal } from '../shared/SelfContainedModal'
import { ParameterFields } from './ParameterFields'
import { useT } from '../../hooks/useT'
import type { WorkflowParameter } from '@shared/types.js'
import { withParameterDefaults } from '@shared/workflow-params.js'
import { shouldAutofocus } from '../../lib/device'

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
  const [values, setValues] = useState<Record<string, string>>(() => withParameterDefaults(sorted, {}))

  const setValue = (id: string, value: string) => setValues((prev) => ({ ...prev, [id]: value }))

  const handleSubmit = () => {
    const collected: Record<string, string> = {}
    for (const p of sorted) {
      const v = values[p.id]?.trim()
      if (v) collected[p.id] = v
    }
    onConfirm(collected)
  }

  const allRequiredFilled = sorted.every((p) => {
    if (!p.required) return true
    return (values[p.id]?.trim() ?? '') !== ''
  })

  return (
    <Modal
      isOpen
      onClose={onCancel}
      title={t({ en: 'Run: {{name}}', fr: 'Exécuter : {{name}}' }, { name: workflowName })}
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
            disabled={!allRequiredFilled}
            autoFocus={shouldAutofocus() && sorted.length === 0}
            className="px-4 py-1.5 text-sm font-medium rounded bg-accent-primary/20 text-accent-primary hover:bg-accent-primary/30 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            {confirmLabel === 'Run workflow' ? t({ en: 'Run workflow', fr: 'Exécuter le workflow' }) : confirmLabel}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <ParameterFields parameters={sorted} values={values} onChange={setValue} />
      </div>
    </Modal>
  )
}
