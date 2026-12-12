import { useEffect, useRef, useState } from 'react'
import { Modal } from '../shared/SelfContainedModal'
import { EditButton } from '../shared/IconButton'
import { PlayIcon } from '../shared/icons'
import {
  createScript,
  updateScript,
  deleteScript,
  runScript,
  type ScriptInfo,
  type ScriptFull,
} from '../../lib/scripts-actions'
import { useResource } from '../../hooks/useResource'
import { scriptsResource, scriptResource } from '../../lib/resources'
import { ScriptParamModal } from '../plan/ScriptParamModal'
import { resolveScriptInputs } from '@shared/script-params.js'
import { ScriptInputsEditor } from './ScriptInputsEditor'
import type { WorkflowParameter } from '@shared/types.js'
import {
  useConfirmDialog,
  ConfirmButton,
  DeleteIcon,
  DuplicateIcon,
  ErrorBanner,
  DestinationSelector,
  ModalActions,
} from './CRUDModal'
import { ItemsHeader } from '../shared/ItemsHeader'
import { CRUDListScaffold } from './CRUDListScaffold'
import { NameIdFields } from './FormFields'
import { useCRUDForm } from './useCRUDForm'
import { useT } from '../../hooks/useT'

interface ScriptsModalProps {
  isOpen: boolean
  onClose: () => void
  initialEditId?: string | null
  /** Project root workdir this modal was opened from — scopes project scripts shown and saved. */
  projectDir?: string
  /** Session whose conversation receives the run output. Omit to run silently. */
  sessionId?: string
}

type ScriptFormData = {
  name: string
  id: string
  description: string
  timeout: string
  command: string
  inputs: WorkflowParameter[]
  destination: 'project' | 'user'
  [key: string]: unknown
}

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function toScript(full: ScriptFull): ScriptFormData {
  return {
    name: full.metadata.name,
    id: full.metadata.id,
    description: full.metadata.description ?? '',
    timeout: full.metadata.timeout !== undefined ? String(full.metadata.timeout) : '',
    command: full.command,
    inputs: full.metadata.inputs ?? [],
    destination: 'user',
  }
}

