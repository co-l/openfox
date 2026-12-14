import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, mkdir, access, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Mode } from './main.js'
import { getGlobalConfigPath } from './paths.js'
import type { Provider, ModelConfig } from '../shared/types.js'

export async function configFileExists(mode: Mode): Promise<boolean> {
  const configPath = getGlobalConfigPath(mode)
  try {
    await access(configPath)
    return true
  } catch {
    return false
  }
}

// ============================================================================
// Schema Definitions
// ============================================================================

const backendSchema = z.enum([
  'vllm',
  'sglang',
  'ollama',
  'llamacpp',
  'lmstudio',
  'unsloth',
  'openai',
  'anthropic',
  'opencode-go',
  // Transport-only decision engine contributed by a plugin (e.g. Laya). Must
  // stay in sync with `LlmBackend`, or a provider carrying it fails validation
  // and the whole config silently falls back to empty.
  'laya',
  'unknown',
])

const modelConfigSchema = z
  .object({
    id: z.string(),
    contextWindow: z.number().default(128000),
    source: z.enum(['backend', 'user', 'default']).default('backend'),
    temperature: z.number().optional(),
    topP: z.number().optional(),
    topK: z.number().optional(),
    maxTokens: z.number().optional(),
    compactionThreshold: z.number().min(0).max(0.95).optional(),
  })
  .passthrough() as z.ZodType<ModelConfig>

const providerSchema = z
  .object({
    id: z.string(),
    preset: z.string().optional(),
    name: z.string().optional(),
    url: z.string().optional(),
    backend: backendSchema.optional(),
    apiKey: z.string().optional(),
    models: z.array(modelConfigSchema).optional(),
    isActive: z.boolean().optional(),
    createdAt: z.string().optional(),
    isLocal: z.boolean().optional(),
    thinkingField: z.string().optional(),
    sendReasoningInMessages: z.boolean().optional(),
    authAdapter: z.string().optional(),
    transportAdapter: z.string().optional(),
    credentialRef: z.string().optional(),
    logo: z.string().optional(),
    icon: z.string().optional(),
  })
  .transform((provider): Provider => ({
    id: provider.id,
    ...(provider.preset ? { preset: provider.preset } : {}),
    name: provider.name ?? provider.id,
    url: provider.url ?? '',
    backend: provider.backend ?? 'unknown',
    ...(provider.apiKey ? { apiKey: provider.apiKey } : {}),
    models: provider.models ?? [],
    isActive: provider.isActive ?? false,
    createdAt: provider.createdAt ?? new Date().toISOString(),
    ...(provider.isLocal !== undefined ? { isLocal: provider.isLocal } : {}),
    ...(provider.thinkingField ? { thinkingField: provider.thinkingField } : {}),
    ...(provider.sendReasoningInMessages !== undefined
      ? { sendReasoningInMessages: provider.sendReasoningInMessages }
      : {}),
    ...(provider.authAdapter ? { authAdapter: provider.authAdapter } : {}),
    ...(provider.transportAdapter ? { transportAdapter: provider.transportAdapter } : {}),
    ...(provider.credentialRef ? { credentialRef: provider.credentialRef } : {}),
    ...(provider.logo ? { logo: provider.logo } : {}),
    ...(provider.icon ? { icon: provider.icon } : {}),
  }))

const serverSchema = z.object({
  port: z.number().default(10369),
  host: z.string().default('127.0.0.1'),
  openBrowser: z.boolean().default(true),
})

const loggingSchema = z.object({
  level: z.enum(['debug', 'info', 'warn', 'error']).default('error'),
})

const databaseSchema = z.object({
  path: z.string().default(''),
})

const workspaceSchema = z.object({
  workdir: z.string().default(process.cwd()),
  autoGitInit: z.boolean().optional(),
})

