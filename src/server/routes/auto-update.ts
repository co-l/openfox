import { Router } from 'express'
import type { Request, Response } from 'express'
import { spawn } from 'node:child_process'
import { VERSION } from '../../constants.js'
import { logger } from '../utils/logger.js'
import { serverT } from '../i18n.js'
import { getSetting, SETTINGS_KEYS } from '../db/settings.js'
import type { DatabaseRouteOptions } from '../types/route-options.js'
import {
  getBranchForChannel,
  getNpmVersionTarget,
  getOpenFoxDistribution,
  parseRemoteUrls,
  pickRemoteForRepository,
} from '../utils/distribution.js'

export type UpdateChannel = 'stable' | 'pre-release' | 'dev'

export type AutoUpdateRoutesOptions = DatabaseRouteOptions

let updateInProgress = false

const CACHE_TTL_MS = 60 * 60 * 1000

interface VersionCache {
  data: { current: string; latest: string; isUpdateAvailable: boolean; isService: boolean; channel: string } | null
  timestamp: number
}

const versionCache: VersionCache = {
  data: null,
  timestamp: 0,
}

export function resetUpdateInProgress(): void {
  updateInProgress = false
}

export function resetVersionCache(): void {
  versionCache.data = null
  versionCache.timestamp = 0
}

function isRunningAsService(): boolean {
  return process.env['OPENFOX_SERVICE'] === 'true'
}

const UPDATE_TIMEOUT = 120_000

async function checkAuth(req: Request, opts: AutoUpdateRoutesOptions): Promise<boolean> {
  if (opts.requireAuth) {
    const authorized = await opts.requireAuth(req)
    if (!authorized) {
      return false
    }
  }
  return true
}

async function requireAuth(req: Request, res: Response, opts: AutoUpdateRoutesOptions): Promise<boolean> {
  if (await checkAuth(req, opts)) return true
  res.status(401).json({ error: serverT({ en: 'Unauthorized', fr: 'Non autorisé' }) })
  return false
}

function isDevMode(): boolean {
  return process.env['NODE_ENV'] === 'development'
}

export function getEffectiveChannel(requestedChannel?: string): UpdateChannel {
  if (requestedChannel === 'pre-release' || requestedChannel === 'dev' || requestedChannel === 'stable') {
    return requestedChannel
  }
  try {
    const saved = getSetting(SETTINGS_KEYS.UPDATE_CHANNEL)
    if (saved === 'pre-release' || saved === 'dev') return saved
  } catch (err) {
    void err
  }
  return 'stable'
}

/** Name of the remote tracking the distribution repository, per `git remote -v`. */
async function getRemote(): Promise<string> {
  const repository = getOpenFoxDistribution().repository
  return new Promise<string>((resolve) => {
    const child = spawn('git', ['remote', '-v'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let output = ''
    child.stdout?.on('data', (data) => {
      output += data.toString()
    })
    child.on('close', () => resolve(pickRemoteForRepository(parseRemoteUrls(output), repository)))
    child.on('error', () => resolve('origin'))
  })
}

/** `npm view <target> version`, or null when npm cannot answer. */
function viewNpmVersion(target: string): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const win = process.platform === 'win32'
    const child = spawn(win ? `npm view ${target} version` : 'npm', win ? [] : ['view', target, 'version'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: win,
      windowsHide: true,
    })
    let stdout = ''
    child.stdout?.on('data', (d) => {
      stdout += d.toString()
    })
    child.on('close', (code) => resolve(code === 0 && stdout.trim() ? stdout.trim() : null))
    child.on('error', () => resolve(null))
  })
}