export function ScriptsModal({ isOpen, onClose, initialEditId, projectDir, sessionId }: ScriptsModalProps) {
  const t = useT()
  const { data: scriptsData, loading } = useResource(scriptsResource, projectDir)
  const defaults = scriptsData?.defaults ?? []
  const userItems = scriptsData?.userItems ?? []
  const projectItems = scriptsData?.projectItems ?? []

  const { view, editingId, formError, saving, formData, setView, setEditingId, setFormError, setFormData, setSaving } =
    useCRUDForm<ScriptFormData>()
  const { requestDelete, clearConfirm, isConfirming } = useConfirmDialog()
  const clearConfirmCalled = useRef(false)
  const [pendingRun, setPendingRun] = useState<{ id: string; name: string; parameters: WorkflowParameter[] } | null>(
    null,
  )

  const projectDirRef = useRef(projectDir)
  const initialEditIdRef = useRef(initialEditId)
  const setViewRef = useRef(setView)
  const setEditingIdRef = useRef(setEditingId)
  const setFormDataRef = useRef(setFormData)
  const setFormErrorRef = useRef(setFormError)
  const clearConfirmRef = useRef(clearConfirm)

  useEffect(() => {
    projectDirRef.current = projectDir
    initialEditIdRef.current = initialEditId
    setViewRef.current = setView
    setEditingIdRef.current = setEditingId
    setFormDataRef.current = setFormData
    setFormErrorRef.current = setFormError
    clearConfirmRef.current = clearConfirm
  })

  useEffect(() => {
    if (!isOpen) {
      clearConfirmCalled.current = false
      return
    }
    if (!clearConfirmCalled.current) {
      clearConfirmRef.current()
      clearConfirmCalled.current = true
    }
    if (initialEditIdRef.current) {
      scriptResource.refresh(initialEditIdRef.current, projectDirRef.current).then((script) => {
        if (!script) return
        setViewRef.current('edit')
        setEditingIdRef.current(script.metadata.id)
        setFormErrorRef.current('')
        setFormDataRef.current(toScript(script))
      })
    } else {
      setViewRef.current('list')
      setEditingIdRef.current(null)
    }
  }, [isOpen])

  const handleNew = () => {
    setFormData({
      name: '',
      id: '',
      description: '',
      timeout: '',
      command: '',
      inputs: [],
      destination: 'user',
    })
    setEditingId(null)
    setFormError('')
    setView('edit')
  }

  const handleEdit = async (scriptId: string) => {
    const script = await scriptResource.refresh(scriptId, projectDir)
    if (!script) return
    setEditingId(scriptId)
    setFormError('')
    setFormData(toScript(script))
    setView('edit')
  }

  const handleDuplicate = async (scriptId: string) => {
    const script = await scriptResource.refresh(scriptId, projectDir)
    if (!script) return
    setEditingId(null)
    setFormData({
      ...toScript(script),
      name: `${script.metadata.name} ${t({ en: '(copy)', fr: '(copie)' })}`,
      id: `${scriptId}-copy-${Date.now()}`,
    })
    setFormError('')
    setView('edit')
  }

  const handleDelete = async (scriptId: string) => {
    await deleteScript(scriptId, projectDir)
    clearConfirm()
  }

  /** Run immediately, or ask for inputs first when the script declares any. */
  const requestRun = async (script: ScriptInfo) => {
    const full = await scriptResource.refresh(script.id, projectDir)
    const parameters = resolveScriptInputs(full?.command, full?.metadata.inputs ?? script.inputs)
    if (parameters.length > 0) {
      setPendingRun({ id: script.id, name: script.name, parameters })
      return
    }
    await handleRun(script)
  }

  const handleRun = async (script: ScriptInfo, params?: Record<string, string>) => {
    // The server echoes the run into the session conversation; this modal only lists scripts.
    await runScript(script.id, projectDir, params, sessionId)
  }

  const handleSave = async () => {
    const id = editingId ?? formData.id
    if (!id || !formData.name || !formData.command.trim()) {
      setFormError(t({ en: 'Name and command are required.', fr: 'Le nom et la commande sont requis.' }))
      return
    }
    const timeout = formData.timeout.trim() === '' ? undefined : Number(formData.timeout)
    if (timeout !== undefined && (!Number.isFinite(timeout) || timeout <= 0)) {
      setFormError(t({ en: 'Timeout must be a positive number.', fr: 'Le délai doit être un nombre positif.' }))
      return
    }

    setSaving(true)
    setFormError('')

    const script: ScriptFull = {
      metadata: {
        id,
        name: formData.name,
        ...(formData.description ? { description: formData.description } : {}),
        ...(timeout !== undefined ? { timeout } : {}),
        ...(formData.inputs.length > 0 ? { inputs: formData.inputs } : {}),
      },
      command: formData.command,
    }

    const result = editingId
      ? await updateScript(editingId, script, projectDir)
      : await createScript(script, formData.destination as 'project' | 'user', projectDir)

    setSaving(false)

    if (!result.success) {
      setFormError(result.error ?? t({ en: 'Failed to save script.', fr: 'Échec de l’enregistrement du script.' }))
      return
    }

    if (initialEditId) onClose()
    else setView('list')
  }

  const handleNameChange = (name: string) => {
    setFormData((prev) => ({ ...prev, name, ...(editingId ? {} : { id: toSlug(name) }) }))
  }

  const handleCancel = () => {
    if (initialEditId) onClose()
    else setView('list')
  }

  const renderScriptItems = (items: ScriptInfo[]) =>
    items.map((script) => (
      <div
        key={script.id}
        className="flex items-center justify-between p-3 rounded border border-border bg-bg-tertiary"
      >
        <div className="min-w-0 flex-1 mr-3">
          <div className="text-text-primary text-sm font-medium">{script.name}</div>
          {script.description && <div className="text-text-muted text-xs truncate">{script.description}</div>}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            type="button"
            onClick={() => requestRun(script)}
            className="p-1.5 rounded text-text-muted hover:text-accent-primary hover:bg-bg-primary transition-colors"
            title={t({ en: 'Run', fr: 'Exécuter' })}
          >
            <PlayIcon />
          </button>
          <EditButton onClick={() => handleEdit(script.id)} />
          <DuplicateIcon onClick={() => handleDuplicate(script.id)} />
          {isConfirming(script.id, 'delete') ? (
            <ConfirmButton onConfirm={() => handleDelete(script.id)} onCancel={clearConfirm} />
          ) : (
            <DeleteIcon onClick={() => requestDelete(script.id)} />
          )}
        </div>
      </div>
    ))

  if (view === 'edit') {
    return (
      <Modal
        isOpen={isOpen}
        onClose={handleCancel}
        title={
          editingId ? t({ en: 'Edit Script', fr: 'Modifier le script' }) : t({ en: 'New Script', fr: 'Nouveau script' })
        }
        size="xl"
        footer={
          <ModalActions
            onCancel={handleCancel}
            onSave={handleSave}
            saving={saving}
            saveDisabled={!formData.name || !formData.command.trim()}
          />
        }
      >
        <div className="flex flex-col h-full">
          {formError && <ErrorBanner message={formError} />}

          <div className="space-y-3 mb-3">
            <NameIdFields
              name={formData.name}
              id={formData.id}
              nameLabel={t({ en: 'Name', fr: 'Nom' })}
              idLabel="ID"
              namePlaceholder={t({ en: 'Jira setup', fr: 'Configuration Jira' })}
              idPlaceholder="jira-setup"
              readOnlyId={!!editingId}
              onNameChange={handleNameChange}
              onIdChange={(id) => setFormData((prev) => ({ ...prev, id }))}
            />

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">
                  {t({ en: 'Description', fr: 'Description' })}{' '}
                  <span className="text-text-muted">{t({ en: '(optional)', fr: '(facultatif)' })}</span>
                </label>
                <input
                  value={formData.description}
                  onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                  className="w-full px-2 py-1.5 bg-bg-tertiary border border-border rounded text-sm focus:outline-none focus:ring-1 focus:ring-accent-primary"
                />
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">
                  {t({ en: 'Timeout (ms)', fr: 'Délai (ms)' })}{' '}
                  <span className="text-text-muted">{t({ en: '(optional)', fr: '(facultatif)' })}</span>
                </label>
                <input
                  type="number"
                  value={formData.timeout}
                  onChange={(e) => setFormData((prev) => ({ ...prev, timeout: e.target.value }))}
                  placeholder={t({ en: '60000', fr: '60000' })}
                  className="w-full px-2 py-1.5 bg-bg-tertiary border border-border rounded text-sm font-mono focus:outline-none focus:ring-1 focus:ring-accent-primary"
                />
              </div>
            </div>

            {!editingId && (
              <DestinationSelector
                value={formData.destination as 'project' | 'user'}
                onChange={(v) => setFormData((prev) => ({ ...prev, destination: v }))}
              />
            )}
          </div>

          <ScriptInputsEditor
            inputs={formData.inputs}
            onChange={(inputs) => setFormData((prev) => ({ ...prev, inputs }))}
          />

          <div className="flex-1 min-h-[120px] border-t border-border pt-3 flex flex-col">
            <label className="block text-xs text-text-secondary mb-1">{t({ en: 'Command', fr: 'Commande' })}</label>
            <textarea
              value={formData.command}
              onChange={(e) => setFormData((prev) => ({ ...prev, command: e.target.value }))}
              placeholder={t({ en: './scripts/jira-setup.sh {{issue}}', fr: './scripts/jira-setup.sh {{issue}}' })}
              className="h-64 w-full px-3 py-2 bg-bg-tertiary border border-border rounded text-sm font-mono resize-y focus:outline-none focus:ring-1 focus:ring-accent-primary"
            />
            <p className="text-text-muted text-[10px] mt-1">
              {t({
                en: 'Runs in the session workdir with no LLM call. Template variables are resolved when used from a workflow.',
                fr: 'S’exécute dans le workdir de la session sans appel LLM. Les variables de template sont résolues depuis un workflow.',
              })}
            </p>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t({ en: 'Scripts', fr: 'Scripts' })} size="lg">
      <CRUDListScaffold
        description={t({
          en: 'Scripts are reusable shell commands you can launch without any LLM call.',
          fr: 'Les scripts sont des commandes shell réutilisables, lançables sans aucun appel LLM.',
        })}
        onNew={handleNew}
        loading={loading}
        hasItems={defaults.length > 0 || userItems.length > 0 || projectItems.length > 0}
        loadingLabel={t({ en: 'Loading scripts...', fr: 'Chargement des scripts...' })}
        emptyLabel={t({ en: 'No scripts created yet.', fr: 'Aucun script créé pour l’instant.' })}
      >
        {defaults.length > 0 && (
          <ItemsHeader label={t({ en: 'Built-in', fr: 'Intégrés' })}>{renderScriptItems(defaults)}</ItemsHeader>
        )}

        {userItems.length > 0 && <ItemsHeader>{renderScriptItems(userItems)}</ItemsHeader>}

        {projectItems.length > 0 && (
          <div className="mt-4">
            <ItemsHeader label={t({ en: 'Project', fr: 'Projet' })}>{renderScriptItems(projectItems)}</ItemsHeader>
          </div>
        )}
      </CRUDListScaffold>

      {pendingRun && (
        <ScriptParamModal
          scriptName={pendingRun.name}
          parameters={pendingRun.parameters}
          onCancel={() => setPendingRun(null)}
          onConfirm={(params) => {
            const script = { id: pendingRun.id, name: pendingRun.name } as ScriptInfo
            setPendingRun(null)
            void handleRun(script, params)
          }}
        />
      )}
    </Modal>
  )
}
