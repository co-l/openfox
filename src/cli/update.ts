import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSION } from '../constants.js'
import { cliT } from './i18n.js'
import type { Mode } from './main.js'
import { createBackup } from '../server/backup/index.js'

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

/**
 * Locate the OpenFox source checkout that owns the running CLI. Update must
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
  for (let depth = 0; depth < 6; depth++) {
    const pkgPath = join(dir, 'package.json')
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { name?: string }
        if (pkg.name === 'openfox') return dir
      } catch {
        // keep walking
      }
    }
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
  return undefined
}

/**
 * Verify the candidate directory is a git checkout owned by OpenFox. It must
 * be a repo toplevel itself, never the caller's cwd or a subdirectory of
 * another repository.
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
  const gitBranch = channel === 'pre-release' ? 'pre-release' : channel === 'dev' ? 'develop' : null

  let latest = ''
  let installTarget: string

  if (gitBranch) {
    const tagCheck = git(['describe', '--tags', '--abbrev=0', `origin/${gitBranch}`])
    if (tagCheck.ok && tagCheck.stdout) {
      latest = tagCheck.stdout.replace(/^v/, '')
    } else {
      const commitCheck = git(['rev-parse', '--short', `origin/${gitBranch}`])
      if (commitCheck.ok && commitCheck.stdout) {
        latest = commitCheck.stdout
      }
    }

    if (!latest) {
      const view = npm(['view', `openfox@${channel}`, 'version'])
      if (view.ok && view.stdout) {
        latest = view.stdout
        installTarget = `openfox@${channel}`
      } else {
        const fallbackView = npm(['view', 'openfox', 'version'])
        if (fallbackView.ok && fallbackView.stdout) {
          latest = fallbackView.stdout
        }
        installTarget = `git+https://github.com/co-l/openfox.git#${gitBranch}`
      }
    } else {
      installTarget = `git+https://github.com/co-l/openfox.git#${gitBranch}`
    }

    // A git target only installs when there is a source checkout to pull, or
    // when npm can actually build the git URL. Report the dead end instead of
    // silently "updating" to the same version.
    if (!resolveGitCheckout() && latest === VERSION) {
      console.error(
        cliT({
          en: `Channel "${channel}" is not available from this install: no source checkout to update and no published "${channel}" build. Stay on the stable channel.`,
          fr: `Le canal « ${channel} » n’est pas disponible depuis cette installation : aucun dépôt source à mettre à jour et aucune version « ${channel} » publiée. Restez sur le canal stable.`,
        }),
      )
      return 1
    }
  } else {
    const view = npm(['view', 'openfox', 'version'])
    if (!view.ok) {
      console.error(
        cliT({
          en: 'Failed to check the latest version (npm view openfox version)',
          fr: 'Échec de la vérification de la dernière version (npm view openfox version)',
        }),
      )
      return 1
    }
    latest = view.stdout
    installTarget = 'openfox@latest'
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
      const steps: Array<[string, string[]]> = [
        ['fetch', ['fetch', 'origin', gitBranch]],
        ['checkout', ['checkout', gitBranch]],
        ['pull', ['pull', 'origin', gitBranch]],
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
    if (!npm(['install', '-g', 'openfox@latest'], true).ok) {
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
