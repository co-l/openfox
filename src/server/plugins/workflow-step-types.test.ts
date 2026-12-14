import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDatabase, initDatabase } from '../db/index.js'
import { loadConfig } from '../config.js'
import { PluginHost } from './host.js'
import { setPluginTools } from '../tools/index.js'
import { findPluginWorkflowStepType, listPluginWorkflowStepTypes } from './workflow-step-types.js'
import { resolvePluginStepConfig, pluginStepVariables } from '../workflows/executor.js'
import type { TemplateContext } from '../workflows/template.js'

const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }

async function writePlugin(configDirectory: string, name: string, body: string): Promise<void> {
  const dir = join(configDirectory, 'plugins', name)
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify({ name, version: '1.0.0', openfox: { apiVersion: 2, entry: 'index.js' } }),
  )
  await writeFile(join(dir, 'index.js'), `export function register(registry) { ${body} }`)
}

function makeHost(configDirectory: string): PluginHost {
  return new PluginHost({
    configDirectory,
    mode: 'production',
    logger,
    cwd: join(configDirectory, 'none'),
  })
}

const EMPTY_TEMPLATE: TemplateContext = {
  workdir: '/tmp/work',
  reason: 'test',
  verifierFindings: '',
  previousStepOutput: 'prev',
  criteriaCount: 0,
  pendingCount: 0,
  criteriaList: '(none)',
  modifiedFiles: '',
  stepOutput: {},
  params: {},
}

describe('plugin workflow step types', () => {
  let configDirectory: string

  beforeEach(async () => {
    closeDatabase()
    const config = loadConfig()
    config.database.path = ':memory:'
    initDatabase(config)
    configDirectory = await mkdtemp(join(tmpdir(), 'openfox-plugin-wfstep-'))
    vi.clearAllMocks()
    setPluginTools([])
  })

  afterEach(async () => {
    await rm(configDirectory, { recursive: true, force: true })
    closeDatabase()
  })

  it('registers a step type and exposes it as a UI contribution', async () => {
    await writePlugin(
      configDirectory,
      'step-plugin',
      `registry.registerWorkflowStepType({
        id: 'guarded_gate',
        label: { en: 'Guarded gate', fr: 'Porte gardée' },
        color: '#123456',
        parameters: [{ key: 'mode', label: { en: 'Mode', fr: 'Mode' }, type: 'text', default: 'auto' }],
        execute: async (ctx) => ({ result: ctx.config.mode === 'review' ? 'review' : 'auto', output: { route: 'auto' } }),
      });`,
    )
    const host = makeHost(configDirectory)
    await host.start()

    const registered = listPluginWorkflowStepTypes()
    expect(registered).toHaveLength(1)
    expect(registered[0]!.pluginId).toBe('step-plugin')
    expect(findPluginWorkflowStepType('guarded_gate')?.stepType.label.en).toBe('Guarded gate')

    const contributions = host.getUiContributions()
    expect(contributions.workflowStepTypes).toHaveLength(1)
    expect(contributions.workflowStepTypes?.[0]).toMatchObject({
      id: 'guarded_gate',
      pluginId: 'step-plugin',
      color: '#123456',
    })

    expect(host.getContributions('step-plugin').workflowStepTypes).toBe(1)
  })

  it('runs a registered step type through the executor path', async () => {
    await writePlugin(
      configDirectory,
      'step-plugin',
      `registry.registerWorkflowStepType({
        id: 'guarded_gate',
        label: { en: 'Guarded gate', fr: 'Porte gardée' },
        parameters: [],
        execute: async (ctx) => ({ result: 'review', output: { seen: ctx.config['note'] ?? '' } }),
      });`,
    )
    const host = makeHost(configDirectory)
    await host.start()

    const entry = findPluginWorkflowStepType('guarded_gate')
    expect(entry).toBeDefined()
    const outcome = await entry!.stepType.execute({
      workflowId: 'wf',
      stepId: 'gate',
      sessionId: 's1',
      workdir: '/tmp/work',
      config: { note: 'hello' },
      variables: {},
    })
    expect(outcome.result).toBe('review')
    expect(outcome.output).toEqual({ seen: 'hello' })
  })

  it('returns failed when a step type is not registered', async () => {
    const host = makeHost(configDirectory)
    await host.start()
    expect(findPluginWorkflowStepType('missing_type')).toBeUndefined()
    expect(listPluginWorkflowStepTypes()).toEqual([])
  })

  it('resolves template variables inside plugin step config', () => {
    const context: TemplateContext = {
      ...EMPTY_TEMPLATE,
      previousStepOutput: 'prev',
      stepOutput: { stdout: 'prev', route: 'review' },
    }
    const resolved = resolvePluginStepConfig(
      { state: 'Previous: {{previousStepOutput}}', mode: 'review', retries: 3 },
      context,
    )
    expect(resolved['state']).toBe('Previous: prev')
    expect(resolved['mode']).toBe('review')
    expect(resolved['retries']).toBe(3)

    const variables = pluginStepVariables(context)
    expect(variables['previousStepOutput']).toBe('prev')
    expect(variables['stepOutput.route']).toBe('review')
    expect(variables['workdir']).toBe('/tmp/work')
  })
})

