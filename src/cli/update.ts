import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSION } from '../constants.js'
import { cliT } from './i18n.js'
import type { Mode } from './main.js'
import { createBackup } from '../server/backup/index.js'
import {
  getBranchForChannel,
  getInstallTarget,
  getNpmVersionTarget,
  getOpenFoxDistribution,
  parseRemoteUrls,
  pickRemoteForRepository,
} from '../server/utils/distribution.js'

function npm(args: string[], inherit = false): { ok: boolean; stdout: string } {
  const win = process.platform === 'win32'
  const result = spawnSync(win ? ['npm', ...args].join(' ') : 'npm', win ? [] : args, {
    encoding: 'utf-8',
    ...(inherit ? { stdio: 'inherit' as const } : {}),
    shell: win,
    windowsHide: true,
  })
  return { ok: result.status === 0, stdout: (result.stdout ?? '').trim() }
}

function git(args: string[], cwd?: string): { ok: boolean; stdout: string; stderr: string } {
  const win = process.platform === 'win32'
  const result = spawnSync(win ? ['git', ...args].join(' ') : 'git', win ? [] : args, {
    encoding: 'utf-8',
    shell: win,
    windowsHide: true,
    ...(cwd ? { cwd } : {}),
  })
  return {
    ok: result.status === 0,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
  }
}

export interface PackageManifestLike {
  name?: unknown
  bin?: unknown
}

/**
 * A package belongs to this install when its name is the configured
 * distribution package, the upstream `openfox`, or when it declares an
 * `openfox` executable. The name alone is not enough: a fork publishes under a
 * scope, and tests/builds read package.json before the distribution config is
 * injected.
 */
export function isOpenFoxPackage(pkg: PackageManifestLike | undefined, expectedName: string): boolean {
  if (!pkg) return false
  if (pkg.name === expectedName || pkg.name === 'openfox') return true
  if (typeof pkg.bin === 'string') return true
  if (pkg.bin && typeof pkg.bin === 'object' && 'openfox' in (pkg.bin as Record<string, unknown>)) return true
  return false
}

function readPackageManifest(dir: string): PackageManifestLike | undefined {
  const pkgPath = join(dir, 'package.json')
  if (!existsSync(pkgPath)) return undefined
  try {
    return JSON.parse(readFileSync(pkgPath, 'utf-8')) as PackageManifestLike
  } catch {
    return undefined
  }
}

/**
 * Walk up from `startDir` and keep the OUTERMOST directory whose package.json
 * belongs to OpenFox. The build copies package.json into dist/, so the first
 * match is the copy inside dist — keeping the outermost one yields the install
 * root, and a source checkout is recognised as such instead of looking like a
 * build-only directory.
 */
