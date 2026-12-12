import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockGetSetting } = vi.hoisted(() => ({
  mockGetSetting: vi.fn(),
}))

const { mockConnect } = vi.hoisted(() => ({ mockConnect: vi.fn() }))

vi.mock('node:net', () => ({ connect: mockConnect }))

const { mockNativeFetch } = vi.hoisted(() => {
  // proxy.ts captures globalThis.fetch at import time; install the spy first so the direct path
  // lands on it instead of the real network.
  const realFetch = globalThis.fetch
  const mockNativeFetch = vi.fn((...args: unknown[]) => (realFetch as (...a: unknown[]) => unknown)(...args))
  ;(globalThis as { fetch: unknown }).fetch = mockNativeFetch
  return { mockNativeFetch }
})

vi.mock('../db/settings.js', () => ({
  getSetting: mockGetSetting,
  SETTINGS_KEYS: {
    PROXY_URL: 'network.proxyUrl',
    PROXY_AUTO_DETECT: 'network.proxyAutoDetect',
  },
}))

interface MockProxyAgentInstance {
  destroy: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
}

const { mockUndiciFetch, mockProxyAgentInstances, mockProxyAgentCtor } = vi.hoisted(() => {
  const instances: MockProxyAgentInstance[] = []
  return {
    mockUndiciFetch: vi.fn(),
    mockProxyAgentInstances: instances,
    mockProxyAgentCtor: vi.fn(),
  }
})

vi.mock('undici', () => {
  function MockProxyAgent(this: MockProxyAgentInstance, opts: unknown) {
    this.destroy = vi.fn().mockResolvedValue(undefined)
    this.close = vi.fn().mockResolvedValue(undefined)
    mockProxyAgentInstances.push(this)
    mockProxyAgentCtor(opts)
  }
  return {
    fetch: mockUndiciFetch,
    ProxyAgent: MockProxyAgent as unknown as typeof import('undici').ProxyAgent,
  }
})

import { __resetProxyCache } from './proxy.js'

