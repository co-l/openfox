/**
 * Distribution identity of the running OpenFox build: which npm package to
 * pull updates from, which GitHub repository the source lives in, and which
 * git branch backs each update channel.
 *
 * The values come from `package.json` → `openfoxDistribution` and are injected
 * at build time by tsup (`process.env.OPENFOX_DISTRIBUTION`). A fork only has
 * to edit its own package.json: no fork-specific value belongs in the sources.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type UpdateChannelName = 'stable' | 'pre-release' | 'dev'

export interface OpenFoxDistribution {
  package: string
  repository: string
  branches: {
    stable: string
    preRelease: string
    dev: string
  }
}

const DEFAULT_DISTRIBUTION: OpenFoxDistribution = {
  package: 'openfox',
  repository: 'co-l/openfox',
  branches: {
    stable: 'main',
    preRelease: 'pre-release',
    dev: 'develop',
  },
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function normalizeDistribution(raw: unknown): OpenFoxDistribution {
  if (!raw || typeof raw !== 'object') return DEFAULT_DISTRIBUTION
  const record = raw as Record<string, unknown>
  const branches = (record['branches'] ?? {}) as Record<string, unknown>

  return {
    package: asString(record['package']) ?? DEFAULT_DISTRIBUTION.package,
    repository: asString(record['repository']) ?? DEFAULT_DISTRIBUTION.repository,
    branches: {
      stable: asString(branches['stable']) ?? DEFAULT_DISTRIBUTION.branches.stable,
      preRelease: asString(branches['preRelease']) ?? DEFAULT_DISTRIBUTION.branches.preRelease,
      dev: asString(branches['dev']) ?? DEFAULT_DISTRIBUTION.branches.dev,
    },
  }
}

let cachedFromPackageJson: OpenFoxDistribution | undefined

/**
 * Read the block straight from the nearest package.json. The build inlines it,
 * but `tsx`/vitest run the sources directly — without this, a fork running
 * from source would fall back to the upstream identity and update itself into
 * the official package.
 */
function readDistributionFromPackageJson(): OpenFoxDistribution | undefined {
  if (cachedFromPackageJson) return cachedFromPackageJson
  try {
    const pkgPath = join(dirname(fileURLToPath(import.meta.url)), '../../../package.json')
    const raw = JSON.parse(readFileSync(pkgPath, 'utf-8')) as Record<string, unknown>
    if (!raw['openfoxDistribution']) return undefined
    cachedFromPackageJson = normalizeDistribution(raw['openfoxDistribution'])
    return cachedFromPackageJson
  } catch {
    return undefined
  }
}

/**
 * Distribution of the running build. The order is: explicit override, the
 * block baked in at build time, the block read from package.json (source
 * runs), then the upstream identity — so an install that configures nothing
 * keeps updating from `openfox` exactly as before.
 */
export function getOpenFoxDistribution(): OpenFoxDistribution {
  // The override exists for tests and for pointing a dist/ build elsewhere.
  const injected = process.env['OPENFOX_DISTRIBUTION_OVERRIDE'] ?? process.env['OPENFOX_DISTRIBUTION']
  if (injected) {
    try {
      return normalizeDistribution(JSON.parse(injected))
    } catch {
      return DEFAULT_DISTRIBUTION
    }
  }
  return readDistributionFromPackageJson() ?? DEFAULT_DISTRIBUTION
}

export function getRepositoryUrl(distribution: OpenFoxDistribution = getOpenFoxDistribution()): string {
  return `https://github.com/${distribution.repository}`
}

export function getBranchForChannel(
  channel: string,
  distribution: OpenFoxDistribution = getOpenFoxDistribution(),
): string | null {
  if (channel === 'pre-release') return distribution.branches.preRelease
  if (channel === 'dev') return distribution.branches.dev
  return null
}

/** `npm view` target for the published version of a channel. */
export function getNpmVersionTarget(
  channel: string,
  distribution: OpenFoxDistribution = getOpenFoxDistribution(),
): string {
  if (channel === 'pre-release') return `${distribution.package}@pre-release`
  if (channel === 'dev') return `${distribution.package}@dev`
  return distribution.package
}

/** Install target used when no source checkout can be pulled. */
export function getInstallTarget(
  branch: string | null,
  distribution: OpenFoxDistribution = getOpenFoxDistribution(),
): string {
  if (branch) return `git+https://github.com/${distribution.repository}.git#${branch}`
  return `${distribution.package}@latest`
}

export interface RemoteUrl {
  name: string
  url: string
}

function normalizeRepoSlug(url: string): string {
  const withoutPrefix = url
    .trim()
    .replace(/^git\+/, '')
    .replace(/^ssh:\/\/git@/, '')
    .replace(/^git@[^:]+:/, '')
    .replace(/^https?:\/\/(?:[^@/]+@)?[^/]+\//, '')
  return withoutPrefix
    .replace(/\.git$/, '')
    .replace(/^\/+/, '')
    .toLowerCase()
}

/**
 * Pick the git remote that tracks the distribution repository (case-insensitive,
 * ssh/https agnostic), falling back to `origin`/`upstream` then the first
 * declared remote. Returns `origin` when nothing is declared.
 */
export function pickRemoteForRepository(
  remotes: RemoteUrl[],
  repository: string = getOpenFoxDistribution().repository,
): string {
  if (remotes.length === 0) return 'origin'
  const target = repository.toLowerCase()
  const matching = remotes.find((remote) => normalizeRepoSlug(remote.url) === target)
  if (matching) return matching.name
  const conventional = remotes.find((remote) => remote.name === 'origin' || remote.name === 'upstream')
  return conventional?.name ?? remotes[0]!.name
}

/** Parse the output of `git remote -v`. */
export function parseRemoteUrls(output: string): RemoteUrl[] {
  const remotes: RemoteUrl[] = []
  const seen = new Set<string>()
  for (const line of output.split('\n')) {
    const match = /^(\S+)\s+(\S+)\s+\((?:fetch|push)\)$/.exec(line.trim())
    if (!match) continue
    const name = match[1]!
    if (seen.has(name)) continue
    seen.add(name)
    remotes.push({ name, url: match[2]! })
  }
  return remotes
}