describe('plugin tool metadata propagation', () => {
  let configDirectory: string

  beforeEach(async () => {
    closeDatabase()
    const config = loadConfig()
    config.database.path = ':memory:'
    initDatabase(config)
    configDirectory = await mkdtemp(join(tmpdir(), 'openfox-plugin-meta-'))
    vi.clearAllMocks()
    setPluginTools([])
  })

  afterEach(async () => {
    await rm(configDirectory, { recursive: true, force: true })
    closeDatabase()
  })

  it('passes the session project id to a tool availability gate', async () => {
    const { createProject } = await import('../db/projects.js')
    const project = createProject('Scoped', configDirectory)

    // The expected project id is baked into the plugin, so the gate only opens
    // when the host forwarded the right one.
    await writePlugin(
      configDirectory,
      'scoped-gate-plugin',
      `registry.registerTool({
        name: 'scoped_gate_tool',
        description: 'Gate reads the project id',
        parameters: { type: 'object', properties: {} },
        available: (context) => context?.projectId === ${JSON.stringify(project.id)},
        execute: async () => ({ success: true, output: 'ran' }),
      });`,
    )
    const host = makeHost(configDirectory)
    await host.start()

    const { getToolRegistryForAgent } = await import('../tools/index.js')
    const { findAgentById, loadAllAgentsDefault } = await import('../agents/registry.js')
    const { createSession } = await import('../db/sessions.js')
    const agents = await loadAllAgentsDefault(configDirectory)
    const builder = findAgentById('builder', agents)!

    const session = createSession(project.id, configDirectory, 'Scoped session')

    // Visible for a session in that project...
    expect(getToolRegistryForAgent(builder, session.id).tools.some((t) => t.name === 'scoped_gate_tool')).toBe(true)
    // ...hidden with no session (no project to match).
    expect(getToolRegistryForAgent(builder).tools.some((t) => t.name === 'scoped_gate_tool')).toBe(false)
  })

  it('hides a plugin tool whose available() gate returns false', async () => {
    let enabled = true
    await writePlugin(
      configDirectory,
      'gated-plugin',
      `registry.registerTool({
        name: 'gated_tool',
        description: 'Gated',
        parameters: { type: 'object', properties: {} },
        available: () => globalThis.__GATED_ENABLED__ === true,
        execute: async () => ({ success: true, output: 'ran' }),
      });`,
    )
    ;(globalThis as Record<string, unknown>)['__GATED_ENABLED__'] = enabled
    const host = makeHost(configDirectory)
    await host.start()

    const { getToolRegistryForAgent } = await import('../tools/index.js')
    const { findAgentById, loadAllAgentsDefault } = await import('../agents/registry.js')
    const agents = await loadAllAgentsDefault(configDirectory)
    const builder = findAgentById('builder', agents)!

    const visible = getToolRegistryForAgent(builder)
    expect(visible.tools.some((t) => t.name === 'gated_tool')).toBe(true)
    expect(visible.definitions.some((d) => d.function.name === 'gated_tool')).toBe(true)

    enabled = false
    ;(globalThis as Record<string, unknown>)['__GATED_ENABLED__'] = false
    const hidden = getToolRegistryForAgent(builder)
    expect(hidden.tools.some((t) => t.name === 'gated_tool')).toBe(false)
    expect(hidden.definitions.some((d) => d.function.name === 'gated_tool')).toBe(false)

    const result = await hidden.execute('gated_tool', {}, { workdir: configDirectory, sessionId: 's1' } as never)
    expect(result.success).toBe(false)
    delete (globalThis as Record<string, unknown>)['__GATED_ENABLED__']
  })

  it('hides a tool whose availability gate throws instead of breaking the listing', async () => {
    await writePlugin(
      configDirectory,
      'throwing-gate-plugin',
      `registry.registerTool({
        name: 'throwing_gate_tool',
        description: 'Gate throws',
        parameters: { type: 'object', properties: {} },
        available: () => { throw new Error('gate exploded') },
        execute: async () => ({ success: true, output: 'ran' }),
      });`,
    )
    const host = makeHost(configDirectory)
    await host.start()

    const { getToolRegistryForAgent, createToolRegistry } = await import('../tools/index.js')
    const { findAgentById, loadAllAgentsDefault } = await import('../agents/registry.js')
    const agents = await loadAllAgentsDefault(configDirectory)
    const builder = findAgentById('builder', agents)!

    // A throwing gate must not blow up the listing: the tool is simply hidden.
    expect(() => getToolRegistryForAgent(builder)).not.toThrow()
    expect(getToolRegistryForAgent(builder).tools.some((t) => t.name === 'throwing_gate_tool')).toBe(false)
    expect(() => createToolRegistry()).not.toThrow()
    expect(createToolRegistry().tools.some((t) => t.name === 'throwing_gate_tool')).toBe(false)
  })

  it('lists a project-gated plugin tool with an annotation instead of dropping it', async () => {
    await writePlugin(
      configDirectory,
      'annotated-gate-plugin',
      `registry.registerTool({
        name: 'annotated_gate_tool',
        description: 'Needs a project',
        parameters: { type: 'object', properties: {} },
        available: (context) => Boolean(context?.projectId),
        execute: async () => ({ success: true, output: 'ran' }),
      });`,
    )
    const host = makeHost(configDirectory)
    await host.start()

    const { listPluginToolsWithAvailability, createToolRegistry } = await import('../tools/index.js')
    // Without a project the tool is not in the plain registry...
    expect(createToolRegistry().tools.some((t) => t.name === 'annotated_gate_tool')).toBe(false)
    // ...but the annotated listing still surfaces it for a picker.
    const annotated = listPluginToolsWithAvailability({})
    expect(annotated.some((entry) => entry.tool.name === 'annotated_gate_tool')).toBe(true)
  })

  it('forwards PluginToolResult.metadata to the server tool result', async () => {
    await writePlugin(
      configDirectory,
      'meta-plugin',
      `registry.registerTool({
        name: 'meta_tool',
        description: 'Returns metadata',
        parameters: { type: 'object', properties: {} },
        execute: async () => ({
          success: true,
          output: 'ok',
          metadata: { pluginMetadata: { title: 'Decision', fields: [{ label: 'Choice', value: 'billing' }] } },
        }),
      });`,
    )
    const host = makeHost(configDirectory)
    await host.start()

    const { getToolRegistryForAgent } = await import('../tools/index.js')
    const { findAgentById, loadAllAgentsDefault } = await import('../agents/registry.js')
    const agents = await loadAllAgentsDefault(configDirectory)
    const builder = findAgentById('builder', agents)!
    expect(builder).toBeDefined()
    const registry = getToolRegistryForAgent(builder)
    expect(registry.tools.some((t) => t.name === 'meta_tool')).toBe(true)

    const result = await registry.execute('meta_tool', {}, {
      workdir: configDirectory,
      sessionId: 's1',
    } as never)
    expect(result.success).toBe(true)
    expect(result.metadata).toEqual({
      pluginMetadata: { title: 'Decision', fields: [{ label: 'Choice', value: 'billing' }] },
    })
  })
})
