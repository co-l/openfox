import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import express from 'express'
import { createAutoUpdateRoutes, resetUpdateInProgress, resetVersionCache } from './auto-update.js'

function makeMockChild(opts: { stdout?: string; stderr?: string; exitCode?: number }) {
  const child = new EventEmitter() as any
  child.stdout = new EventEmitter() as any
  child.stderr = new EventEmitter() as any
  child.kill = vi.fn()
  child.unref = vi.fn()
  // Defer emissions so the handler can attach listeners
  process.nextTick(() => {
    if (opts.stdout) child.stdout.emit('data', Buffer.from(opts.stdout))
    if (opts.stderr) child.stderr.emit('data', Buffer.from(opts.stderr))
    child.emit('close', opts.exitCode ?? 0)
  })
  return child
}

const mockSpawn = vi.fn()

vi.mock('node:child_process', () => ({
  spawn: (...args: any[]) => mockSpawn(...args),
}))

describe('Auto Update Routes', () => {
  let app: express.Express
  let server: ReturnType<typeof app.listen>
  let baseUrl: string

  beforeEach(async () => {
    mockSpawn.mockReset()
    // Default: npm view returns a version, openfox update succeeds
    mockSpawn.mockImplementation((cmd: unknown, args: unknown) => {
      // auto-update.ts spawns npm as a shell string on win32 (npm.cmd there,
      // CVE-2024-27980) and as argv elsewhere — match both.
      if (cmd === 'npm view openfox version' || (cmd === 'npm' && Array.isArray(args) && args[0] === 'view')) {
        return makeMockChild({ stdout: '1.2.3\n' })
      }
      // git fetch returns nothing
      if (cmd === 'git' && Array.isArray(args) && args[0] === 'fetch') {
        return makeMockChild({ stdout: '' })
      }
      // git describe returns just the tag name
      if (cmd === 'git' && Array.isArray(args) && args[0] === 'describe') {
        return makeMockChild({ stdout: '1.2.3\n' })
      }
      return makeMockChild({ stdout: 'Updated: 1.2.3\n' })
    })

    app = express()
    app.use(express.json())
    app.use('/api/auto-update', createAutoUpdateRoutes())

    return new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://localhost:${(server.address() as any).port}`
        resolve()
      })
    })
  })

  afterEach(() => {
    server?.close()
    resetUpdateInProgress()
    resetVersionCache()
  })

  describe('GET /api/auto-update/check', () => {
    it('returns current version and latest', async () => {
      const res = await fetch(`${baseUrl}/api/auto-update/check`)
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        current: string
        latest: string
        isUpdateAvailable: boolean
        isService: boolean
      }
      expect(typeof body.current).toBe('string')
      expect(typeof body.latest).toBe('string')
      expect(typeof body.isUpdateAvailable).toBe('boolean')
      expect(typeof body.isService).toBe('boolean')
    })

    it('returns isUpdateAvailable false when current matches latest', async () => {
      const res = await fetch(`${baseUrl}/api/auto-update/check`)
      expect(res.status).toBe(200)
      const body = (await res.json()) as { current: string; latest: string; isUpdateAvailable: boolean }
      expect(body.isUpdateAvailable).toBe(body.current !== body.latest)
    })

    it('returns cached result on subsequent requests', async () => {
      // First request
      const res1 = await fetch(`${baseUrl}/api/auto-update/check`)
      expect(res1.status).toBe(200)
      const body1 = (await res1.json()) as { latest: string }
      const latestVersion = body1.latest

      // Reset mock to ensure second call uses cache (doesn't call spawn again)
      mockSpawn.mockClear()

      // Second request should use cache
      const res2 = await fetch(`${baseUrl}/api/auto-update/check`)
      expect(res2.status).toBe(200)
      const body2 = (await res2.json()) as { latest: string }
      expect(body2.latest).toBe(latestVersion)
      // Should not have called spawn again (cache hit)
      expect(mockSpawn).not.toHaveBeenCalled()
    })

    it('bypasses cache with force=true parameter', async () => {
      // First request to populate cache
      await fetch(`${baseUrl}/api/auto-update/check`)
      mockSpawn.mockClear()

      // Force refresh should call git fetch again
      const res = await fetch(`${baseUrl}/api/auto-update/check?force=true`)
      expect(res.status).toBe(200)
      const body = (await res.json()) as { latest: string }
      expect(body.latest).toBe('1.2.3')
      // Should have called spawn for git fetch
      expect(mockSpawn).toHaveBeenCalled()
    })
    it('checks the pre-release branch when channel is pre-release', async () => {
      const res = await fetch(`${baseUrl}/api/auto-update/check?channel=pre-release&force=true`)
      expect(res.status).toBe(200)
      const body = (await res.json()) as { channel: string; latest: string }
      expect(body.channel).toBe('pre-release')

      // The channel must actually route to its branch, not just echo back.
      const fetchCalls = mockSpawn.mock.calls.filter(
        ([cmd, args]) => cmd === 'git' && Array.isArray(args) && args[0] === 'fetch',
      )
      expect(fetchCalls.length).toBeGreaterThan(0)
      const branches = fetchCalls.map(([, args]) => (args as string[]).join(' '))
      expect(branches.some((b) => b.includes('pre-release'))).toBe(true)
    })

    it('checks the develop branch when channel is dev', async () => {
      const res = await fetch(`${baseUrl}/api/auto-update/check?channel=dev&force=true`)
      expect(res.status).toBe(200)
      const body = (await res.json()) as { channel: string; latest: string }
      expect(body.channel).toBe('dev')

      const fetchCalls = mockSpawn.mock.calls.filter(
        ([cmd, args]) => cmd === 'git' && Array.isArray(args) && args[0] === 'fetch',
      )
      expect(fetchCalls.length).toBeGreaterThan(0)
      const branches = fetchCalls.map(([, args]) => (args as string[]).join(' '))
      expect(branches.some((b) => b.includes('develop'))).toBe(true)
    })
  })

  describe('fork distribution', () => {
    afterEach(() => {
      delete process.env['OPENFOX_DISTRIBUTION']
    })

    it('checks the fork npm package for the stable channel', async () => {
      process.env['OPENFOX_DISTRIBUTION'] = JSON.stringify({
        package: '@james_d_adams/openfox',
        repository: 'JamesDAdams/openfox',
      })

      const res = await fetch(`${baseUrl}/api/auto-update/check?force=true`)
      expect(res.status).toBe(200)

      const viewCalls = mockSpawn.mock.calls.filter(
        ([cmd, args]) => cmd === 'npm' && Array.isArray(args) && args[0] === 'view',
      )
      expect(viewCalls.map(([, args]) => (args as string[]).join(' '))).toContain('view @james_d_adams/openfox version')
    })

    it('picks the remote tracking the fork repository, not the upstream one', async () => {
      process.env['OPENFOX_DISTRIBUTION'] = JSON.stringify({
        package: '@james_d_adams/openfox',
        repository: 'JamesDAdams/openfox',
      })

      mockSpawn.mockImplementation((cmd: unknown, args: unknown) => {
        if (cmd === 'git' && Array.isArray(args) && args[0] === 'remote') {
          return makeMockChild({
            stdout: [
              'upstream\tgit@github.com:co-l/openfox.git (fetch)',
              'upstream\tgit@github.com:co-l/openfox.git (push)',
              'fork\tgit@github.com:JamesDAdams/openfox.git (fetch)',
              'fork\tgit@github.com:JamesDAdams/openfox.git (push)',
            ].join('\n'),
          })
        }
        if (cmd === 'git' && Array.isArray(args) && args[0] === 'fetch') return makeMockChild({ stdout: '' })
        if (cmd === 'git' && Array.isArray(args) && args[0] === 'describe') return makeMockChild({ stdout: 'v3.0.0\n' })
        return makeMockChild({ stdout: '' })
      })

      await fetch(`${baseUrl}/api/auto-update/check?channel=dev&force=true`)

      const fetchCalls = mockSpawn.mock.calls.filter(
        ([cmd, args]) => cmd === 'git' && Array.isArray(args) && args[0] === 'fetch',
      )
      expect(fetchCalls.map(([, args]) => (args as string[]).join(' '))).toContain('fetch fork develop --no-tags')
    })

    it('routes the dev channel to the configured fork branch', async () => {
      process.env['OPENFOX_DISTRIBUTION'] = JSON.stringify({
        package: '@james_d_adams/openfox',
        repository: 'JamesDAdams/openfox',
        branches: { stable: 'main', preRelease: 'pre-release', dev: 'fork-dev' },
      })

      await fetch(`${baseUrl}/api/auto-update/check?channel=dev&force=true`)

      const fetchCalls = mockSpawn.mock.calls.filter(
        ([cmd, args]) => cmd === 'git' && Array.isArray(args) && args[0] === 'fetch',
      )
      expect(fetchCalls.map(([, args]) => (args as string[]).join(' ')).some((c) => c.includes('fork-dev'))).toBe(true)
    })
  })

  describe('POST /api/auto-update (no auth required)', () => {
    it('returns a response with success or error and isService', async () => {
      const res = await fetch(`${baseUrl}/api/auto-update`, { method: 'POST' })
      expect(res.status).toBe(200)
      const body = (await res.json()) as { success: boolean; isService: boolean; version?: string; error?: string }
      expect(typeof body.success).toBe('boolean')
      expect(typeof body.isService).toBe('boolean')
      if (body.success) {
        expect(typeof body.version).toBe('string')
      } else {
        expect(typeof body.error).toBe('string')
      }
    })

    it('parses the version from English CLI output', async () => {
      mockSpawn.mockImplementation((cmd: unknown, args: unknown) => {
        if (cmd === 'npm view openfox version' || (cmd === 'npm' && Array.isArray(args) && args[0] === 'view')) {
          return makeMockChild({ stdout: '1.2.3\n' })
        }
        return makeMockChild({ stdout: 'Updated: 1.2.3\n' })
      })
      const res = await fetch(`${baseUrl}/api/auto-update`, { method: 'POST' })
      expect(res.status).toBe(200)
      const body = (await res.json()) as { success: boolean; version?: string }
      expect(body.success).toBe(true)
      expect(body.version).toBe('1.2.3')
    })

    it('parses the version from French CLI output', async () => {
      mockSpawn.mockImplementation((cmd: unknown, args: unknown) => {
        if (cmd === 'npm view openfox version' || (cmd === 'npm' && Array.isArray(args) && args[0] === 'view')) {
          return makeMockChild({ stdout: '1.2.3\n' })
        }
        return makeMockChild({ stdout: 'Mis à jour : 1.2.3\n' })
      })
      const res = await fetch(`${baseUrl}/api/auto-update`, { method: 'POST' })
      expect(res.status).toBe(200)
      const body = (await res.json()) as { success: boolean; version?: string }
      expect(body.success).toBe(true)
      expect(body.version).toBe('1.2.3')
    })
  })
})

