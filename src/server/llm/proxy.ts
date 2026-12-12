import { logger } from '../utils/logger.js'
import { getSetting, SETTINGS_KEYS } from '../db/settings.js'
import { fetch as undiciFetch, ProxyAgent } from 'undici'
import { connect } from 'node:net'

let _cachedProxyUrl: string | undefined
let _cachedAgent: ProxyAgent | undefined

/** How long to wait for a TCP handshake before deciding the proxy is not running. */
const PROXY_PROBE_TIMEOUT_MS = 1000

/**
 * How long a *reachable* verdict stays usable.
 *
 * Only positive results are cached. A negative one is re-probed every time, because "the proxy is
 * not running" is exactly the state that changes while OpenFox is open: the user starts their work
 * VPN or proxy client and expects the next request to go through it, not thirty seconds later.
 */
const PROXY_PROBE_TTL_MS = 30_000

let _probeCache: { url: string; reachable: boolean; expiresAt: number } | undefined
let _probeInFlight: { url: string; promise: Promise<boolean> } | undefined

/** Host and port of a proxy URL, or undefined when the URL does not name a usable endpoint. */
function proxyEndpoint(proxyUrl: string): { host: string; port: number } | undefined {
  let parsed: URL
  try {
    parsed = new URL(proxyUrl)
  } catch {
    return undefined
  }
  const port = parsed.port
    ? Number(parsed.port)
    : parsed.protocol === 'https:'
      ? 443
      : parsed.protocol === 'http:'
        ? 80
        : NaN
  if (!parsed.hostname || !Number.isInteger(port) || port <= 0) return undefined
  return { host: parsed.hostname, port }
}

/**
 * Whether something is listening on the proxy endpoint.
 *
 * A TCP handshake is enough: it needs no protocol knowledge, costs one round trip on loopback, and
 * answers exactly the question that matters — is the proxy process up. Handshakes are coalesced and
 * cached so a page load does not turn into a flood of connect attempts.
 */
export async function isProxyReachable(proxyUrl: string): Promise<boolean> {
  const endpoint = proxyEndpoint(proxyUrl)
  if (!endpoint) return false

  if (_probeCache && _probeCache.url === proxyUrl && _probeCache.expiresAt > Date.now()) {
    return _probeCache.reachable
  }
  if (_probeInFlight && _probeInFlight.url === proxyUrl) return _probeInFlight.promise

  const promise = new Promise<boolean>((resolve) => {
    const socket = connect({ host: endpoint.host, port: endpoint.port })
    let settled = false
    const finish = (reachable: boolean) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(reachable)
    }
    socket.setTimeout(PROXY_PROBE_TIMEOUT_MS, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })

  _probeInFlight = { url: proxyUrl, promise }
  const reachable = await promise.finally(() => {
    if (_probeInFlight?.url === proxyUrl) _probeInFlight = undefined
  })
  // A negative verdict is never cached: it is the one that goes stale the moment the proxy starts.
  _probeCache = reachable ? { url: proxyUrl, reachable, expiresAt: Date.now() + PROXY_PROBE_TTL_MS } : undefined
  if (!reachable) logger.info('[proxy] Proxy endpoint is not reachable, using a direct connection')
  return reachable
}

/**
 * The proxy to route through right now, or undefined for a direct connection.
 *
 * With auto-detect on, a configured proxy that is not listening is skipped instead of failing every
 * request — the common case for people who switch between a work proxy and a personal machine.
 */
export async function resolveProxyUrl(): Promise<string | undefined> {
  const proxyUrl = getSetting(SETTINGS_KEYS.PROXY_URL) ?? undefined
  if (!proxyUrl) return undefined
  const autoDetect = getSetting(SETTINGS_KEYS.PROXY_AUTO_DETECT) === 'true'
  if (!autoDetect) return proxyUrl
  return (await isProxyReachable(proxyUrl)) ? proxyUrl : undefined
}

