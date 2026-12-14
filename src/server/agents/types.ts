/**
 * Agent System Types
 */

export interface AgentMetadata {
  id: string
  name: string
  description: string
  subagent: boolean
  allowedTools: string[]
  color?: string
  results?: string[]
  /**
   * Agent type. Omitted for the built-in chat agents; a plugin-contributed id
   * (see `registerAgentType`) marks an agent backed by that plugin's engine.
   */
  type?: string
  /** Values for the agent type's `configFields`, sent to the plugin transport. */
  config?: Record<string, string | number | boolean>
}

export interface AgentDefinition {
  metadata: AgentMetadata
  prompt: string
}