const visionFallbackSchema = z.object({
  enabled: z.boolean().default(false),
  url: z.string().default('http://localhost:11434'),
  model: z.string().default('qwen3.5:0.8b'),
  timeout: z.number().default(120),
  backend: z.enum(['ollama', 'openai']).default('ollama'),
  providerModelRef: z.string().optional(),
  apiKey: z.string().optional(),
})

const cachedToolSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  inputSchema: z.record(z.string(), z.unknown()),
  estimatedTokens: z.number(),
})

const mcpServerSchema = z.object({
  transport: z.enum(['stdio', 'http']).default('stdio'),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  url: z.string().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  oauth: z.boolean().optional(),
  disabledTools: z.array(z.string()).optional(),
  cachedTools: z.array(cachedToolSchema).optional(),
  timeout: z.number().positive().optional(),
  disabled: z.boolean().optional(),
})

const llmConfigSchema = z.object({
  timeout: z.number().optional(),
  idleTimeout: z.number().optional(),
})

const defaultVisionFallback: z.output<typeof visionFallbackSchema> = {
  enabled: false,
  url: 'http://localhost:11434',
  model: 'qwen3.5:0.8b',
  timeout: 120,
  backend: 'ollama',
}

// New config schema with providers array
const configSchema = z
  .object({
    providers: z.array(providerSchema).default([]),
    mcpServers: z.record(z.string(), mcpServerSchema).optional(),
    defaultModelSelection: z.string().optional(),
    activeProviderId: z.string().optional(),
    activeWorkflowId: z.string().optional(),
    server: serverSchema.default({ port: 10369, host: '127.0.0.1', openBrowser: true }),
    logging: loggingSchema.default({ level: 'error' as const }),
    database: databaseSchema.default({ path: '' }),
    workspace: workspaceSchema.default(() => ({ workdir: process.cwd() })),
    llm: llmConfigSchema.optional(),
    visionFallback: visionFallbackSchema.optional(),
    disableAutoSessionTitle: z.boolean().optional(),
    defaultAgent: z.string().optional(),
  })
  .transform((data) => ({
    providers: data.providers ?? [],
    mcpServers: data.mcpServers,
    defaultModelSelection: data.defaultModelSelection,
    activeProviderId: data.activeProviderId,
    activeWorkflowId: data.activeWorkflowId,
    server: data.server ?? { port: 10369, host: '127.0.0.1', openBrowser: true },
    logging: data.logging ?? { level: 'error' },
    database: data.database ?? { path: '' },
    workspace: data.workspace ?? { workdir: process.cwd() },
    llm: data.llm,
    visionFallback: data.visionFallback ?? defaultVisionFallback,
    ...(data.disableAutoSessionTitle !== undefined ? { disableAutoSessionTitle: data.disableAutoSessionTitle } : {}),
    ...(data.defaultAgent !== undefined ? { defaultAgent: data.defaultAgent } : {}),
  }))

// ============================================================================
// Types
// ============================================================================

export function getVisionFallback(config: GlobalConfig) {
  return config.visionFallback ?? getDefaultVisionFallback()
}

export type GlobalConfig = z.infer<typeof configSchema>

// ============================================================================
// Load / Save
// ============================================================================

export async function loadGlobalConfig(mode: Mode, configPathOverride?: string): Promise<GlobalConfig> {
  const configPath = configPathOverride ?? getGlobalConfigPath(mode)

  let content: string
  try {
    content = await readFile(configPath, 'utf-8')
  } catch {
    // No config file yet — a first run, not an error.
    return configSchema.parse({})
  }

  // A file that exists but no longer matches the schema must NOT degrade into
  // an empty config: the next save would write that emptiness back and wipe
  // every provider and MCP server. Surface it loudly instead.
  try {
    return configSchema.parse(JSON.parse(content))
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(
      `Invalid OpenFox config at ${configPath}: ${detail}. ` +
        'Fix or restore the file — refusing to load an empty config over it.',
    )
  }
}