describe('Auto Update Routes (auth required)', () => {
  let app: express.Express
  let server: ReturnType<typeof app.listen>
  let baseUrl: string
  let validToken: string

  beforeEach(async () => {
    validToken = 'Bearer valid-token-123'
    app = express()
    app.use(express.json())
    app.use(
      '/api/auto-update',
      createAutoUpdateRoutes({
        requireAuth: (req) => {
          const authHeader = req.headers['authorization']
          if (!authHeader || authHeader !== validToken) {
            return Promise.resolve(false)
          }
          return Promise.resolve(true)
        },
      }),
    )

    return new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://localhost:${(server.address() as any).port}`
        resolve()
      })
    })
  })

  afterEach(() => {
    server?.close()
    resetUpdateInProgress()
  })

  describe('POST /api/auto-update', () => {
    it('rejects request without authorization header', async () => {
      const res = await fetch(`${baseUrl}/api/auto-update`, { method: 'POST' })
      expect(res.status).toBe(401)
      const body = (await res.json()) as { error: string }
      expect(body.error).toBe('Unauthorized')
    })

    it('rejects request with invalid token', async () => {
      const res = await fetch(`${baseUrl}/api/auto-update`, {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong-token' },
      })
      expect(res.status).toBe(401)
    })

    it('accepts request with valid token', async () => {
      const res = await fetch(`${baseUrl}/api/auto-update`, {
        method: 'POST',
        headers: { Authorization: validToken },
      })
      expect(res.status).toBe(200)
    })
  })

  describe('POST /api/auto-update/restart', () => {
    it('rejects request without authorization header', async () => {
      const res = await fetch(`${baseUrl}/api/auto-update/restart`, { method: 'POST' })
      expect(res.status).toBe(401)
    })
  })
})