export function findPackageRoot(
  startDir: string,
  expectedName: string,
  readManifest: (dir: string) => PackageManifestLike | undefined = readPackageManifest,
  maxDepth = 8,
): string | undefined {
  let dir = startDir
  let found: string | undefined

  for (let depth = 0; depth < maxDepth; depth++) {
    if (isOpenFoxPackage(readManifest(dir), expectedName)) found = dir
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return found
}

/**
 * Locate the OpenFox package directory that owns the running CLI. Update must
 * never touch the cwd: when triggered from the UI the server runs inside the
 * user's project, which is usually a git repo of its own.
 */
function resolveInstallRoot(): string | undefined {
  let dir: string
  try {
    dir = dirname(fileURLToPath(import.meta.url))
  } catch {
    return undefined
  }
  return findPackageRoot(dir, getOpenFoxDistribution().package)
}

/**
 * Verify the candidate directory is a git checkout owned by OpenFox. It must
 * be a repo toplevel itself, never the caller's cwd or a subdirectory of
 * another repository.
 *
 * Only a source checkout passes; an npm install has no `.git` of its own and
 * must update from the registry instead.
 */
function resolveGitCheckout(): string | undefined {
  const installRoot = resolveInstallRoot()
  if (!installRoot) return undefined

  const toplevel = git(['rev-parse', '--show-toplevel'], installRoot)
  if (!toplevel.ok || !toplevel.stdout) return undefined

  const resolvedRoot = resolve(installRoot)
  const resolvedTop = resolve(toplevel.stdout)
  if (resolvedTop !== resolvedRoot) {
    // The package lives inside a larger repo (e.g. a monorepo): updating from
    // there would check out into a source tree this command does not own.
    return undefined
  }
  return resolvedRoot
}

/**
 * Name of the git remote tracking the distribution repository. Read from the
 * install checkout, never from the caller's cwd; defaults to `origin` when the
 * install is not a checkout (npm install) or declares no remote.
 */
function resolveRemote(repository: string): string {
  const installRoot = resolveInstallRoot()
  if (!installRoot) return 'origin'
  const remotes = git(['remote', '-v'], installRoot)
  if (!remotes.ok || !remotes.stdout) return 'origin'
  return pickRemoteForRepository(parseRemoteUrls(remotes.stdout), repository)
}

async function resolveChannel(mode: Mode = 'production'): Promise<string> {
  try {
    const { getDatabasePath } = await import('./paths.js')
    const { default: Database } = await import('better-sqlite3')
    const dbPath = getDatabasePath(mode)
    const db = new Database(dbPath, { readonly: true })
    const row = db.prepare(`SELECT value FROM settings WHERE key = 'update.channel'`).get() as
      { value: string } | undefined
    db.close()
    if (row?.value) return row.value
  } catch (err) {
    void err
  }
  return 'stable'
}

export async function runUpdate(
  options: {
    refreshLauncher?: (() => Promise<number>) | undefined
    channel?: string | undefined
    mode?: Mode | undefined
  } = {},
): Promise<number> {
  const mode = options.mode ?? (process.env['NODE_ENV'] === 'test' ? 'test' : 'production')
  const channel = options.channel ?? (await resolveChannel(mode))
  const distribution = getOpenFoxDistribution()
  const gitBranch = getBranchForChannel(channel, distribution)
  const remote = gitBranch ? resolveRemote(distribution.repository) : null

  let latest = ''
  let installTarget: string

  if (gitBranch) {
    const checkout = resolveGitCheckout()
    const gitRemote = remote ?? 'origin'

    // Refresh the branch so the version reflects the remote, not a stale ref.
    if (checkout) git(['fetch', gitRemote, gitBranch, '--no-tags'], checkout)

    const ref = `${gitRemote}/${gitBranch}`
    const tagCheck = git(['describe', '--tags', '--abbrev=0', ref])
    if (tagCheck.ok && tagCheck.stdout) {
      latest = tagCheck.stdout.replace(/^v/, '')
    } else {
      const commitCheck = git(['rev-parse', '--short', ref])
      if (commitCheck.ok && commitCheck.stdout) {
        latest = commitCheck.stdout
      }
    }

    const npmTarget = getNpmVersionTarget(channel, distribution)
    const published = npm(['view', npmTarget, 'version'])

    if (!latest && published.ok && published.stdout) {
      latest = published.stdout
      installTarget = `${distribution.package}@${channel}`
    } else if (!latest) {
      // Neither the branch nor a published build exists on the distribution:
      // report the dead end instead of installing a channel that is not there.
      console.error(
        cliT({
          en: `Channel "${channel}" is not available: the "${gitBranch}" branch does not exist on ${distribution.repository} and no "${channel}" build is published for ${distribution.package}. Stay on the stable channel.`,
          fr: `Le canal « ${channel} » n’est pas disponible : la branche « ${gitBranch} » n’existe pas sur ${distribution.repository} et aucune version « ${channel} » n’est publiée pour ${distribution.package}. Restez sur le canal stable.`,
        }),
      )
      return 1
    } else {
      installTarget = getInstallTarget(gitBranch, distribution)
    }
  } else {
    const view = npm(['view', distribution.package, 'version'])
    if (!view.ok) {
      console.error(
        cliT({
          en: `Failed to check the latest version (npm view ${distribution.package} version)`,
          fr: `Échec de la vérification de la dernière version (npm view ${distribution.package} version)`,
        }),
      )
      return 1
    }
    latest = view.stdout
    installTarget = getInstallTarget(null, distribution)
  }

  if (VERSION === latest) {
    console.log(
      cliT({
        en: `OpenFox is already at the latest version: ${VERSION}`,
        fr: `OpenFox est déjà à la dernière version : ${VERSION}`,
      }),
    )
    return 0
  }

  try {
    await createBackup({ mode, reason: 'pre-update', channel })
  } catch (err) {
    void err
  }

  console.log(
    cliT({
      en: `Updating OpenFox (${channel}): ${VERSION} -> ${latest}`,
      fr: `Mise à jour d’OpenFox (${channel}) : ${VERSION} -> ${latest}`,
    }),
  )

  if (gitBranch) {
    const checkout = resolveGitCheckout()
    if (checkout) {
      // The branch was fetched while resolving the latest version.
      const steps: Array<[string, string[]]> = [
        ['checkout', ['checkout', gitBranch]],
        ['pull', ['pull', remote ?? 'origin', gitBranch]],
      ]
      for (const [label, args] of steps) {
        const result = git(args, checkout)
        if (!result.ok) {
          // A dirty tree or a missing branch must not report a successful
          // update: surface the git error and stop.
          console.error(
            cliT({
              en: `Update failed during git ${label} in ${checkout}: ${result.stderr || result.stdout || 'unknown error'}`,
              fr: `Échec de la mise à jour pendant git ${label} dans ${checkout} : ${result.stderr || result.stdout || 'erreur inconnue'}`,
            }),
          )
          return 1
        }
      }

      // A source install runs from dist/, so the pull alone changes nothing.
      if (!npm(['run', 'build'], true).ok) {
        console.error(
          cliT({
            en: `Update pulled the new sources, but the build failed in ${checkout}.`,
            fr: `La mise à jour a récupéré les nouvelles sources, mais la compilation a échoué dans ${checkout}.`,
          }),
        )
        return 1
      }
    } else if (!npm(['install', '-g', installTarget], true).ok) {
      return 1
    }
  } else {
    if (!npm(['install', '-g', installTarget], true).ok) {
      return 1
    }
  }

  const refreshLauncher =
    options.refreshLauncher ??
    (async () => {
      const { runInstall } = await import('./install.js')
      return runInstall({ quiet: true })
    })
  const installCode = await refreshLauncher()
  if (installCode !== 0) {
    console.error(
      cliT({
        en: 'OpenFox updated, but the persistent launcher could not be refreshed.',
        fr: 'OpenFox a été mis à jour, mais le lanceur persistant n’a pas pu être actualisé.',
      }),
    )
    return installCode
  }

  console.log(cliT({ en: `Updated: ${latest}`, fr: `Mis à jour : ${latest}` }))
  console.log(
    cliT({
      en: 'Please restart OpenFox to use the new version.',
      fr: 'Veuillez redémarrer OpenFox pour utiliser la nouvelle version.',
    }),
  )
  return 0
}
