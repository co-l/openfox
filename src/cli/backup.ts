import type { Mode } from './main.js'
import { createBackup, listBackups, restoreBackup, deleteBackup } from '../server/backup/index.js'
import { cliT } from './i18n.js'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function printBackupHelp(): void {
  console.log(
    cliT({
      en: `
Usage:
  openfox backup <command> [options]

Commands:
  list              List all backups
  create [reason]   Create a new backup of config and database
  restore <id>      Restore configuration and database from a backup
  delete <id>       Delete a backup
`,
      fr: `
Utilisation :
  openfox backup <commande> [options]

Commandes :
  list              Lister toutes les sauvegardes
  create [raison]   Créer une nouvelle sauvegarde de la config et de la BDD
  restore <id>      Restaurer la configuration et la base de données depuis une sauvegarde
  delete <id>       Supprimer une sauvegarde
`,
    }),
  )
}

export async function runBackupCommand(mode: Mode, subcommand?: string, targetId?: string): Promise<number> {
  switch (subcommand) {
    case 'list': {
      const backups = await listBackups({ mode })
      if (backups.length === 0) {
        console.log(cliT({ en: 'No backups found.', fr: 'Aucune sauvegarde trouvée.' }))
        return 0
      }
      console.log(cliT({ en: 'Available backups:', fr: 'Sauvegardes disponibles :' }))
      for (const b of backups) {
        const date = new Date(b.timestamp).toLocaleString()
        const channelStr = b.channel ? ` [${b.channel}]` : ''
        console.log(`  - ${b.id} (${date}, v${b.version}${channelStr}, ${b.reason}, ${formatBytes(b.totalSize)})`)
      }
      return 0
    }

    case 'create': {
      const reason = targetId || 'manual'
      console.log(cliT({ en: 'Creating backup...', fr: 'Création de la sauvegarde...' }))
      const manifest = await createBackup({ mode, reason })
      console.log(
        cliT({
          en: `Backup created: ${manifest.id} (${formatBytes(manifest.totalSize)})`,
          fr: `Sauvegarde créée : ${manifest.id} (${formatBytes(manifest.totalSize)})`,
        }),
      )
      return 0
    }

    case 'restore': {
      if (!targetId) {
        console.error(
          cliT({
            en: 'Backup ID required. Run "openfox backup list" to see IDs.',
            fr: 'Identifiant requis. Exécutez "openfox backup list" pour voir les identifiants.',
          }),
        )
        return 1
      }
      console.log(cliT({ en: `Restoring backup ${targetId}...`, fr: `Restauration de la sauvegarde ${targetId}...` }))
      try {
        const res = await restoreBackup(targetId, { mode })
        console.log(
          cliT({
            en: `Backup restored successfully (${res.restoredFiles.join(', ')}).`,
            fr: `Sauvegarde restaurée avec succès (${res.restoredFiles.join(', ')}).`,
          }),
        )
        console.log(
          cliT({
            en: 'Please restart OpenFox if it is currently running.',
            fr: 'Veuillez redémarrer OpenFox s’il est actuellement en cours d’exécution.',
          }),
        )
        return 0
      } catch (err) {
        console.error(err instanceof Error ? err.message : String(err))
        return 1
      }
    }

    case 'delete': {
      if (!targetId) {
        console.error(cliT({ en: 'Backup ID required.', fr: 'Identifiant requis.' }))
        return 1
      }
      const success = await deleteBackup(targetId, { mode })
      if (success) {
        console.log(cliT({ en: `Backup ${targetId} deleted.`, fr: `Sauvegarde ${targetId} supprimée.` }))
        return 0
      } else {
        console.error(cliT({ en: 'Backup not found.', fr: 'Sauvegarde introuvable.' }))
        return 1
      }
    }

    case 'help':
    case '--help':
    case '-h':
    default: {
      printBackupHelp()
      return 0
    }
  }
}