async function getLatestBranchVersion(branch: string): Promise<string> {
  const remote = await getRemote()

  return new Promise<string>((resolve) => {
    const fetchChild = spawn('git', ['fetch', remote, branch, '--no-tags'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    fetchChild.on('error', (err) => {
      logger.error('[auto-update] Git fetch error', { error: err.message, branch })
      resolve('unknown')
    })

    fetchChild.on('close', (code) => {
      if (code !== 0) {
        logger.warn(`[auto-update] Git fetch failed for ${branch}, trying local tags...`)
      }

      const tagChild = spawn('git', ['describe', '--tags', '--abbrev=0', `${remote}/${branch}`], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })

      let tagOutput = ''
      tagChild.stdout?.on('data', (data) => {
        tagOutput += data.toString()
      })

      tagChild.on('close', (tagCode) => {
        if (tagCode === 0 && tagOutput.trim()) {
          resolve(tagOutput.trim())
        } else {
          const revChild = spawn('git', ['rev-parse', '--short', `${remote}/${branch}`], {
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          })
          let revOutput = ''
          revChild.stdout?.on('data', (data) => {
            revOutput += data.toString()
          })
          revChild.on('close', (revCode) => {
            if (revCode === 0 && revOutput.trim()) {
              resolve(revOutput.trim())
            } else {
              const fallbackChild = spawn('git', ['describe', '--tags', '--abbrev=0', branch], {
                stdio: ['ignore', 'pipe', 'pipe'],
                windowsHide: true,
              })
              let fallbackOutput = ''
              fallbackChild.stdout?.on('data', (data) => {
                fallbackOutput += data.toString()
              })
              fallbackChild.on('close', (fallbackCode) => {
                if (fallbackCode === 0 && fallbackOutput.trim()) {
                  resolve(fallbackOutput.trim())
                } else {
                  logger.warn(`[auto-update] No tags found on ${branch} branch`)
                  resolve('unknown')
                }
              })
              fallbackChild.on('error', () => resolve('unknown'))
            }
          })
          revChild.on('error', () => resolve('unknown'))
        }
      })

      tagChild.on('error', (err) => {
        logger.error('[auto-update] Git tag error', { error: err.message, branch })
        resolve('unknown')
      })
    })
  })
}

export function createAutoUpdateRoutes(options: AutoUpdateRoutesOptions = {}): Router {
  const router = Router()

  router.get('/check', async (req, res) => {
    const isService = isRunningAsService()
    const isDev = isDevMode()
    const current = VERSION
    const forceRefresh = req.query['force'] === 'true'
    const channel = getEffectiveChannel(typeof req.query['channel'] === 'string' ? req.query['channel'] : undefined)

    if (
      !forceRefresh &&
      versionCache.data &&
      versionCache.data.channel === channel &&
      Date.now() - versionCache.timestamp < CACHE_TTL_MS
    ) {
      res.json({ ...versionCache.data, isService })
      return
    }

    try {
      let latest = 'unknown'

      const distribution = getOpenFoxDistribution()
      const branchForChannel = getBranchForChannel(channel, distribution)
      const npmTarget = getNpmVersionTarget(channel, distribution)

      if (branchForChannel) {
        let fromBranch = await getLatestBranchVersion(branchForChannel)
        if (fromBranch === 'unknown' && npmTarget !== distribution.package) {
          const fromNpm = await viewNpmVersion(npmTarget)
          if (fromNpm) fromBranch = fromNpm
        }
        latest = fromBranch
      } else {
        latest = isDev
          ? await getLatestBranchVersion(distribution.branches.dev)
          : (await viewNpmVersion(distribution.package)) || 'unknown'
      }

      const currentVersion = isDev ? current.replace(/-dev$/, '') : current
      const latestVersion = latest.replace(/^v/, '')
      const isUpdateAvailable = latestVersion !== 'unknown' && currentVersion !== latestVersion

      const now = Date.now()
      versionCache.data = { current, latest: latestVersion, isUpdateAvailable, isService, channel }
      versionCache.timestamp = now

      res.json({ current, latest: latestVersion, isUpdateAvailable, isService, channel })
    } catch (err) {
      logger.error('[auto-update] Error in version check', { error: err instanceof Error ? err.message : String(err) })
      const currentVersion = isDev ? current.replace(/-dev$/, '') : current
      res.json({ current, latest: currentVersion, isUpdateAvailable: false, isService, channel })
    }
  })

  router.post('/', async (req, res) => {
    if (!(await requireAuth(req, res, options))) return

    if (updateInProgress) {
      res
        .status(409)
        .json({ error: serverT({ en: 'Update already in progress', fr: 'Une mise à jour est déjà en cours' }) })
      return
    }

    updateInProgress = true

    try {
      const channel = getEffectiveChannel(typeof req.body?.channel === 'string' ? req.body.channel : undefined)

      const isService = isRunningAsService()
      // The CLI creates the pre-update backup itself; creating one here too
      // would double the backup history for every UI update.
      const updateCommand = channel && channel !== 'stable' ? `openfox update --channel ${channel}` : 'openfox update'
      const child = spawn(updateCommand, {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: true,
        windowsHide: true,
      })

      let stdout = ''
      let stderr = ''
      child.stdout?.on('data', (data) => {
        stdout += data.toString()
      })
      child.stderr?.on('data', (data) => {
        stderr += data.toString()
      })

      const timeout = setTimeout(() => {
        child.kill()
      }, UPDATE_TIMEOUT)

      const exitCode = await new Promise<number>((resolve) => {
        child.on('close', resolve)
        child.on('error', () => resolve(1))
      })

      clearTimeout(timeout)

      if (exitCode === 0) {
        const versionMatch = stdout.match(/(?:Updated|Mis à jour) ?: ([\d.]+)/)
        const version = versionMatch?.[1] ?? VERSION
        res.json({ success: true, version, isService, channel })
      } else {
        const error =
          exitCode === null
            ? serverT({ en: 'Update timed out', fr: 'Mise à jour expirée' })
            : stderr || stdout || serverT({ en: 'Update failed', fr: 'Échec de la mise à jour' })
        res.json({ success: false, error, isService, channel })
      }
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : serverT({ en: 'Update failed to start', fr: 'Échec du démarrage de la mise à jour' }),
      })
    } finally {
      updateInProgress = false
    }
  })

  router.post('/restart', async (req, res) => {
    if (!(await requireAuth(req, res, options))) return

    try {
      const child = spawn('openfox service restart', {
        detached: true,
        stdio: 'ignore',
        shell: true,
        windowsHide: true,
      })
      child.unref()
      res.json({ success: true })
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : serverT({ en: 'Failed to trigger restart', fr: 'Échec du déclenchement du redémarrage' }),
      })
    }
  })

  return router
}
