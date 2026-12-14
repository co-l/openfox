import { describe, it, expect, afterEach } from 'vitest'
import {
  getBranchForChannel,
  getInstallTarget,
  getNpmVersionTarget,
  getOpenFoxDistribution,
  getRepositoryUrl,
  parseRemoteUrls,
  pickRemoteForRepository,
} from './distribution.js'

const ENV_KEY = 'OPENFOX_DISTRIBUTION'

describe('openfox distribution', () => {
  afterEach(() => {
    delete process.env[ENV_KEY]
  })

  it('falls back to the upstream identity when the override is unparseable', () => {
    process.env[ENV_KEY] = 'null'
    expect(getOpenFoxDistribution()).toEqual({
      package: 'openfox',
      repository: 'co-l/openfox',
      branches: { stable: 'main', preRelease: 'pre-release', dev: 'develop' },
    })
  })

  it('reads the distribution from this package.json when nothing is injected', () => {
    // Source runs (tsx, vitest) never got the build-time inline, so the block
    // must be read from disk — otherwise a fork running from source would
    // update itself into the official package.
    delete process.env[ENV_KEY]
    const distribution = getOpenFoxDistribution()
    expect(distribution.package).not.toBe('')
    expect(distribution.repository).toMatch(/\//)
    expect(distribution.branches.stable).not.toBe('')
    expect(distribution.branches.dev).not.toBe('')
  })

  it('serves the upstream identity through the override, so an official install is unchanged', () => {
    process.env[ENV_KEY] = JSON.stringify({
      package: 'openfox',
      repository: 'co-l/openfox',
      branches: { stable: 'main', preRelease: 'pre-release', dev: 'develop' },
    })

    expect(getNpmVersionTarget('dev')).toBe('openfox@dev')
    expect(getInstallTarget(null)).toBe('openfox@latest')
    expect(getRepositoryUrl()).toBe('https://github.com/co-l/openfox')
  })

  it('falls back to the upstream identity on invalid JSON', () => {
    process.env[ENV_KEY] = '{not json'
    expect(getOpenFoxDistribution().package).toBe('openfox')
  })

  it('reads a fork distribution from the injected configuration', () => {
    process.env[ENV_KEY] = JSON.stringify({
      package: '@james_d_adams/openfox',
      repository: 'JamesDAdams/openfox',
      branches: { stable: 'main', preRelease: 'pre-release', dev: 'develop' },
    })

    expect(getOpenFoxDistribution().package).toBe('@james_d_adams/openfox')
    expect(getRepositoryUrl()).toBe('https://github.com/JamesDAdams/openfox')
    expect(getNpmVersionTarget('stable')).toBe('@james_d_adams/openfox')
    expect(getNpmVersionTarget('dev')).toBe('@james_d_adams/openfox@dev')
    expect(getInstallTarget(null)).toBe('@james_d_adams/openfox@latest')
    expect(getInstallTarget('develop')).toBe('git+https://github.com/JamesDAdams/openfox.git#develop')
  })

  it('fills missing branch entries with upstream defaults', () => {
    process.env[ENV_KEY] = JSON.stringify({ package: '@james_d_adams/openfox', repository: 'JamesDAdams/openfox' })

    const distribution = getOpenFoxDistribution()
    expect(distribution.branches).toEqual({ stable: 'main', preRelease: 'pre-release', dev: 'develop' })
  })

  it('maps channels to the configured branches', () => {
    process.env[ENV_KEY] = JSON.stringify({
      package: '@james_d_adams/openfox',
      repository: 'JamesDAdams/openfox',
      branches: { stable: 'main', preRelease: 'fork-preview', dev: 'fork-dev' },
    })

    expect(getBranchForChannel('dev')).toBe('fork-dev')
    expect(getBranchForChannel('pre-release')).toBe('fork-preview')
    expect(getBranchForChannel('stable')).toBeNull()
    expect(getBranchForChannel('unknown')).toBeNull()
  })
})

describe('git remotes', () => {
  const remotes = parseRemoteUrls(
    [
      'co-l\tgit@github.com:co-l/openfox.git (fetch)',
      'co-l\tgit@github.com:co-l/openfox.git (push)',
      'origin\thttps://github.com/JamesDAdams/openfox.git (fetch)',
      'origin\thttps://github.com/JamesDAdams/openfox.git (push)',
    ].join('\n'),
  )

  it('parses `git remote -v`, keeping one entry per remote', () => {
    expect(remotes).toEqual([
      { name: 'co-l', url: 'git@github.com:co-l/openfox.git' },
      { name: 'origin', url: 'https://github.com/JamesDAdams/openfox.git' },
    ])
  })

  it('picks the remote pointing at the distribution repository regardless of url form', () => {
    expect(pickRemoteForRepository(remotes, 'JamesDAdams/openfox')).toBe('origin')
    expect(pickRemoteForRepository(remotes, 'co-l/openfox')).toBe('co-l')
  })

  it('falls back to origin, then upstream, then the first remote when nothing matches', () => {
    const others = parseRemoteUrls(
      ['a\tgit@github.com:someone/a.git (fetch)', 'b\tgit@github.com:someone/b.git (fetch)'].join('\n'),
    )
    expect(pickRemoteForRepository(others, 'JamesDAdams/openfox')).toBe('a')
    expect(pickRemoteForRepository(parseRemoteUrls('upstream\tgit@github.com:x/y.git (fetch)'), 'nope/nope')).toBe(
      'upstream',
    )
    expect(pickRemoteForRepository([], 'JamesDAdams/openfox')).toBe('origin')
  })
})
