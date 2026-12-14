/**
 * Sub-Agent Manager Tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import Database from 'better-sqlite3'
import { EventStore, initEventStore } from '../events/store.js'
import { loadDefaultAgents, findAgentById } from '../agents/registry.js'
import { executeSubAgent, loadGitIgnoreRules } from './manager.js'
import type { SessionManager } from '../session/index.js'
import type { LLMClientWithModel } from '../llm/client.js'
import type { ProviderManager } from '../provider-manager.js'
import type { ToolRegistry } from '../tools/types.js'
import type { TurnMetrics } from '../chat/stream-pure.js'

const { getEventStoreMock, getAllInstructionsMock, getAgentModelOverrideMock, resolveLLMClientForAgentMock } =
  vi.hoisted(() => ({
    getEventStoreMock: vi.fn(),
    getAllInstructionsMock: vi.fn(),
    getAgentModelOverrideMock: vi.fn(),
    resolveLLMClientForAgentMock: vi.fn(),
  }))

vi.mock('../events/index.js', () => ({
  getEventStore: getEventStoreMock,
  getCurrentContextWindowId: vi.fn(() => undefined),
  getCurrentWindowMessageOptions: vi.fn(() => undefined),
}))

vi.mock('../context/instructions.js', () => ({
  getAllInstructions: getAllInstructionsMock,
  toInjectedFiles: (files: unknown[]) => files as unknown,
}))

vi.mock('../skills/registry.js', () => ({
  getEnabledSkillMetadata: vi.fn(async () => []),
}))

vi.mock('../runtime-config.js', () => ({
  getRuntimeConfig: vi.fn(() => ({
    mode: 'development',
    context: { compactionThreshold: 0.9 },
    agent: { toolTimeout: 120000 },
  })),
}))

vi.mock('../agents/model-overrides.js', () => ({
  getAgentModelOverride: getAgentModelOverrideMock,
  resolveLLMClientForAgent: resolveLLMClientForAgentMock,
  buildAgentOverrideStatsIdentity: vi.fn((_pm, _client, override) => ({
    providerId: override.providerId,
    providerName: override.providerId,
    backend: 'vllm',
    model: override.model,
    ...(override.reasoningEffort ? { reasoningEffort: override.reasoningEffort } : {}),
  })),
  getAgentModelOverrides: vi.fn(() => ({})),
  setAgentModelOverride: vi.fn(),
  parseAgentModelOverrides: vi.fn(() => ({})),
  AGENT_MODEL_OVERRIDES_KEY: 'agent.modelOverrides',
}))

function createMockSessionManager(): SessionManager {
  return {
    requireSession: vi.fn().mockReturnValue({
      criteria: [],
      workdir: '/test',
      projectId: 'test-project',
    }),
    setCurrentContextSize: vi.fn(),
    getContextState: vi.fn().mockReturnValue({
      currentTokens: 1000,
      maxTokens: 128000,
      compactionCount: 0,
      dangerZone: false,
      canCompact: false,
      dynamicContextChanged: false,
    }),
    getCurrentModelSettings: vi.fn().mockReturnValue({}),
    getCurrentModelContext: vi.fn().mockReturnValue(128000),
    getDynamicContextChanged: vi.fn().mockReturnValue(false),
    setDynamicContextChanged: vi.fn(),
    getCachedPrompt: vi.fn().mockReturnValue(undefined),
    setCachedPrompt: vi.fn(),
    getModelCompactionThreshold: vi.fn().mockReturnValue(undefined),
    getLspManager: vi.fn().mockReturnValue(undefined),
    getEffectiveWorkdir: vi.fn().mockReturnValue('/test'),
    getProjectWorkdir: vi.fn().mockReturnValue('/test'),
    drainAsapMessages: vi.fn().mockReturnValue([]),
    getCurrentWindowMessages: vi.fn().mockReturnValue([]),
    updateMessage: vi.fn(),
    getQueueState: vi.fn().mockReturnValue({ queued: 0, processing: false }),
    resolveEffectiveProviderModel: vi.fn(() => ({ providerId: null, model: null })),
    enterPauseGate: vi.fn().mockResolvedValue('released'),
    setActiveSubAgent: vi.fn(),
    getActiveSubAgent: vi.fn().mockReturnValue(undefined),
    recordInterruptedSubAgent: vi.fn(),
    clearInterruptedSubAgent: vi.fn(),
    getInterruptedSubAgents: vi.fn().mockReturnValue([]),
    getLastInterruptedSubAgentForType: vi.fn().mockReturnValue(undefined),
  } as unknown as SessionManager
}

function createMockLLMClient(onStream?: () => void): LLMClientWithModel {
  return {
    getModel: () => 'test-model',
    setModel: () => {},
    getProfile: () => ({ contextWindow: 128000, supportsVision: false, supportsThinking: false }),
    getBackend: () => 'ollama' as const,
    setBackend: () => {},
    stream: async function* () {
      onStream?.()
      yield {
        type: 'tool_call_delta',
        index: 0,
        id: 'call-1',
        name: 'return_value',
        arguments: '{"content":"Test result content","result":"success"}',
      }
      yield {
        type: 'text_delta',
        content: 'Completed.',
      }
      yield {
        type: 'done',
        response: {
          id: 'mock-1',
          content: 'Completed.',
          thinkingContent: '',
          toolCalls: [
            {
              id: 'call-1',
              name: 'return_value',
              arguments: { content: 'Test result content', result: 'success' },
            },
          ],
          finishReason: 'tool_calls',
          usage: { promptTokens: 50, completionTokens: 30, totalTokens: 80 },
        },
      }
    },
  } as unknown as LLMClientWithModel
}

function createMockToolRegistry(): ToolRegistry {
  return {
    tools: [],
    definitions: [
      {
        type: 'function',
        function: {
          name: 'return_value',
          description: 'Return value',
          parameters: { type: 'object', properties: { content: { type: 'string' }, result: { type: 'string' } } },
        },
      },
    ],
    execute: vi.fn().mockImplementation(async (name: string, args: Record<string, unknown>) => {
      if (name === 'return_value') {
        return {
          success: true,
          output: `Returned: ${args['content']} (${args['result']})`,
          durationMs: 1,
          truncated: false,
        }
      }
      return { success: true, output: 'ok', durationMs: 1, truncated: false }
    }),
  } as unknown as ToolRegistry
}

function createMockTurnMetrics(): TurnMetrics {
  return {
    addLLMCall: vi.fn(),
    addToolTime: vi.fn(),
    buildStats: vi.fn().mockReturnValue({ totalDurationMs: 100, llmCalls: 1 }),
  } as unknown as TurnMetrics
}

const TEST_STATS_IDENTITY = { providerId: 'mock', providerName: 'mock', backend: 'ollama' as const, model: 'test' }

describe('SubAgentManager', () => {
  let db: Database.Database
  let eventStore: EventStore

  beforeEach(() => {
    vi.clearAllMocks()
    db = new Database(':memory:')
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        workdir TEXT NOT NULL
      )
    `)
    eventStore = initEventStore(db)
    getEventStoreMock.mockReturnValue(eventStore)
    getAllInstructionsMock.mockResolvedValue({ content: '', files: [] })
  })

  it('should exit immediately after return_value is called without extra LLM calls', async () => {
    const mockSessionManager = createMockSessionManager()

    let llmCallCount = 0
    const mockLLMClient = createMockLLMClient(() => {
      llmCallCount++
    })

    const mockToolRegistry = createMockToolRegistry()

    const mockOnMessage = vi.fn()

    const mockTurnMetrics = createMockTurnMetrics()

    const result = await executeSubAgent({
      subAgentType: 'explorer',
      prompt: 'Do something simple and return the result.',
      sessionManager: mockSessionManager,
      sessionId: 'test-session',
      llmClient: mockLLMClient,
      toolRegistry: mockToolRegistry,
      turnMetrics: mockTurnMetrics,
      statsIdentity: TEST_STATS_IDENTITY,
      onMessage: mockOnMessage,
    })

    expect(llmCallCount).toBe(1)
    expect(result.content).toBe('Test result content')
    expect(result.result).toBe('success')

    // The active sub-agent is registered for the duration of the run, then cleared.
    expect(mockSessionManager.setActiveSubAgent).toHaveBeenCalledWith('test-session', {
      subAgentId: expect.any(String),
      subAgentType: 'explorer',
    })
    expect(mockSessionManager.setActiveSubAgent).toHaveBeenLastCalledWith('test-session', undefined)

    const allCalls: Array<[unknown]> = mockOnMessage.mock.calls as Array<[unknown]>
    const chatDoneMessages = allCalls.filter(([msg]) => (msg as { type: string }).type === 'chat.done')
    expect(chatDoneMessages.length).toBe(1)
    const chatDonePayload = (chatDoneMessages[0]![0] as { payload: { reason: string } }).payload
    expect(chatDonePayload.reason).toBe('complete')

    const messageUpdatedMessages = allCalls.filter(([msg]) => (msg as { type: string }).type === 'chat.message_updated')
    expect(messageUpdatedMessages.length).toBe(1)
    const messageUpdatedPayload = (messageUpdatedMessages[0]![0] as { payload: { updates: { stats?: unknown } } })
      .payload
    expect('stats' in messageUpdatedPayload.updates).toBe(true)

    const events = eventStore.getEvents('test-session')
    const contextResetEvents = events.filter(
      (e) => e.type === 'message.start' && (e.data as any).messageKind === 'context-reset',
    )
    expect(contextResetEvents).toHaveLength(1)
    expect((contextResetEvents[0]?.data as any).content).toContain('Fresh Context')
  })

  it('resumes an existing sub-agent without emitting context-reset event and retains subAgentId', async () => {
    const mockSessionManager = createMockSessionManager()
    const mockLLMClient = createMockLLMClient()
    const mockToolRegistry = createMockToolRegistry()
    const mockTurnMetrics = createMockTurnMetrics()
    const existingSubAgentId = 'existing-subagent-123'

    const result = await executeSubAgent({
      subAgentType: 'explorer',
      prompt: 'Continue searching where you left off.',
      subAgentId: existingSubAgentId,
      isResuming: true,
      sessionManager: mockSessionManager,
      sessionId: 'test-session',
      llmClient: mockLLMClient,
      toolRegistry: mockToolRegistry,
      turnMetrics: mockTurnMetrics,
      statsIdentity: TEST_STATS_IDENTITY,
    })

    expect(result.content).toBe('Test result content')
    expect(mockSessionManager.setActiveSubAgent).toHaveBeenCalledWith('test-session', {
      subAgentId: existingSubAgentId,
      subAgentType: 'explorer',
    })
    expect(mockSessionManager.clearInterruptedSubAgent).toHaveBeenCalledWith('test-session', existingSubAgentId)

    const events = eventStore.getEvents('test-session')
    const contextResetEvents = events.filter(
      (e) => e.type === 'message.start' && (e.data as any).messageKind === 'context-reset',
    )
    expect(contextResetEvents).toHaveLength(0)

    const autoPromptEvents = events.filter(
      (e) => e.type === 'message.start' && (e.data as any).messageKind === 'auto-prompt',
    )
    expect(autoPromptEvents.length).toBeGreaterThanOrEqual(1)
    expect((autoPromptEvents[0]?.data as any).subAgentId).toBe(existingSubAgentId)
    expect((autoPromptEvents[0]?.data as any).content).toBe('Continue searching where you left off.')
  })

  describe('model overrides', () => {
    beforeEach(() => {
      resolveLLMClientForAgentMock.mockReset()
    })

    function createMockProviderManager(client?: LLMClientWithModel): ProviderManager {
      return {
        createClient: vi.fn(() => client),
        getProviders: vi.fn(() => []),
        getModelSettings: vi.fn(() => undefined),
        resolveModelEffort: vi.fn(() => undefined),
      } as unknown as ProviderManager
    }

    it('uses the parent client when no override exists', async () => {
      resolveLLMClientForAgentMock.mockReturnValue({
        client: createMockLLMClient(),
        usedOverride: false,
      })
      const pm = createMockProviderManager(createMockLLMClient())
      const parentClient = createMockLLMClient()

      const result = await executeSubAgent({
        subAgentType: 'explorer',
        prompt: 'Explore.',
        sessionManager: createMockSessionManager(),
        sessionId: 'test-session',
        llmClient: parentClient,
        toolRegistry: createMockToolRegistry(),
        turnMetrics: createMockTurnMetrics(),
        statsIdentity: TEST_STATS_IDENTITY,
        providerManager: pm,
      })

      expect(result.content).toBe('Test result content')
      expect(pm.createClient).not.toHaveBeenCalled()
    })

    it('uses a session-effective client, not the parent override client, when the sub-agent has no override', async () => {
      // Top-level agent is running an override — the parent client passed in is
      // that override's client. A no-override sub-agent must run on its own
      // effective model (session preference / default), never the parent's.
      resolveLLMClientForAgentMock.mockReturnValue({
        client: createMockLLMClient(),
        usedOverride: false,
      })
      const effectiveClient = createMockLLMClient()
      const pm = {
        createClient: vi.fn(() => effectiveClient),
        getProviders: vi.fn(() => [
          { id: 'session-provider', name: 'Session Provider', backend: 'ollama', models: [] },
        ]),
        getModelSettings: vi.fn(() => undefined),
      } as unknown as ProviderManager
      const parentClient = createMockLLMClient()

      const mockSessionManager = createMockSessionManager()
      mockSessionManager.resolveEffectiveProviderModel = vi.fn(() => ({
        providerId: 'session-provider',
        model: 'session-model',
      })) as any

      const result = await executeSubAgent({
        subAgentType: 'explorer',
        prompt: 'Explore.',
        sessionManager: mockSessionManager,
        sessionId: 'test-session',
        llmClient: parentClient,
        toolRegistry: createMockToolRegistry(),
        turnMetrics: createMockTurnMetrics(),
        statsIdentity: TEST_STATS_IDENTITY,
        providerManager: pm,
      })

      expect(result.content).toBe('Test result content')
      expect(pm.createClient).toHaveBeenCalledWith('session-provider', 'session-model', undefined)
    })

    it('uses a dedicated client when an override resolves', async () => {
      resolveLLMClientForAgentMock.mockReturnValue({
        client: createMockLLMClient(),
        usedOverride: true,
        override: { providerId: 'p1', model: 'claude-x' },
      })
      const dedicatedClient = createMockLLMClient()
      const pm = createMockProviderManager(dedicatedClient)
      const parentClient = createMockLLMClient()

      const result = await executeSubAgent({
        subAgentType: 'explorer',
        prompt: 'Explore.',
        sessionManager: createMockSessionManager(),
        sessionId: 'test-session',
        llmClient: parentClient,
        toolRegistry: createMockToolRegistry(),
        turnMetrics: createMockTurnMetrics(),
        statsIdentity: TEST_STATS_IDENTITY,
        providerManager: pm,
      })

      expect(resolveLLMClientForAgentMock).toHaveBeenCalled()
      expect(result.content).toBe('Test result content')
    })

    it('falls back to sessionManager.getProviderManager() when providerManager is omitted in options', async () => {
      resolveLLMClientForAgentMock.mockReturnValue({
        client: createMockLLMClient(),
        usedOverride: true,
        override: { providerId: 'p1', model: 'claude-x' },
      })
      const dedicatedClient = createMockLLMClient()
      const pm = createMockProviderManager(dedicatedClient)
      const parentClient = createMockLLMClient()

      const mockSessionManager = createMockSessionManager()
      mockSessionManager.getProviderManager = vi.fn(() => pm) as any

      const result = await executeSubAgent({
        subAgentType: 'explorer',
        prompt: 'Explore.',
        sessionManager: mockSessionManager,
        sessionId: 'test-session',
        llmClient: parentClient,
        toolRegistry: createMockToolRegistry(),
        turnMetrics: createMockTurnMetrics(),
        statsIdentity: TEST_STATS_IDENTITY,
      })

      expect(mockSessionManager.getProviderManager).toHaveBeenCalled()
      expect(resolveLLMClientForAgentMock).toHaveBeenCalledWith('explorer', parentClient, pm, undefined, undefined)
      expect(result.content).toBe('Test result content')
    })

    it('derives non-thinking model settings when the override effort is none', async () => {
      resolveLLMClientForAgentMock.mockReturnValue({
        client: createMockLLMClient(),
        usedOverride: true,
        override: { providerId: 'p1', model: 'claude-x', reasoningEffort: 'none' },
      })
      const dedicatedClient = createMockLLMClient()
      const pm = {
        createClient: vi.fn(() => dedicatedClient),
        getProviders: vi.fn(() => [{ id: 'p1', name: 'P', backend: 'ollama', models: [] }]),
        getModelSettings: vi.fn(() => undefined),
        resolveModelEffort: vi.fn(() => 'none'),
      } as unknown as ProviderManager

      await executeSubAgent({
        subAgentType: 'explorer',
        prompt: 'Explore.',
        sessionManager: createMockSessionManager(),
        sessionId: 'test-session',
        llmClient: createMockLLMClient(),
        toolRegistry: createMockToolRegistry(),
        turnMetrics: createMockTurnMetrics(),
        statsIdentity: TEST_STATS_IDENTITY,
        providerManager: pm,
      })

      expect(pm.getModelSettings).toHaveBeenCalledWith('p1', 'claude-x', 'non-thinking')
    })

    it('derives thinking model settings when the override effort is a thinking level', async () => {
      resolveLLMClientForAgentMock.mockReturnValue({
        client: createMockLLMClient(),
        usedOverride: true,
        override: { providerId: 'p1', model: 'claude-x', reasoningEffort: 'high' },
      })
      const dedicatedClient = createMockLLMClient()
      const pm = {
        createClient: vi.fn(() => dedicatedClient),
        getProviders: vi.fn(() => [{ id: 'p1', name: 'P', backend: 'ollama', models: [] }]),
        getModelSettings: vi.fn(() => undefined),
        resolveModelEffort: vi.fn(() => 'high'),
      } as unknown as ProviderManager

      await executeSubAgent({
        subAgentType: 'explorer',
        prompt: 'Explore.',
        sessionManager: createMockSessionManager(),
        sessionId: 'test-session',
        llmClient: createMockLLMClient(),
        toolRegistry: createMockToolRegistry(),
        turnMetrics: createMockTurnMetrics(),
        statsIdentity: TEST_STATS_IDENTITY,
        providerManager: pm,
      })

      expect(pm.getModelSettings).toHaveBeenCalledWith('p1', 'claude-x', 'thinking')
    })

    it('falls back to the parent client with a visible warning when the override is invalid', async () => {
      resolveLLMClientForAgentMock.mockReturnValue({
        client: createMockLLMClient(),
        usedOverride: false,
        override: { providerId: 'gone', model: 'claude-x' },
        warning:
          "Agent 'explorer' is configured to use model 'claude-x' from provider 'gone', but it is no longer available. Falling back to the session model.",
      })
      const pm = createMockProviderManager(undefined)
      let parentCalls = 0
      const parentClient = createMockLLMClient(() => {
        parentCalls++
      })
      const onMessage = vi.fn()

      const result = await executeSubAgent({
        subAgentType: 'explorer',
        prompt: 'Explore.',
        sessionManager: createMockSessionManager(),
        sessionId: 'test-session',
        llmClient: parentClient,
        toolRegistry: createMockToolRegistry(),
        turnMetrics: createMockTurnMetrics(),
        statsIdentity: TEST_STATS_IDENTITY,
        providerManager: pm,
        onMessage,
      })

      expect(result.content).toBe('Test result content')
      expect(parentCalls).toBe(1)

      const warningMessages = (onMessage.mock.calls as Array<[unknown]>)
        .map(([msg]) => msg as { type: string; payload?: { message?: { content?: string } } })
        .filter(
          (msg) =>
            msg.type === 'chat.message' &&
            typeof msg.payload?.message?.content === 'string' &&
            msg.payload.message.content.includes('gone'),
        )
      expect(warningMessages.length).toBeGreaterThan(0)
    })

    it('does not mutate the session provider when an override is used', async () => {
      resolveLLMClientForAgentMock.mockReturnValue({
        client: createMockLLMClient(),
        usedOverride: true,
        override: { providerId: 'p1', model: 'claude-x' },
      })
      const pm = createMockProviderManager(createMockLLMClient())
      const sessionManager = createMockSessionManager()

      await executeSubAgent({
        subAgentType: 'explorer',
        prompt: 'Explore.',
        sessionManager,
        sessionId: 'test-session',
        llmClient: createMockLLMClient(),
        toolRegistry: createMockToolRegistry(),
        turnMetrics: createMockTurnMetrics(),
        statsIdentity: TEST_STATS_IDENTITY,
        providerManager: pm,
      })

      const sm = sessionManager as unknown as Record<string, ReturnType<typeof vi.fn>>
      expect(sm['setSessionProvider']).toBeUndefined()
    })
  })

  it('should have verifier available in agent registry', async () => {
    const agents = await loadDefaultAgents()
    const verifier = findAgentById('verifier', agents)

    expect(verifier).toBeDefined()
    expect(verifier!.metadata.subagent).toBe(true)
    expect(verifier!.metadata.allowedTools).toContain('session_metadata')
  })

  it('should return undefined for unknown sub-agent type', async () => {
    const agents = await loadDefaultAgents()
    const unknown = findAgentById('unknown_type', agents)

    expect(unknown).toBeUndefined()
  })

  it('should return correct tools for each sub-agent type', async () => {
    const agents = await loadDefaultAgents()

    expect(findAgentById('verifier', agents)?.metadata.allowedTools).toEqual([
      'read_file',
      'run_command',
      'session_metadata',
      'web_fetch',
      'load_skill',
    ])

    expect(findAgentById('code_reviewer', agents)?.metadata.allowedTools).toEqual([
      'read_file',
      'run_command',
      'web_fetch',
      'session_metadata',
      'load_skill',
    ])

    expect(findAgentById('explorer', agents)?.metadata.allowedTools).toEqual([
      'read_file',
      'run_command',
      'web_fetch',
      'load_skill',
    ])
  })

  describe('loadGitIgnoreRules', () => {
    let tempDir: string

    beforeEach(async () => {
      tempDir = await mkdtemp(join(tmpdir(), 'openfox-gitignore-test-'))
    })

    afterEach(async () => {
      await rm(tempDir, { recursive: true, force: true })
    })

    it('returns empty string when no .gitignore exists', async () => {
      const result = await loadGitIgnoreRules(tempDir)
      expect(result).toBe('')
    })

    it('reads .gitignore from workdir', async () => {
      await writeFile(join(tempDir, '.gitignore'), 'node_modules/\ndist/\n')
      const result = await loadGitIgnoreRules(tempDir)
      expect(result).toContain('node_modules/')
      expect(result).toContain('dist/')
      expect(result).toContain('Repository Exclusion Rules')
    })

    it('walks up to parent directory when .gitignore not in workdir', async () => {
      const subDir = join(tempDir, 'sub', 'deep')
      await mkdir(subDir, { recursive: true })
      // Put .gitignore in the parent (tempDir)
      await writeFile(join(tempDir, '.gitignore'), 'build/\n')
      // Should find it from deep subdirectory
      const result = await loadGitIgnoreRules(subDir)
      expect(result).toContain('build/')
      expect(result).toContain('Repository Exclusion Rules')
    })

    it('returns empty string for empty .gitignore', async () => {
      await writeFile(join(tempDir, '.gitignore'), '')
      const result = await loadGitIgnoreRules(tempDir)
      expect(result).toBe('')
    })

    it('returns empty string for whitespace-only .gitignore', async () => {
      await writeFile(join(tempDir, '.gitignore'), '   \n\n  \n')
      const result = await loadGitIgnoreRules(tempDir)
      expect(result).toBe('')
    })

    it('handles nonexistent workdir gracefully', async () => {
      const fakeDir = join(tempDir, 'nonexistent')
      const result = await loadGitIgnoreRules(fakeDir)
      expect(result).toBe('')
    })

    it('caps .gitignore at 100 lines to prevent prompt bloat', async () => {
      const lines = Array.from({ length: 150 }, (_, i) => `pattern${i}/`)
      await writeFile(join(tempDir, '.gitignore'), lines.join('\n'))
      const result = await loadGitIgnoreRules(tempDir)
      // Should contain first 100 patterns
      expect(result).toContain('pattern0/')
      expect(result).toContain('pattern99/')
      // Should NOT contain pattern 100+
      expect(result).not.toContain('pattern100/')
      // Should have truncation marker
      expect(result).toContain('truncated')
    })

    it('caps .gitignore at 4 KB to prevent prompt bloat', async () => {
      // Create content well over 4 KB with a single long line
      const longLine = 'x'.repeat(5000)
      await writeFile(join(tempDir, '.gitignore'), longLine)
      const result = await loadGitIgnoreRules(tempDir)
      expect(result.length).toBeLessThanOrEqual(4500) // header + capped content
    })

    it('returns empty string for relative path', async () => {
      const result = await loadGitIgnoreRules('relative/path')
      expect(result).toBe('')
    })
  })
})