describe('global fetch override', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockProxyAgentInstances.length = 0
    __resetProxyCache()
  })

  it('calls native fetch when no proxy is configured', async () => {
    mockGetSetting.mockReturnValue(null)

    const result = await fetch('data:text/plain,ok')

    expect(result).toBeInstanceOf(Response)
    expect(mockUndiciFetch).not.toHaveBeenCalled()
  })

  it('calls native fetch when proxy URL is empty string', async () => {
    mockGetSetting.mockReturnValue('')

    const result = await fetch('data:text/plain,ok')

    expect(result).toBeInstanceOf(Response)
    expect(mockUndiciFetch).not.toHaveBeenCalled()
  })

  it('uses undici fetch with ProxyAgent when proxy is configured', async () => {
    mockGetSetting.mockReturnValue('http://proxy:8080')
    const mockResponse = new Response('proxied')
    mockUndiciFetch.mockResolvedValue(mockResponse)

    const result = await fetch('http://example.com')

    expect(result).toBe(mockResponse)
    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)
    expect(mockUndiciFetch).toHaveBeenCalledWith(
      'http://example.com',
      expect.objectContaining({ dispatcher: expect.anything() }),
    )
    expect(mockProxyAgentCtor).toHaveBeenCalledWith(expect.objectContaining({ uri: 'http://proxy:8080' }))
  })

  it('passes options through to undici fetch when using proxy', async () => {
    mockGetSetting.mockReturnValue('http://proxy:8080')
    const mockResponse = new Response('proxied')
    mockUndiciFetch.mockResolvedValue(mockResponse)

    const abortController = new AbortController()
    await fetch('http://example.com', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ test: true }),
      signal: abortController.signal,
    })

    expect(mockUndiciFetch).toHaveBeenCalledWith(
      'http://example.com',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ test: true }),
        signal: abortController.signal,
        dispatcher: expect.anything(),
      }),
    )
  })

  it('reuses cached proxy agent for same URL', async () => {
    mockGetSetting.mockReturnValue('http://proxy:8080')
    mockUndiciFetch.mockResolvedValue(new Response('ok'))

    await fetch('http://example.com/1')
    await fetch('http://example.com/2')

    expect(mockProxyAgentCtor).toHaveBeenCalledTimes(1)
    expect(mockUndiciFetch).toHaveBeenCalledTimes(2)
  })

  it('creates new agent and destroys old one when proxy URL changes', async () => {
    mockGetSetting.mockReturnValue('http://proxy-old:8080')
    mockUndiciFetch.mockResolvedValue(new Response('ok'))

    await fetch('http://example.com')
    expect(mockProxyAgentCtor).toHaveBeenCalledTimes(1)
    const oldAgent = mockProxyAgentInstances[0]

    mockGetSetting.mockReturnValue('http://proxy-new:8080')

    await fetch('http://example.com')

    expect(mockProxyAgentCtor).toHaveBeenCalledTimes(2)
    expect(oldAgent!.destroy).toHaveBeenCalledTimes(1)
    expect(mockProxyAgentCtor).toHaveBeenLastCalledWith(expect.objectContaining({ uri: 'http://proxy-new:8080' }))
  })

  it('destroys old agent when proxy is cleared', async () => {
    mockGetSetting.mockReturnValue('http://proxy:8080')
    mockUndiciFetch.mockResolvedValue(new Response('ok'))

    await fetch('http://example.com')
    const oldAgent = mockProxyAgentInstances[0]
    expect(oldAgent).toBeDefined()

    mockGetSetting.mockReturnValue(null)

    await fetch('data:text/plain,ok')

    expect(oldAgent!.destroy).toHaveBeenCalledTimes(1)
  })

  it('calls native fetch after proxy is cleared', async () => {
    mockGetSetting.mockReturnValue('http://proxy:8080')
    mockUndiciFetch.mockResolvedValue(new Response('proxied'))

    await fetch('http://example.com')
    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)

    mockGetSetting.mockReturnValue(null)

    const result = await fetch('data:text/plain,ok')

    expect(result).toBeInstanceOf(Response)
    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)
  })

  it('returns a native Response even though undici fetch builds its own', async () => {
    mockGetSetting.mockReturnValue('http://proxy:8080')
    // undici ships a Response class that is not the one on globalThis: model that identity split.
    class UndiciResponse {
      status = 201
      statusText = 'Created'
      headers = new Headers({ 'content-type': 'text/plain' })
      url = 'http://example.com/'
      redirected = false
      body = new Response('proxied').body
    }
    const undiciResponse = new UndiciResponse()
    mockUndiciFetch.mockResolvedValue(undiciResponse)

    const result = await fetch('http://example.com')

    expect(result).toBeInstanceOf(Response)
    expect(result).not.toBe(undiciResponse)
    expect(result.status).toBe(201)
    expect(result.statusText).toBe('Created')
    expect(await result.text()).toBe('proxied')
  })

  it('preserves url and redirected on the rewrapped response', async () => {
    mockGetSetting.mockReturnValue('http://proxy:8080')
    const undiciResponse = new Response('ok', { status: 200 })
    Object.defineProperty(undiciResponse, 'url', { value: 'http://example.com/final' })
    Object.defineProperty(undiciResponse, 'redirected', { value: true })
    mockUndiciFetch.mockResolvedValue(undiciResponse)

    const result = await fetch('http://example.com')

    expect(result.url).toBe('http://example.com/final')
    expect(result.redirected).toBe(true)
  })

  it('preserves headers and status on redirects taken manually', async () => {
    mockGetSetting.mockReturnValue('http://proxy:8080')
    const undiciResponse = new Response(null, {
      status: 302,
      headers: { location: 'http://example.com/elsewhere' },
    })
    mockUndiciFetch.mockResolvedValue(undiciResponse)

    const result = await fetch('http://example.com', { redirect: 'manual' })

    expect(result).toBeInstanceOf(Response)
    expect(result.status).toBe(302)
    expect(result.headers.get('location')).toBe('http://example.com/elsewhere')
  })

  it('does not validate TLS strictly (rejectUnauthorized: false)', async () => {
    mockGetSetting.mockReturnValue('https://proxy:8443')
    mockUndiciFetch.mockResolvedValue(new Response('secure'))

    await fetch('https://api.example.com')

    expect(mockProxyAgentCtor).toHaveBeenCalledWith(
      expect.objectContaining({
        uri: 'https://proxy:8443',
        requestTls: { rejectUnauthorized: false },
      }),
    )
  })
})

interface FakeSocket {
  setTimeout: ReturnType<typeof vi.fn>
  once: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
}

/** A socket that reports the given outcome on the next tick, like a real handshake would. */
function fakeSocket(outcome: 'connect' | 'error' | 'timeout'): FakeSocket {
  const handlers = new Map<string, () => void>()
  const socket: FakeSocket = {
    setTimeout: vi.fn((_ms: number, handler: () => void) => {
      if (outcome === 'timeout') setTimeout(handler, 0)
      return socket
    }),
    destroy: vi.fn(),
    once: vi.fn((event: string, handler: () => void) => {
      handlers.set(event, handler)
      return socket
    }),
  }
  if (outcome !== 'timeout') {
    setTimeout(() => handlers.get(outcome)?.(), 0)
  }
  return socket
}

function settingReader(values: Record<string, string | null>) {
  mockGetSetting.mockImplementation((key: string) => values[key] ?? null)
}