export function getDefaultVisionFallback() {
  return {
    enabled: false,
    url: 'http://localhost:11434',
    model: 'qwen3.5:0.8b',
    timeout: 120,
    backend: 'ollama' as const,
  }
}

export function resolveVisionFallback(
  config: GlobalConfig,
): { baseUrl: string; model: string; timeout: number; backend: 'ollama' | 'openai'; apiKey?: string } | undefined {
  const fallback = config.visionFallback
  if (!fallback?.enabled) return undefined

  if (fallback.providerModelRef) {
    const slashIndex = fallback.providerModelRef.indexOf('/')
    if (slashIndex !== -1) {
      const providerId = fallback.providerModelRef.substring(0, slashIndex)
      const modelId = fallback.providerModelRef.substring(slashIndex + 1)
      const provider = config.providers?.find((p) => p.id === providerId)

      if (provider) {
        const exactModel = provider.models?.find((m) => m.id === modelId)
        const model = exactModel?.supportsVision ? exactModel : provider.models?.find((m) => m.supportsVision)

        if (model?.supportsVision) {
          const backend: 'ollama' | 'openai' = provider.backend === 'ollama' ? 'ollama' : 'openai'
          return {
            baseUrl: provider.url || fallback.url || 'http://localhost:11434',
            model: model.id,
            timeout: (fallback.timeout ?? 120) * 1000,
            backend,
            ...(provider.apiKey ? { apiKey: provider.apiKey } : {}),
          }
        }
      }
    }
  }

  if (fallback.url && fallback.model) {
    return {
      baseUrl: fallback.url,
      model: fallback.model,
      timeout: (fallback.timeout ?? 120) * 1000,
      backend: fallback.backend ?? 'ollama',
      ...(fallback.apiKey ? { apiKey: fallback.apiKey } : {}),
    }
  }

  return undefined
}

/** Monotonic counter so two saves in the same millisecond never target the same temp path. */
let writeSequence = 0

/**
 * Write a file so a concurrent reader either sees the previous document or the new one, never a
 * truncated mix.
 *
 * `writeFile` truncates then streams, which is exactly the window that produced a JSON file with two
 * concatenated documents when two OpenFox processes wrote the config at the same time. Writing to a
 * sibling temp file and renaming is atomic on POSIX: the name is swapped in one step.
 */
async function writeFileAtomically(path: string, content: string): Promise<void> {
  const tempPath = `${path}.${process.pid}.${writeSequence++}.tmp`
  try {
    await writeFile(tempPath, content)
    await rename(tempPath, path)
  } catch (error) {
    await rm(tempPath, { force: true })
    throw error
  }
}

export async function saveGlobalConfig(
  mode: Mode,
  config: Partial<GlobalConfig>,
  configPathOverride?: string,
): Promise<void> {
  const configPath = configPathOverride ?? getGlobalConfigPath(mode)
  const fullConfig: GlobalConfig = {
    providers: config.providers ?? [],
    mcpServers: config.mcpServers,
    defaultModelSelection: config.defaultModelSelection,
    activeProviderId: config.activeProviderId,
    activeWorkflowId: config.activeWorkflowId,
    server: config.server ?? { port: 10369, host: '127.0.0.1', openBrowser: true },
    logging: config.logging ?? { level: 'error' },
    database: config.database ?? { path: '' },
    workspace: config.workspace ?? { workdir: process.cwd() },
    llm: config.llm,
    visionFallback: config.visionFallback ?? defaultVisionFallback,
    ...(config.disableAutoSessionTitle !== undefined
      ? { disableAutoSessionTitle: config.disableAutoSessionTitle }
      : {}),
    ...(config.defaultAgent !== undefined ? { defaultAgent: config.defaultAgent } : {}),
  }
  await mkdir(dirname(configPath), { recursive: true })
  await writeFileAtomically(configPath, JSON.stringify(fullConfig, null, 2))
}

// ============================================================================
// Provider Helpers
// ============================================================================