function getProxyAgent(proxyUrl: string | undefined): ProxyAgent | undefined {
  if (!proxyUrl) {
    if (_cachedAgent) {
      _cachedAgent.destroy().catch((err: unknown) => {
        logger.warn('[proxy] Failed to destroy old proxy agent', { error: err })
      })
      _cachedAgent = undefined
      _cachedProxyUrl = undefined
    }
    return undefined
  }

  if (proxyUrl !== _cachedProxyUrl) {
    if (_cachedAgent) {
      _cachedAgent.destroy().catch((err: unknown) => {
        logger.warn('[proxy] Failed to destroy old proxy agent', { error: err })
      })
    }
    _cachedProxyUrl = proxyUrl
    _cachedAgent = new ProxyAgent({ uri: proxyUrl, requestTls: { rejectUnauthorized: false } })
    logger.info('[proxy] Proxy agent created')
  }
  return _cachedAgent
}

const _originalFetch = globalThis.fetch

/** Statuses whose Response may not carry a body (RFC 9110 §6.3). */
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304])

/**
 * Rebuild an undici response with the global `Response` constructor.
 *
 * `undici`'s `fetch` returns its own `Response` class, which is not the one `globalThis` exposes.
 * Callers that identify responses with `instanceof Response` — the MCP SDK does exactly that when it
 * parses an OAuth error body — then treat a perfectly good response as a plain string and report
 * "[object Response]". Wrapping restores a single, native identity while keeping status, headers and
 * body intact.
 */
function toNativeResponse(response: Awaited<ReturnType<typeof undiciFetch>>): Response {
  if (response instanceof Response) return response
  // undici's ReadableStream type is the node:stream/web flavour, which the DOM `BodyInit` in the web
  // tsconfig does not accept; the value is the same stream either way.
  const body = (NULL_BODY_STATUSES.has(response.status) ? null : response.body) as unknown as ConstructorParameters<
    typeof Response
  >[0]
  const native = new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
  // The constructor cannot restore these, and redirect handling depends on them.
  Object.defineProperty(native, 'url', { value: response.url, configurable: true })
  Object.defineProperty(native, 'redirected', { value: response.redirected, configurable: true })
  return native
}

/**
 * Failures that mean "the proxy is not answering", as opposed to a genuine request failure.
 *
 * A proxy that shuts down between the probe and the request surfaces here, so the request can be
 * retried directly instead of failing even though a direct connection would have worked.
 */
const PROXY_UNAVAILABLE_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH'])

function isProxyUnavailable(error: unknown): boolean {
  const code = (error as { cause?: { code?: unknown } } | undefined)?.cause?.code
  return typeof code === 'string' && PROXY_UNAVAILABLE_CODES.has(code)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
globalThis.fetch = async function (input: any, init?: any): Promise<Response> {
  const proxyUrl = await resolveProxyUrl()
  const agent = getProxyAgent(proxyUrl)
  if (agent) {
    try {
      return toNativeResponse(await undiciFetch(input, { ...init, dispatcher: agent }))
    } catch (error) {
      if (!(await autoDetectEnabled()) || !isProxyUnavailable(error)) throw error
      // The proxy disappeared mid-flight: forget it and try once more, directly.
      logger.info('[proxy] Proxy refused the request, retrying with a direct connection')
      dropCachedAgent()
      _probeCache = undefined
      return _originalFetch(input, init)
    }
  }
  return _originalFetch(input, init)
}

function autoDetectEnabled(): boolean {
  return getSetting(SETTINGS_KEYS.PROXY_AUTO_DETECT) === 'true'
}

function dropCachedAgent(): void {
  _cachedAgent?.destroy().catch(() => {})
  _cachedAgent = undefined
  _cachedProxyUrl = undefined
}

export function __resetProxyCache(): void {
  dropCachedAgent()
  _probeCache = undefined
  _probeInFlight = undefined
}