describe('proxy auto-detection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockProxyAgentInstances.length = 0
    __resetProxyCache()
    mockUndiciFetch.mockResolvedValue(new Response('ok'))
  })

  it('routes through the proxy when it is reachable', async () => {
    settingReader({ 'network.proxyUrl': 'http://proxy:8080', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('connect'))

    await fetch('http://example.com')

    expect(mockConnect).toHaveBeenCalledWith({ host: 'proxy', port: 8080 })
    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)
  })

  it('falls back to a direct connection when the proxy is not listening', async () => {
    settingReader({ 'network.proxyUrl': 'http://localhost:9000', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('error'))

    const result = await fetch('data:text/plain,ok')

    expect(result).toBeInstanceOf(Response)
    expect(mockUndiciFetch).not.toHaveBeenCalled()
  })

  it('treats a handshake timeout as not reachable', async () => {
    settingReader({ 'network.proxyUrl': 'http://localhost:9000', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('timeout'))

    await fetch('data:text/plain,ok')

    expect(mockUndiciFetch).not.toHaveBeenCalled()
  })

  it('always uses the proxy when auto-detect is off, without probing', async () => {
    settingReader({ 'network.proxyUrl': 'http://proxy:8080', 'network.proxyAutoDetect': 'false' })
    mockConnect.mockReturnValue(fakeSocket('error'))

    await fetch('http://example.com')

    expect(mockConnect).not.toHaveBeenCalled()
    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)
  })

  it('probes the proxy exactly once for a burst of requests', async () => {
    settingReader({ 'network.proxyUrl': 'http://proxy:8080', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('connect'))

    await Promise.all([fetch('http://example.com/1'), fetch('http://example.com/2'), fetch('http://example.com/3')])

    expect(mockConnect).toHaveBeenCalledTimes(1)
    expect(mockUndiciFetch).toHaveBeenCalledTimes(3)
  })

  it('picks up a proxy that appeared since the last check', async () => {
    settingReader({ 'network.proxyUrl': 'http://proxy:8080', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('error'))
    await fetch('data:text/plain,ok')
    expect(mockUndiciFetch).not.toHaveBeenCalled()

    __resetProxyCache()
    mockConnect.mockReturnValue(fakeSocket('connect'))
    await fetch('http://example.com')

    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)
  })

  it('stops routing through the proxy when auto-detect is enabled and it goes away', async () => {
    settingReader({ 'network.proxyUrl': 'http://proxy:8080', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('connect'))
    await fetch('http://example.com')
    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)

    __resetProxyCache()
    mockConnect.mockReturnValue(fakeSocket('error'))
    await fetch('data:text/plain,ok')

    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)
  })

  it('derives the default port from the proxy scheme', async () => {
    settingReader({ 'network.proxyUrl': 'https://proxy.example.com', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('connect'))

    await fetch('http://example.com')

    expect(mockConnect).toHaveBeenCalledWith({ host: 'proxy.example.com', port: 443 })
  })

  it('treats an unparseable proxy URL as not reachable', async () => {
    settingReader({ 'network.proxyUrl': 'not a url', 'network.proxyAutoDetect': 'true' })

    await fetch('data:text/plain,ok')

    expect(mockConnect).not.toHaveBeenCalled()
    expect(mockUndiciFetch).not.toHaveBeenCalled()
  })

  it('does nothing extra when no proxy URL is configured', async () => {
    settingReader({ 'network.proxyUrl': null, 'network.proxyAutoDetect': 'true' })

    await fetch('data:text/plain,ok')

    expect(mockConnect).not.toHaveBeenCalled()
    expect(mockUndiciFetch).not.toHaveBeenCalled()
  })

  it('does not cache an unreachable verdict, so a proxy started later is used', async () => {
    settingReader({ 'network.proxyUrl': 'http://proxy:8080', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('error'))
    await fetch('data:text/plain,ok')
    expect(mockConnect).toHaveBeenCalledTimes(1)

    // Proxy comes up a second later, well inside the TTL a positive result would have been cached for.
    mockConnect.mockReturnValue(fakeSocket('connect'))
    await fetch('http://example.com')

    expect(mockConnect).toHaveBeenCalledTimes(2)
    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)
  })

  it('retries through a direct connection when the proxy refuses the request', async () => {
    settingReader({ 'network.proxyUrl': 'http://proxy:8080', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('connect'))
    // The proxy was up at probe time but died before the request reached it.
    mockUndiciFetch.mockRejectedValue(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }))
    mockNativeFetch.mockResolvedValueOnce(new Response('direct'))

    const result = await fetch('http://example.com')

    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)
    expect(mockNativeFetch).toHaveBeenCalledTimes(1)
    expect(await result.text()).toBe('direct')
  })

  it('does not mask a genuine request failure with a direct retry', async () => {
    settingReader({ 'network.proxyUrl': 'http://proxy:8080', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('connect'))
    mockUndiciFetch.mockRejectedValue(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }))

    await expect(fetch('http://example.com')).rejects.toThrow('fetch failed')
    expect(mockUndiciFetch).toHaveBeenCalledTimes(1)
    expect(mockNativeFetch).not.toHaveBeenCalled()
  })

  it('keeps a successful probe cached for a burst of requests', async () => {
    settingReader({ 'network.proxyUrl': 'http://proxy:8080', 'network.proxyAutoDetect': 'true' })
    mockConnect.mockReturnValue(fakeSocket('connect'))

    await fetch('http://example.com/1')
    await fetch('http://example.com/2')

    expect(mockConnect).toHaveBeenCalledTimes(1)
  })
})