export function getActiveProvider(config: Partial<GlobalConfig>): Provider | undefined {
  // Use defaultModelSelection if available
  if (config.defaultModelSelection) {
    const slashIndex = config.defaultModelSelection.indexOf('/')
    const providerId =
      slashIndex === -1 ? config.defaultModelSelection : config.defaultModelSelection.substring(0, slashIndex)
    return config.providers?.find((p) => p.id === providerId)
  }
  // Fallback to activeProviderId for backwards compatibility
  if (!config.activeProviderId) return undefined
  return config.providers?.find((p) => p.id === config.activeProviderId)
}

export function getDefaultModel(config: Partial<GlobalConfig>): string | undefined {
  if (!config.defaultModelSelection) return undefined
  const slashIndex = config.defaultModelSelection.indexOf('/')
  return slashIndex === -1 ? 'auto' : config.defaultModelSelection.substring(slashIndex + 1)
}

export function setDefaultModelSelection(
  config: Partial<GlobalConfig>,
  providerId: string,
  model: string,
): GlobalConfig {
  const defaultModelSelection = `${providerId}/${model}`
  return {
    providers: config.providers?.map((p) => ({ ...p, isActive: p.id === providerId })) ?? [],
    mcpServers: config.mcpServers,
    defaultModelSelection,
    activeProviderId: providerId,
    activeWorkflowId: config.activeWorkflowId,
    server: config.server ?? { port: 10369, host: '127.0.0.1', openBrowser: true },
    logging: config.logging ?? { level: 'error' },
    database: config.database ?? { path: '' },
    workspace: config.workspace ?? { workdir: process.cwd() },
    llm: config.llm,
    visionFallback: config.visionFallback ?? defaultVisionFallback,
    ...(config.defaultAgent !== undefined ? { defaultAgent: config.defaultAgent } : {}),
  }
}

export function addProvider(config: Partial<GlobalConfig>, provider: Omit<Provider, 'id' | 'createdAt'>): GlobalConfig {
  const newProvider: Provider = {
    ...provider,
    id: randomUUID(),
    createdAt: new Date().toISOString(),
  }

  // If this is the first provider or marked active, update defaultModelSelection
  const shouldActivate = provider.isActive || (config.providers?.length ?? 0) === 0

  return {
    providers: [
      ...(config.providers ?? []).map((p) => (shouldActivate ? { ...p, isActive: false } : p)),
      { ...newProvider, isActive: shouldActivate },
    ],
    mcpServers: config.mcpServers,
    defaultModelSelection:
      shouldActivate && !config.defaultModelSelection
        ? `${newProvider.id}/${newProvider.models?.find((m) => m.selected)?.id ?? newProvider.models?.[0]?.id ?? 'auto'}`
        : config.defaultModelSelection,
    activeProviderId: shouldActivate ? newProvider.id : config.activeProviderId,
    activeWorkflowId: config.activeWorkflowId,
    server: config.server ?? { port: 10369, host: '127.0.0.1', openBrowser: true },
    logging: config.logging ?? { level: 'error' },
    database: config.database ?? { path: '' },
    workspace: config.workspace ?? { workdir: process.cwd() },
    llm: config.llm,
    visionFallback: config.visionFallback ?? defaultVisionFallback,
    ...(config.defaultAgent !== undefined ? { defaultAgent: config.defaultAgent } : {}),
  }
}

export function updateProvider(
  config: GlobalConfig,
  providerId: string,
  updates: Partial<Omit<Provider, 'id' | 'createdAt'>>,
): GlobalConfig {
  return {
    ...config,
    providers: config.providers.map((p) => (p.id === providerId ? { ...p, ...updates } : p)),
  }
}

