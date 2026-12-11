import { Router } from 'express'
import type { Request, Response } from 'express'
import { createBackup, listBackups, restoreBackup, deleteBackup } from '../backup/index.js'
import { serverT } from '../i18n.js'
import { logger } from '../utils/logger.js'
import type { DatabaseRouteOptions } from '../types/route-options.js'

export type BackupRoutesOptions = DatabaseRouteOptions

async function requireAuth(req: Request, res: Response, opts: BackupRoutesOptions): Promise<boolean> {
  if (opts.requireAuth) {
    const authorized = await opts.requireAuth(req)
    if (!authorized) {
      res.status(401).json({ error: serverT({ en: 'Unauthorized', fr: 'Non autorisé' }) })
      return false
    }
  }
  return true
}

const INVALID_ID_PREFIX = 'Invalid backup id'

/** Map a backup-id rejection to 400 and anything else to a logged 500. */
function failBackupRequest(res: Response, err: unknown, action: string, fallback: string): void {
  const message = err instanceof Error ? err.message : String(err)
  if (message.startsWith(INVALID_ID_PREFIX)) {
    res.status(400).json({ error: message })
    return
  }
  logger.error(`Failed to ${action} backup`, { error: message })
  res.status(500).json({ error: err instanceof Error ? err.message : fallback })
}

function readBackupId(req: Request, res: Response): string | undefined {
  const raw = req.params['id']
  const id = typeof raw === 'string' && raw.length > 0 ? raw : undefined
  if (!id) {
    res.status(400).json({ error: serverT({ en: 'Backup ID required', fr: 'Identifiant de sauvegarde requis' }) })
    return undefined
  }
  return id
}

export function createBackupRoutes(options: BackupRoutesOptions = {}): Router {
  const router = Router()

  router.get('/', async (req, res) => {
    if (!(await requireAuth(req, res, options))) return
    try {
      const backups = await listBackups({ mode: options.mode })
      res.json({ backups })
    } catch (err) {
      logger.error('Failed to list backups', { error: err instanceof Error ? err.message : String(err) })
      res
        .status(500)
        .json({ error: serverT({ en: 'Failed to list backups', fr: 'Échec de la récupération des sauvegardes' }) })
    }
  })

  router.post('/', async (req, res) => {
    if (!(await requireAuth(req, res, options))) return
    try {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'manual'
      const channel = typeof req.body?.channel === 'string' ? req.body.channel : undefined
      const db = options.getDb ? (options.getDb() ?? undefined) : undefined

      const backup = await createBackup({
        mode: options.mode,
        databasePath: options.databasePath,
        configPath: options.configPath,
        db,
        reason,
        channel,
      })

      res.status(201).json({ success: true, backup })
    } catch (err) {
      logger.error('Failed to create backup', { error: err instanceof Error ? err.message : String(err) })
      res
        .status(500)
        .json({ error: serverT({ en: 'Failed to create backup', fr: 'Échec de la création de la sauvegarde' }) })
    }
  })

  router.post('/:id/restore', async (req, res) => {
    if (!(await requireAuth(req, res, options))) return
    const id = readBackupId(req, res)
    if (!id) return

    try {
      const result = await restoreBackup(id, {
        mode: options.mode,
        databasePath: options.databasePath,
        configPath: options.configPath,
        deferDatabase: true,
      })
      res.json(result)
    } catch (err) {
      failBackupRequest(
        res,
        err,
        'restore',
        serverT({ en: 'Failed to restore backup', fr: 'Échec de la restauration de la sauvegarde' }),
      )
    }
  })

  router.delete('/:id', async (req, res) => {
    if (!(await requireAuth(req, res, options))) return
    const id = readBackupId(req, res)
    if (!id) return

    try {
      const success = await deleteBackup(id, { mode: options.mode })
      if (!success) {
        res.status(404).json({ error: serverT({ en: 'Backup not found', fr: 'Sauvegarde non trouvée' }) })
        return
      }
      res.json({ success: true })
    } catch (err) {
      failBackupRequest(
        res,
        err,
        'delete',
        serverT({ en: 'Failed to delete backup', fr: 'Échec de la suppression de la sauvegarde' }),
      )
    }
  })

  return router
}
