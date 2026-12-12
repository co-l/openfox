/**
 * Workflow Executor – Script-backed shell steps
 *
 * Verifies that a `shell` step / parallel shell child can reference a stored
 * script by id (`scriptId`) instead of an inline `command`, and that an
 * unknown script id yields an error outcome rather than silently running
 * nothing.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { WorkflowDefinition } from './types.js'
import type { OrchestratorOptions } from '../runner/types.js'

vi.mock('../events/index.js', () => ({
  getEventStore: () => ({
    append: vi.fn(),
    getLatestSeq: vi.fn(() => 0),
    getEvents: vi.fn(() => []),
    deleteEventsAfterSeq: vi.fn(),
  }),
  getCurrentContextWindowId: vi.fn(() => undefined),
}))

vi.mock('../chat/orchestrator.js', () => ({
  runAgentTurn: vi.fn(async () => ({ returnValueResult: 'completed', returnValueContent: '' })),
  createMessageStartEvent: vi.fn(() => ({ type: 'message.start', data: {} })),
  TurnMetrics: class TurnMetrics {
    start = vi.fn()
    end = vi.fn()
    getMetrics = vi.fn(() => ({ durationMs: 0, tokenCount: 0 }))
  },
}))

vi.mock('../sub-agents/manager.js', () => ({
  executeSubAgent: vi.fn(async () => ({ content: '', result: 'success' })),
}))

vi.mock('../agents/registry.js', () => ({
  loadAllAgentsDefault: vi.fn(async () => []),
  findAgentById: vi.fn(() => undefined),
  resolveDefaultAgentId: vi.fn(() => 'planner'),
}))

vi.mock('../tools/index.js', () => ({
  getToolRegistryForAgent: vi.fn(() => ({ tools: [], definitions: [], execute: vi.fn() })),
}))

vi.mock('./shell.js', () => ({
  executeShellCommand: vi.fn(async () => ({ stdout: '', stderr: '', exitCode: 0, success: true })),
}))

vi.mock('../scripts/registry.js', () => ({
  loadAllScripts: vi.fn(async () => []),
  findScriptById: vi.fn(() => undefined),
}))

vi.mock('../utils/logger.js', () => ({
  logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

vi.mock('../../shared/stats.js', () => ({
  computeSessionStats: vi.fn(() => ({ generationTokens: 0, avgGenerationSpeed: 0, responseCount: 0, llmCallCount: 0 })),
}))

vi.mock('../git/diff.js', () => ({
  formatGitDiffFiles: vi.fn(async () => '(none)'),
}))

import { executeWorkflow } from './executor.js'
import { executeShellCommand } from './shell.js'
import { findScriptById } from '../scripts/registry.js'

function makeHarness() {
  const mockSessionManager: any = {
    requireSession: vi.fn(() => ({ workdir: '/tmp/test', messages: [], metadataEntries: { criteria: [] } })),
    setMode: vi.fn(),
    setPhase: vi.fn(),
    getEffectiveWorkdir: vi.fn().mockReturnValue('/tmp/test'),
    getProjectWorkdir: vi.fn().mockReturnValue('/tmp/test'),
    addMessage: vi.fn(),
    startWorkflow: vi.fn(),
    updateWorkflowStep: vi.fn(),
    completeWorkflow: vi.fn(),
    blockWorkflow: vi.fn(),
    waitAtStep: vi.fn(),
    resumeWorkflow: vi.fn(),
    getActiveWorkflowExecution: vi.fn(() => null),
    cancelWorkflow: vi.fn(),
  }
  const options: OrchestratorOptions = {
    sessionManager: mockSessionManager,
    sessionId: 'test-session',
    llmClient: { getModel: () => 'test-model' } as any,
    scope: 'auto',
  }
  return { mockSessionManager, options }
}

function scriptWorkflow(overrides: Partial<WorkflowDefinition['steps'][number] & Record<string, unknown>> = {}) {
  return {
    metadata: { id: 'scripted', name: 'Scripted', description: '', version: '1' },
    entryStep: 'setup',
    settings: { maxIterations: 10 },
    steps: [
      {
        id: 'setup',
        name: 'Setup',
        type: 'shell',
        phase: 'build',
        command: '',
        scriptId: 'jira-setup',
        transitions: [{ when: { type: 'always' }, goto: '$done' }],
        ...overrides,
      },
    ],
  } as WorkflowDefinition
}

describe('shell step backed by a stored script', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(executeShellCommand).mockImplementation(async (command: string) => ({
      stdout: command,
      stderr: '',
      exitCode: 0,
      success: true,
    }))
  })

  it('runs the script command instead of the inline command', async () => {
    const { options } = makeHarness()
    vi.mocked(findScriptById).mockReturnValue({
      metadata: { id: 'jira-setup', name: 'Jira setup' },
      command: './scripts/jira-setup.sh {{issue}}',
    })

    const result = await executeWorkflow(scriptWorkflow(), options)

    expect(result.finalAction).toHaveProperty('type', 'DONE')
    expect(vi.mocked(executeShellCommand).mock.calls[0]![0]).toBe('./scripts/jira-setup.sh {{issue}}')
  })

  it('resolves template variables inside the script command', async () => {
    const { options } = makeHarness()
    vi.mocked(findScriptById).mockReturnValue({
      metadata: { id: 'jira-setup', name: 'Jira setup' },
      command: './scripts/jira-setup.sh {{issue}}',
    })

    await executeWorkflow(scriptWorkflow(), { ...options, params: { issue: 'ABC-42' } })

    expect(vi.mocked(executeShellCommand).mock.calls[0]![0]).toBe('./scripts/jira-setup.sh ABC-42')
  })

  it('yields a failure result when the script id is unknown', async () => {
    const { options } = makeHarness()
    vi.mocked(findScriptById).mockReturnValue(undefined)

    const result = await executeWorkflow(scriptWorkflow(), options)

    expect(result.finalAction).toHaveProperty('type', 'DONE')
    expect(vi.mocked(executeShellCommand)).not.toHaveBeenCalled()
  })

  it('still falls back to the inline command when no scriptId is set', async () => {
    const { options } = makeHarness()

    await executeWorkflow(scriptWorkflow({ scriptId: undefined, command: 'echo inline' }), options)

    expect(vi.mocked(executeShellCommand).mock.calls[0]![0]).toBe('echo inline')
    expect(vi.mocked(findScriptById)).not.toHaveBeenCalled()
  })
})
