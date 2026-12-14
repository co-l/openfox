import type { ToolResult, StatsIdentity, DangerLevel } from '../../shared/types.js'
export type { ToolResult } from '../../shared/types.js'
import type { ServerMessage } from '../../shared/protocol.js'
import type { PluginToolAvailabilityContext } from '../../plugin/index.js'
import type { LLMToolDefinition } from '../llm/types.js'
import type { LspManagerInterface } from '../lsp/types.js'
import type { SessionManager } from '../session/manager.js'
import type { LLMClientWithModel } from '../llm/client.js'
import type { ProviderManager } from '../provider-manager.js'

export interface ToolContext {
  workdir: string
  sessionId: string
  projectId?: string
  sessionManager: SessionManager // Injected dependency (replaces singleton import)
  dangerLevel?: DangerLevel // When 'dangerous', bypass path confirmations
  nightMode?: boolean // Unattended session: blocking prompts auto-resolve (ask_user answered, confirmations resolved by danger level)
  isSubAgent?: boolean // When true, sub-agent path restrictions apply (deny outside workdir unless dangerous)
  signal?: AbortSignal | undefined // For cancelling long-running operations (e.g., shell commands)
  onProgress?: ((message: string) => void) | undefined
  onEvent?: ((event: ServerMessage) => void) | undefined // For sending events to client (e.g., path confirmation)
  lspManager?: LspManagerInterface | undefined // Optional LSP manager for file diagnostics
  llmClient?: LLMClientWithModel | undefined // For tools that need to spawn LLM calls (e.g., call_sub_agent)
  statsIdentity?: StatsIdentity | undefined // For tools that track metrics
  providerManager?: ProviderManager | undefined // For per-agent model override resolution
  permittedActions?: Record<string, string[]> | undefined // Map of tool name -> allowed actions (e.g., { criterion: ['pass', 'fail'] })
  toolCallId?: string // ID of the tool call being executed (for matching confirmations)
  agentTimeout?: number // User-configured max tool timeout from config.agent.toolTimeout
}

export interface Tool {
  name: string
  definition: LLMToolDefinition
  execute: (args: Record<string, unknown>, context: ToolContext) => Promise<ToolResult>
  permittedActions?: string[] // Actions this tool supports for granular permissions
  mcpServer?: string
  /** Runtime availability gate (plugin tools). Hides the tool when it returns false. */
  available?: (context: PluginToolAvailabilityContext) => boolean
}

export interface ToolRegistry {
  tools: Tool[]
  definitions: LLMToolDefinition[]
  execute: (name: string, args: Record<string, unknown>, context: ToolContext) => Promise<ToolResult>
}

// Output limits to prevent context overflow
export const OUTPUT_LIMITS = {
  read_file: {
    maxLines: 2000,
    maxBytes: 100_000,
    maxImageBytes: 2_097_152, // 2MB for images
    maxPdfPages: 50,
    maxPdfImages: 20,
    maxFileBytes: 20_971_520, // 20MB general file safety limit
  },
  run_command: {
    maxLines: 2000,
    maxBytes: 50_000,
  },
  glob: {
    maxResults: 500,
  },
  grep: {
    maxMatches: 200,
  },
  web_fetch: {
    maxBytes: 100_000,
  },
}
