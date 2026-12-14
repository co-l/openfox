/**
 * Workflow Executor – plugin step tests
 *
 * A `type: 'plugin'` step is executed by looking the registered step type up by
 * id; its `result` drives `step_result` transitions and its `output` becomes
 * `{{stepOutput.<key>}}` for downstream steps. Nothing about the contributing
 * plugin is known to the core.
 */

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import type { WorkflowDefinition } from './types.js'
import type { OrchestratorOptions } from '../runner/types.js'
import type { PluginWorkflowStepContext } from '../../plugin/index.js'

const appendMock = vi.fn()
vi.mock('../events/index.js', () => ({
  getEventStore: () => ({
    append: appendMock,
    getLatestSeq: vi.fn(() => 0),
    getEvents: vi.fn(() => []),
    deleteEventsAfterSeq: vi.fn(),
  }),
  getCurrentContextWindowId: vi.fn(() => undefined),
}))

vi.mock('../chat/orchestrator.js', () => ({
  runAgentTurn: vi.fn(async () => ({ returnValueResult: 'completed', returnValueContent: '' })),
  // Echo the content through so tests can assert what the executor narrated.
  createMessageStartEvent: vi.fn((id: string, role: string, content: string) => ({
    type: 'message.start',
    data: { messageId: id, role, content },
  })),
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
  executeShellCommand: vi.fn(async () => ({ stdout: '', stderr: '', exitCode: 0 })),
}))

vi.mock('../agents/model-overrides.js', () => ({
  resolveLLMClientForAgent: vi.fn(),
  buildAgentOverrideStatsIdentity: vi.fn(() => ({ providerId: '', providerName: '', backend: 'vllm', model: '' })),
  getAgentModelOverride: vi.fn(),
}))

