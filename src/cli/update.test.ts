import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { spawnSync } from 'node:child_process'

const mockSpawnSync = vi.fn<(...args: Parameters<typeof spawnSync>) => ReturnType<typeof spawnSync>>()

vi.mock('node:child_process', () => ({
  spawnSync: (...args: Parameters<typeof spawnSync>) => mockSpawnSync(...args),
}))

vi.mock('../constants.js', () => ({
  VERSION: '1.0.0',
}))

function spawnResult(status: number, stdout = ''): ReturnType<typeof spawnSync> {
  return { status, stdout, stderr: '', pid: 0, output: [], signal: null } as unknown as ReturnType<typeof spawnSync>
}

const realPlatform = process.platform

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform })
}

describe('runUpdate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    setPlatform(realPlatform)
    vi.restoreAllMocks()
  })

  it('returns 1 when the version check fails, without installing', async () => {
    mockSpawnSync.mockReturnValue(spawnResult(1))
    const { runUpdate } = await import('./update.js')

    expect(await runUpdate()).toBe(1)
    expect(mockSpawnSync).toHaveBeenCalledTimes(1)
  })

  it('does nothing when already at the latest version', async () => {
    mockSpawnSync.mockReturnValue(spawnResult(0, '1.0.0\n'))
    const { runUpdate } = await import('./update.js')

    expect(await runUpdate()).toBe(0)
    expect(mockSpawnSync).toHaveBeenCalledTimes(1)
  })

  it('installs the latest version and reports it', async () => {
    mockSpawnSync.mockReturnValueOnce(spawnResult(0, '2.0.0\n')).mockReturnValueOnce(spawnResult(0))
    const { runUpdate } = await import('./update.js')

    expect(await runUpdate({ refreshLauncher: async () => 0 })).toBe(0)
    expect(mockSpawnSync).toHaveBeenCalledTimes(2)
    // The auto-update route parses this exact line from stdout
    expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain('Updated: 2.0.0')
  })

  it('returns 1 when the persistent launcher refresh fails', async () => {
    mockSpawnSync.mockReturnValueOnce(spawnResult(0, '2.0.0\n')).mockReturnValueOnce(spawnResult(0))
    const { runUpdate } = await import('./update.js')

    expect(await runUpdate({ refreshLauncher: async () => 1 })).toBe(1)
  })

  it('returns 1 when the install fails', async () => {
    mockSpawnSync.mockReturnValueOnce(spawnResult(0, '2.0.0\n')).mockReturnValueOnce(spawnResult(1))
    const { runUpdate } = await import('./update.js')

    expect(await runUpdate()).toBe(1)
  })

  it('spawns npm with an args array and no shell on non-Windows', async () => {
    setPlatform('linux')
    mockSpawnSync.mockReturnValue(spawnResult(0, '1.0.0\n'))
    const { runUpdate } = await import('./update.js')
    await runUpdate()

    const [cmd, args, opts] = mockSpawnSync.mock.calls[0]!
    expect(cmd).toBe('npm')
    expect(args).toEqual(['view', 'openfox', 'version'])
    expect((opts as { shell?: boolean }).shell).toBe(false)
  })

  it('spawns a single command string through the shell on Windows (npm.cmd not directly spawnable)', async () => {
    setPlatform('win32')
    mockSpawnSync.mockReturnValue(spawnResult(0, '1.0.0\n'))
    const { runUpdate } = await import('./update.js')
    await runUpdate()

    const [cmd, args, opts] = mockSpawnSync.mock.calls[0]!
    expect(cmd).toBe('npm view openfox version')
    expect(args).toEqual([])
    expect((opts as { shell?: boolean }).shell).toBe(true)
  })

  it('never runs git checkout/pull in the caller working directory', async () => {
    mockSpawnSync.mockImplementation((...callArgs: Parameters<typeof spawnSync>) => {
      const [cmd, args] = callArgs
      const command = String(cmd)
      const argv = Array.isArray(args) ? args.map(String) : []

      if (command.includes('npm view')) return spawnResult(0, '2.0.0\n')
      if (command === 'git' && argv[0] === 'rev-parse' && argv.includes('--show-toplevel')) {
        // A repository that is not the OpenFox install root must not be touched.
        return spawnResult(0, '/somewhere/else\n')
      }
      return spawnResult(0)
    })

    const { runUpdate } = await import('./update.js')

    expect(await runUpdate({ refreshLauncher: async () => 0 })).toBe(0)

    const gitCalls = mockSpawnSync.mock.calls.filter(([cmd]) => String(cmd) === 'git')
    const mutating = gitCalls.filter(([, args]) => {
      const argv = Array.isArray(args) ? args.map(String) : []
      return argv[0] === 'checkout' || argv[0] === 'pull'
    })
    expect(mutating).toHaveLength(0)
  })

  it('fails when a git step fails instead of reporting success', async () => {
    mockSpawnSync.mockImplementation((...callArgs: Parameters<typeof spawnSync>) => {
      const [cmd, args] = callArgs
      const command = String(cmd)
      const argv = Array.isArray(args) ? args.map(String) : []

      if (command.includes('npm view')) return spawnResult(0, '2.0.0\n')
      if (command === 'git' && argv[0] === 'rev-parse' && argv.includes('--show-toplevel')) {
        // The OpenFox install root (vitest runs from the package root).
        return spawnResult(0, `${process.cwd()}\n`)
      }
      if (command === 'git' && argv[0] === 'describe') return spawnResult(1)
      if (command === 'git' && argv[0] === 'rev-parse' && argv.includes('--short')) return spawnResult(1)
      if (command === 'git' && argv[0] === 'checkout') {
        return { ...spawnResult(1), stderr: 'error: Your local changes would be overwritten' } as ReturnType<
          typeof spawnSync
        >
      }
      return spawnResult(0)
    })

    const { runUpdate } = await import('./update.js')

    expect(await runUpdate({ channel: 'dev', refreshLauncher: async () => 0 })).toBe(1)
    expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain('Your local changes')
  })
})
