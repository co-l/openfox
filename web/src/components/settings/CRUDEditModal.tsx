import type { ReactNode } from 'react'
import { Modal } from '../shared/SelfContainedModal'
import { ErrorBanner, ModalActions } from './CRUDModal'

interface CRUDEditModalProps {
  isOpen: boolean
  onClose: () => void
  title: string
  saving: boolean
  saveDisabled?: boolean
  error: string
  onSave: () => void
  children: ReactNode
}

/**
 * Edit shell of a settings CRUD modal: same Dialog, footer actions and error
 * banner for every entity, with the entity-specific fields as children.
 */
export function CRUDEditModal({
  isOpen,
  onClose,
  title,
  saving,
  saveDisabled,
  error,
  onSave,
  children,
}: CRUDEditModalProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="xl"
      footer={<ModalActions onCancel={onClose} onSave={onSave} saving={saving} saveDisabled={saveDisabled} />}
    >
      <div className="flex flex-col h-full">
        {error && <ErrorBanner message={error} />}
        <div className="space-y-3 mb-3">{children}</div>
      </div>
    </Modal>
  )
}
