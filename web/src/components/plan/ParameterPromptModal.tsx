import { useState } from 'react'
import { Modal } from '../shared/SelfContainedModal'
import { ParameterFields } from './ParameterFields'
import { useT } from '../../hooks/useT'
import type { WorkflowParameter } from '@shared/types.js'
import { shouldAutofocus } from '../../lib/device'

interface ParameterPromptModalProps {
  title: string
  parameters: WorkflowParameter[]
  /** Whether every parameter already holds an acceptable value. */
  isComplete: (values: Record<string, string>) => boolean
  confirmLabel: string
  initialValues: Record<string, string>
  onConfirm: (params: Record<string, string>) => void
  onCancel: () => void
}

/**
 * Modal shell shared by the workflow and script launch prompts: same title
 * layout, cancel/confirm buttons and parameter grid, so typed inputs behave
 * identically wherever a run is launched from.
 */
export function ParameterPromptModal({
  title,
  parameters,
  isComplete,
  confirmLabel,
  initialValues,
  onConfirm,
  onCancel,
}: ParameterPromptModalProps) {
  const t = useT()
  const [values, setValues] = useState<Record<string, string>>(initialValues)

  const setValue = (id: string, value: string) => setValues((prev) => ({ ...prev, [id]: value }))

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
      title={title}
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
            disabled={!isComplete(values)}
            autoFocus={shouldAutofocus() && parameters.length === 0}
            className="px-4 py-1.5 text-sm font-medium rounded bg-accent-primary/20 text-accent-primary hover:bg-accent-primary/30 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            {confirmLabel}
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
