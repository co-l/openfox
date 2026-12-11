import { useState } from 'react'
import { useT } from '../../hooks/useT'
import { Button } from '../shared/Button'
import { ConfirmModal } from '../shared/ConfirmModal'
import { useBackups } from '../../hooks/useBackups'
import { createBackupNow, deleteBackupById, restoreBackupById } from '../../lib/resources'
import { formatFileSize } from '../../lib/attachment-utils'
import { authFetch } from '../../lib/api'

interface BackupsSectionProps {
  /** Currently selected update channel, recorded on manual backups. */
  channel?: string
}

export function BackupsSection({ channel }: BackupsSectionProps) {
  const t = useT()
  const { backups, loading } = useBackups()

  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [restoreTargetId, setRestoreTargetId] = useState<string | null>(null)
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)

  const flash = (message: string, ms = 4000) => {
    setStatus(message)
    setTimeout(() => setStatus(null), ms)
  }

  const handleCreateBackup = async () => {
    if (busy) return
    setBusy(true)
    setStatus(t({ en: 'Creating backup…', fr: 'Création de la sauvegarde…' }))
    try {
      await createBackupNow('manual', channel)
      flash(t({ en: 'Backup created successfully!', fr: 'Sauvegarde créée avec succès !' }))
    } catch {
      flash(t({ en: 'Failed to create backup', fr: 'Échec de la création de la sauvegarde' }))
    } finally {
      setBusy(false)
    }
  }

  /** True once a restore has been staged that needs a process restart. */
  const [restartPending, setRestartPending] = useState(false)
  const [restarting, setRestarting] = useState(false)

  const handleRestart = async () => {
    if (restarting) return
    setRestarting(true)
    setStatus(t({ en: 'Restarting OpenFox…', fr: 'Redémarrage d’OpenFox…' }))
    try {
      await authFetch('/api/auto-update/restart', { method: 'POST' })
    } catch {
      // The server is expected to become unreachable during the restart.
    }
    setTimeout(() => window.location.reload(), 3000)
  }

  const handleConfirmRestore = async () => {
    if (!restoreTargetId) return
    const id = restoreTargetId
    setRestoreTargetId(null)
    setStatus(t({ en: 'Restoring backup…', fr: 'Restauration de la sauvegarde…' }))
    try {
      const { requiresRestart } = await restoreBackupById(id)
      if (requiresRestart) setRestartPending(true)
      flash(
        requiresRestart
          ? t({
              en: 'Backup restored. Restart OpenFox to apply the database.',
              fr: 'Sauvegarde restaurée. Redémarrez OpenFox pour appliquer la base de données.',
            })
          : t({ en: 'Backup restored!', fr: 'Sauvegarde restaurée !' }),
        6000,
      )
    } catch {
      flash(t({ en: 'Failed to restore backup', fr: 'Échec de la restauration' }), 5000)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTargetId) return
    const id = deleteTargetId
    setDeleteTargetId(null)
    try {
      await deleteBackupById(id)
      flash(t({ en: 'Backup deleted.', fr: 'Sauvegarde supprimée.' }))
    } catch {
      flash(t({ en: 'Failed to delete backup', fr: 'Échec de la suppression de la sauvegarde' }))
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <h3 className="text-sm font-medium text-text-primary">
          {t({ en: 'Backups & Rollback', fr: 'Sauvegardes et restauration' })}
        </h3>
        <Button variant="secondary" onClick={handleCreateBackup} size="sm" disabled={busy}>
          {busy ? t({ en: 'Creating…', fr: 'Création…' }) : t({ en: 'Create Backup', fr: 'Créer une sauvegarde' })}
        </Button>
      </div>
      <p className="text-sm text-text-muted mb-3">
        {t({
          en: 'Configuration and database backups are created automatically before each update. You can restore a previous backup if you encounter issues.',
          fr: 'Des sauvegardes de la configuration et de la base de données sont créées automatiquement avant chaque mise à jour. Vous pouvez restaurer une sauvegarde précédente en cas de problème.',
        })}
      </p>

      {status && (
        <div className="mb-3 px-3 py-1.5 rounded bg-bg-secondary border border-border text-xs text-accent-primary">
          {status}
        </div>
      )}

      {restartPending && (
        <div className="mb-3 flex items-center gap-2 px-3 py-1.5 rounded bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300">
          <span>
            {t({
              en: 'A restart is needed to apply the restored database.',
              fr: 'Un redémarrage est nécessaire pour appliquer la base de données restaurée.',
            })}
          </span>
          <Button variant="secondary" size="sm" onClick={handleRestart} disabled={restarting}>
            {restarting ? t({ en: 'Restarting…', fr: 'Redémarrage…' }) : t({ en: 'Restart now', fr: 'Redémarrer' })}
          </Button>
        </div>
      )}

      {loading ? (
        <div className="text-xs text-text-muted py-2">
          {t({ en: 'Loading backups…', fr: 'Chargement des sauvegardes…' })}
        </div>
      ) : backups.length === 0 ? (
        <div className="text-xs text-text-muted py-2">
          {t({ en: 'No backups found.', fr: 'Aucune sauvegarde trouvée.' })}
        </div>
      ) : (
        <div className="space-y-2 max-h-48 overflow-y-auto">
          {backups.map((b) => (
            <div
              key={b.id}
              className="flex items-center justify-between p-2 rounded bg-bg-secondary border border-border text-xs"
            >
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-text-primary">{new Date(b.timestamp).toLocaleString()}</span>
                  {b.channel && (
                    <span className="px-1.5 py-0.5 rounded bg-bg-tertiary text-text-muted text-[10px]">
                      {b.channel}
                    </span>
                  )}
                  <span className="text-text-muted">{`v${b.version}`}</span>
                </div>
                <span className="text-text-muted" title={b.id}>
                  {`${b.id} • ${b.reason} • ${formatFileSize(b.totalSize)}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => setRestoreTargetId(b.id)}>
                  {t({ en: 'Restore', fr: 'Restaurer' })}
                </Button>
                <button
                  onClick={() => setDeleteTargetId(b.id)}
                  aria-label={t({ en: 'Delete backup', fr: 'Supprimer la sauvegarde' })}
                  title={t({ en: 'Delete', fr: 'Supprimer' })}
                  className="p-1 text-text-muted hover:text-accent-danger transition-colors"
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal
        isOpen={restoreTargetId !== null}
        onClose={() => setRestoreTargetId(null)}
        onConfirm={handleConfirmRestore}
        title={t({ en: 'Restore Backup', fr: 'Restaurer la sauvegarde' })}
        confirmLabel={t({ en: 'Restore and Overwrite', fr: 'Restaurer et écraser' })}
        confirmVariant="danger"
        message={t({
          en: 'Restore this backup? Your current database and configuration will be overwritten with the saved state.',
          fr: 'Restaurer cette sauvegarde ? Votre base de données et configuration actuelles seront écrasées par l’état sauvegardé.',
        })}
      />

      <ConfirmModal
        isOpen={deleteTargetId !== null}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={handleConfirmDelete}
        title={t({ en: 'Delete Backup', fr: 'Supprimer la sauvegarde' })}
        confirmLabel={t({ en: 'Delete', fr: 'Supprimer' })}
        confirmVariant="danger"
        message={t({
          en: 'Are you sure you want to delete this backup? This action cannot be undone.',
          fr: 'Êtes-vous sûr de vouloir supprimer cette sauvegarde ? Cette action est irréversible.',
        })}
      />
    </div>
  )
}
