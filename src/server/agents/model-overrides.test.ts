/**
 * Agent Model Overrides Tests
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { LLMClientWithModel } from '../llm/client.js'
import type { ProviderManager } from '../provider-manager.js'

const { getSettingMock } = vi.hoisted(() => ({
  getSettingMock: vi.fn(),
}))

vi.mock('../db/settings.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../db/settings.js')>()
  return {
    ...original,
    getSetting: getSettingMock,
  }
})

import {
  parseAgentModelOverrides,
  getAgentModelOverride,
  resolveLLMClientForAgent,
  AGENT_MODEL_OVERRIDES_KEY,
} from './model-overrides.js'

function fakeClient(model: string): LLMClientWithModel {
  return { getModel: () => model } as unknown as LLMClientWithModel
}

function fakeProviderManager(createResult?: LLMClientWithModel): ProviderManager {
  return {
    createClient: vi.fn(() => createResult),
  } as unknown as ProviderManager
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('parseAgentModelOverrides', () => {
  it('returns empty map for null/undefined/invalid JSON', () => {
    expect(parseAgentModelOverrides(null)).toEqual({})
    expect(parseAgentModelOverrides(undefined)).toEqual({})
    expect(parseAgentModelOverrides('not json')).toEqual({})
    expect(parseAgentModelOverrides('[]')).toEqual({})
    expect(parseAgentModelOverrides('"str"')).toEqual({})
  })

  it('parses valid overrides and drops malformed entries', () => {
    const raw = JSON.stringify({
      explorer: { providerId: 'p1', model: 'm1' },
      bad1: { providerId: 'p1' },
      bad2: { model: 'm1' },
      bad3: 'nope',
      verifier: { providerId: 'p2', model: 'm2' },
    })
    expect(parseAgentModelOverrides(raw)).toEqual({
      explorer: { providerId: 'p1', model: 'm1' },
      verifier: { providerId: 'p2', model: 'm2' },
    })
  })

  it('preserves an optional reasoningEffort on overrides', () => {
    const raw = JSON.stringify({
      explorer: { providerId: 'p1', model: 'm1', reasoningEffort: 'high' },
      verifier: { providerId: 'p2', model: 'm2', reasoningEffort: '' },
    })
    expect(parseAgentModelOverrides(raw)).toEqual({
      explorer: { providerId: 'p1', model: 'm1', reasoningEffort: 'high' },
    })
  })
})

describe('getAgentModelOverride', () => {
  it('returns undefined when no setting stored', () => {
    getSettingMock.mockReturnValue(null)
    expect(getAgentModelOverride('explorer')).toBeUndefined()
    expect(getSettingMock).toHaveBeenCalledWith(AGENT_MODEL_OVERRIDES_KEY)
  })

  it('returns the override for a known agent', () => {
    getSettingMock.mockReturnValue(JSON.stringify({ explorer: { providerId: 'p1', model: 'm1' } }))
    expect(getAgentModelOverride('explorer')).toEqual({ providerId: 'p1', model: 'm1' })
    expect(getAgentModelOverride('verifier')).toBeUndefined()
  })
})

describe('resolveLLMClientForAgent', () => {
  const fallback = fakeClient('global-model')

  it('returns fallback client when no override exists', () => {
    getSettingMock.mockReturnValue(null)
    const pm = fakeProviderManager(fakeClient('other'))
    const result = resolveLLMClientForAgent('explorer', fallback, pm)
    expect(result.client).toBe(fallback)
    expect(result.usedOverride).toBe(false)
    expect(result.warning).toBeUndefined()
    expect(pm.createClient).not.toHaveBeenCalled()
  })

  it('returns dedicated client when override resolves', () => {
    getSettingMock.mockReturnValue(JSON.stringify({ explorer: { providerId: 'p1', model: 'm1' } }))
    const dedicated = fakeClient('m1')
    const pm = fakeProviderManager(dedicated)
    const result = resolveLLMClientForAgent('explorer', fallback, pm)
    expect(result.client).toBe(dedicated)
    expect(result.usedOverride).toBe(true)
    expect(result.override).toEqual({ providerId: 'p1', model: 'm1' })
    expect(result.warning).toBeUndefined()
    expect(pm.createClient).toHaveBeenCalledWith('p1', 'm1', undefined, undefined)
  })

  it('passes the override reasoningEffort to createClient', () => {
    getSettingMock.mockReturnValue(
      JSON.stringify({ explorer: { providerId: 'p1', model: 'm1', reasoningEffort: 'xhigh' } }),
    )
    const dedicated = fakeClient('m1')
    const pm = fakeProviderManager(dedicated)
    const result = resolveLLMClientForAgent('explorer', fallback, pm)
    expect(result.usedOverride).toBe(true)
    expect(result.override).toEqual({ providerId: 'p1', model: 'm1', reasoningEffort: 'xhigh' })
    expect(pm.createClient).toHaveBeenCalledWith('p1', 'm1', 'xhigh', undefined)
  })

  it('a session-pinned effort wins over the override reasoningEffort', () => {
    getSettingMock.mockReturnValue(
      JSON.stringify({ explorer: { providerId: 'p1', model: 'm1', reasoningEffort: 'low' } }),
    )
    const dedicated = fakeClient('m1')
    const pm = fakeProviderManager(dedicated)
    // "Keep current reasoning effort" pinned ':max' — the most recent explicit
    // intent wins over the agent override's ':low'.
    const result = resolveLLMClientForAgent('explorer', fallback, pm, 'max')
    expect(result.usedOverride).toBe(true)
    expect(result.override).toEqual({ providerId: 'p1', model: 'm1', reasoningEffort: 'max' })
    expect(pm.createClient).toHaveBeenCalledWith('p1', 'm1', 'max', undefined)
  })

  it('uses the override effort when no pin is set', () => {
    getSettingMock.mockReturnValue(
      JSON.stringify({ explorer: { providerId: 'p1', model: 'm1', reasoningEffort: 'low' } }),
    )
    const dedicated = fakeClient('m1')
    const pm = fakeProviderManager(dedicated)
    resolveLLMClientForAgent('explorer', fallback, pm, undefined)
    expect(pm.createClient).toHaveBeenCalledWith('p1', 'm1', 'low', undefined)
  })

  it('falls back with warning when provider no longer exists', () => {
    getSettingMock.mockReturnValue(JSON.stringify({ explorer: { providerId: 'gone', model: 'm1' } }))
    const pm = fakeProviderManager(undefined)
    const result = resolveLLMClientForAgent('explorer', fallback, pm)
    expect(result.client).toBe(fallback)
    expect(result.usedOverride).toBe(false)
    expect(result.warning).toContain('gone')
    expect(result.warning).toContain('m1')
    expect(result.warning).toContain('explorer')
  })
})

describe('agent config forwarding', () => {
  it('forwards the agent type config to the transport client', () => {
    getSettingMock.mockReturnValue(JSON.stringify({ 'system-one': { providerId: 'p1', model: 'system-one' } }))
    const dedicated = { getModel: () => 'system-one' } as never
    const pm = fakeProviderManager(dedicated)
    const config = { questionType: 'score', instructions: 'How urgent?', criteria: 'low\nhigh' }

    const result = resolveLLMClientForAgent('system-one', {} as never, pm, undefined, config)

    expect(result.usedOverride).toBe(true)
    expect(pm.createClient).toHaveBeenCalledWith('p1', 'system-one', undefined, config)
  })

  it('passes no config when the agent has none', () => {
    getSettingMock.mockReturnValue(JSON.stringify({ explorer: { providerId: 'p1', model: 'm1' } }))
    const pm = fakeProviderManager({ getModel: () => 'm1' } as never)

    resolveLLMClientForAgent('explorer', {} as never, pm)

    expect(pm.createClient).toHaveBeenCalledWith('p1', 'm1', undefined, undefined)
  })
})