export function removeProvider(config: Partial<GlobalConfig>, providerId: string): GlobalConfig {
  const currentProviders = config.providers ?? []
  const filtered = currentProviders.filter((p) => p.id !== providerId)

  // Check if we're removing the default model selection's provider
  let newDefaultModelSelection = config.defaultModelSelection
  if (config.defaultModelSelection) {
    const slashIndex = config.defaultModelSelection.indexOf('/')
    const selectedProviderId =
      slashIndex === -1 ? config.defaultModelSelection : config.defaultModelSelection.substring(0, slashIndex)
    if (selectedProviderId === providerId) {
      // Reset to first available provider with its first model
      const firstModelId = filtered[0]?.models?.[0]?.id ?? 'auto'
      newDefaultModelSelection = filtered.length > 0 ? `${filtered[0]!.id}/${firstModelId}` : undefined
    }
  }

  const wasActive = config.activeProviderId === providerId

  // If we removed the active provider, activate the first remaining one
  const newActiveId =
    wasActive && filtered.length > 0 ? filtered[0]!.id : wasActive ? undefined : config.activeProviderId

  return {
    providers: filtered.map((p) => ({ ...p, isActive: p.id === newActiveId })),
    mcpServers: config.mcpServers,
    activeProviderId: newActiveId,
    defaultModelSelection: newDefaultModelSelection,
    activeWorkflowId: config.activeWorkflowId,
    server: config.server ?? { port: 10369, host: '127.0.0.1', openBrowser: true },
    logging: config.logging ?? { level: 'error' },
    database: config.database ?? { path: '' },
    workspace: config.workspace ?? { workdir: process.cwd() },
    llm: config.llm,
    visionFallback: config.visionFallback ?? defaultVisionFallback,
    ...(config.defaultAgent !== undefined ? { defaultAgent: config.defaultAgent } : {}),
  }
}

export function reorderProviders(config: GlobalConfig, orderedIds: string[]): GlobalConfig {
  const currentProviders = config.providers ?? []
  const currentIds = currentProviders.map((p) => p.id)
  const orderedSet = new Set(orderedIds)

  const isPermutation =
    orderedSet.size === orderedIds.length &&
    orderedIds.length === currentIds.length &&
    orderedIds.every((id) => currentIds.includes(id))

  if (!isPermutation) {
    throw new Error('orderedIds must be a permutation of the current provider ids')
  }

  const idToProvider = new Map(currentProviders.map((p) => [p.id, p]))
  return {
    ...config,
    providers: orderedIds.map((id) => idToProvider.get(id)!),
  }
}

export function activateProvider(config: Partial<GlobalConfig>, providerId: string): GlobalConfig {
  const provider = config.providers?.find((p) => p.id === providerId)
  if (!provider) {
    return {
      providers: config.providers ?? [],
      mcpServers: config.mcpServers,
      defaultModelSelection: config.defaultModelSelection,
      activeProviderId: config.activeProviderId,
      activeWorkflowId: config.activeWorkflowId,
      server: config.server ?? { port: 10369, host: '127.0.0.1', openBrowser: true },
      logging: config.logging ?? { level: 'error' },
      database: config.database ?? { path: '' },
      workspace: config.workspace ?? { workdir: process.cwd() },
      llm: config.llm,
      visionFallback: config.visionFallback ?? defaultVisionFallback,
    }
  }

  return {
    providers: (config.providers ?? []).map((p) => ({ ...p, isActive: p.id === providerId })),
    mcpServers: config.mcpServers,
    defaultModelSelection: config.defaultModelSelection,
    activeProviderId: providerId,
    activeWorkflowId: config.activeWorkflowId,
    server: config.server ?? { port: 10369, host: '127.0.0.1', openBrowser: true },
    logging: config.logging ?? { level: 'error' },
    database: config.database ?? { path: '' },
    workspace: config.workspace ?? { workdir: process.cwd() },
    llm: config.llm,
    visionFallback: config.visionFallback ?? defaultVisionFallback,
    ...(config.defaultAgent !== undefined ? { defaultAgent: config.defaultAgent } : {}),
  }
}