vi.mock('../utils/logger.js', () => ({
  logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

vi.mock('../../shared/stats.js', () => ({
  computeSessionStats: vi.fn(() => ({ generationTokens: 0, avgGenerationSpeed: 0, responseCount: 0, llmCallCount: 0 })),
}))

vi.mock('../git/diff.js', () => ({
  formatGitDiffFiles: vi.fn(async () => '(none)'),
}))

import { executeWorkflow } from './executor.js'
import { clearPluginWorkflowStepTypes, setPluginWorkflowStepTypes } from '../plugins/workflow-step-types.js'

function makeSessionManager(): any {
  return {
    requireSession: vi.fn(() => ({ workdir: '/tmp/test', messages: [], metadataEntries: {} })),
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
}

function makeOptions(): OrchestratorOptions {
  return {
    sessionManager: makeSessionManager(),
    sessionId: 'test-session',
    llmClient: { getModel: () => 'test-model' } as any,
    scope: 'auto',
  }
}

describe('executeWorkflow plugin steps', () => {
  beforeEach(() => {
    clearPluginWorkflowStepTypes()
  })

  afterEach(() => {
    clearPluginWorkflowStepTypes()
  })

  it('runs the registered step type and branches on its result', async () => {
    const execute = vi.fn(async (_ctx: PluginWorkflowStepContext) => ({
      result: 'review',
      output: { route: 'review', seen: 'hello' },
    }))
    setPluginWorkflowStepTypes([
      {
        pluginId: 'test-plugin',
        stepType: {
          id: 'gate',
          label: { en: 'Gate', fr: 'Porte' },
          parameters: [],
          execute,
        },
      },
    ])

    const workflow: WorkflowDefinition = {
      metadata: { id: 'wf', name: 'WF', description: '', version: '1' },
      entryStep: 'gate',
      settings: { maxIterations: 5 },
      steps: [
        {
          id: 'gate',
          name: 'Gate',
          type: 'plugin',
          pluginType: 'gate',
          phase: 'build',
          config: { note: 'hello' },
          transitions: [
            { when: { type: 'step_result', result: 'review' }, goto: 'reviewed' },
            { when: { type: 'always' }, goto: 'auto' },
          ],
        },
        {
          id: 'reviewed',
          name: 'Reviewed',
          type: 'user',
          phase: 'verification',
          transitions: [{ when: { type: 'always' }, goto: '$done' }],
        },
        {
          id: 'auto',
          name: 'Auto',
          type: 'user',
          phase: 'verification',
          transitions: [{ when: { type: 'always' }, goto: '$done' }],
        },
      ],
    }

    const result = await executeWorkflow(workflow, makeOptions())

    expect(execute).toHaveBeenCalledOnce()
    const context = execute.mock.calls[0]![0]
    expect(context.stepId).toBe('gate')
    expect(context.config).toEqual({ note: 'hello' })
    expect(context.workflowId).toBe('wf')

    expect(result.finalAction.type).toBe('WAITING')
    if (result.finalAction.type === 'WAITING') {
      expect(result.finalAction.stepId).toBe('reviewed')
    }
  })

  it('resolves template variables in the step config before executing', async () => {
    const execute = vi.fn(async (_ctx: PluginWorkflowStepContext) => ({ result: 'auto' }))
    setPluginWorkflowStepTypes([
      {
        pluginId: 'test-plugin',
        stepType: { id: 'gate', label: { en: 'Gate', fr: 'Porte' }, parameters: [], execute },
      },
    ])

    const workflow: WorkflowDefinition = {
      metadata: { id: 'wf', name: 'WF', description: '', version: '1' },
      entryStep: 'gate',
      settings: { maxIterations: 5 },
      steps: [
        {
          id: 'gate',
          name: 'Gate',
          type: 'plugin',
          pluginType: 'gate',
          phase: 'build',
          config: { state: 'workdir is {{workdir}}' },
          transitions: [{ when: { type: 'always' }, goto: '$done' }],
        },
      ],
    }

    await executeWorkflow(workflow, makeOptions())
    const context = execute.mock.calls[0]![0]
    expect(context.config['state']).toBe('workdir is /tmp/test')
  })

  it('narrates the plugin step in the chat like a shell step does', async () => {
    setPluginWorkflowStepTypes([
      {
        pluginId: 'test-plugin',
        stepType: {
          id: 'gate',
          label: { en: 'Gate', fr: 'Porte' },
          parameters: [],
          execute: async (_ctx: PluginWorkflowStepContext) => ({ result: 'auto' }),
        },
      },
    ])

    const workflow: WorkflowDefinition = {
      metadata: { id: 'wf', name: 'WF', description: '', version: '1' },
      entryStep: 'gate',
      settings: { maxIterations: 5 },
      steps: [
        {
          id: 'gate',
          name: 'Laya gate',
          type: 'plugin',
          pluginType: 'gate',
          phase: 'build',
          transitions: [{ when: { type: 'always' }, goto: '$done' }],
        },
      ],
    }

    appendMock.mockClear()
    await executeWorkflow(workflow, makeOptions())

    const emitted = appendMock.mock.calls
      .map((call) => call[1] as { type: string; data?: { content?: string } })
      .filter((event) => event.type === 'message.start')
      .map((event) => event.data?.content ?? '')
      .join('\n')
    // Entry line names the step and its plugin type, completion line names the result.
    expect(emitted).toContain('Running plugin step **Laya gate**')
    expect(emitted).toContain('`gate`')
    expect(emitted).toContain('Laya gate** → `auto`')
  })

  it('maps a missing step type to a failed outcome instead of blocking', async () => {
    const workflow: WorkflowDefinition = {
      metadata: { id: 'wf', name: 'WF', description: '', version: '1' },
      entryStep: 'gate',
      settings: { maxIterations: 5 },
      steps: [
        {
          id: 'gate',
          name: 'Gate',
          type: 'plugin',
          pluginType: 'not_registered',
          phase: 'build',
          transitions: [
            { when: { type: 'step_result', result: 'failed' }, goto: 'failed' },
            { when: { type: 'always' }, goto: '$done' },
          ],
        },
        {
          id: 'failed',
          name: 'Failed',
          type: 'user',
          phase: 'verification',
          transitions: [{ when: { type: 'always' }, goto: '$done' }],
        },
      ],
    }

    const result = await executeWorkflow(workflow, makeOptions())
    expect(result.finalAction.type).toBe('WAITING')
    if (result.finalAction.type === 'WAITING') {
      expect(result.finalAction.stepId).toBe('failed')
    }
  })

  it('maps a throwing step handler to a failed outcome', async () => {
    setPluginWorkflowStepTypes([
      {
        pluginId: 'test-plugin',
        stepType: {
          id: 'boom',
          label: { en: 'Boom', fr: 'Boom' },
          parameters: [],
          execute: async () => {
            throw new Error('handler exploded')
          },
        },
      },
    ])

    const workflow: WorkflowDefinition = {
      metadata: { id: 'wf', name: 'WF', description: '', version: '1' },
      entryStep: 'gate',
      settings: { maxIterations: 5 },
      steps: [
        {
          id: 'gate',
          name: 'Boom',
          type: 'plugin',
          pluginType: 'boom',
          phase: 'build',
          transitions: [
            { when: { type: 'step_result', result: 'failed' }, goto: 'failed' },
            { when: { type: 'always' }, goto: '$done' },
          ],
        },
        {
          id: 'failed',
          name: 'Failed',
          type: 'user',
          phase: 'verification',
          transitions: [{ when: { type: 'always' }, goto: '$done' }],
        },
      ],
    }

    const result = await executeWorkflow(workflow, makeOptions())
    if (result.finalAction.type === 'WAITING') {
      expect(result.finalAction.stepId).toBe('failed')
    } else {
      throw new Error(`expected WAITING, got ${result.finalAction.type}`)
    }
  })
})
