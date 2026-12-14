import type { PluginAgentType } from '../../plugin/index.js'

export interface OwnedPluginAgentType {
  pluginId: string
  agentType: PluginAgentType
}

let agentTypes: OwnedPluginAgentType[] = []

export function setPluginAgentTypes(next: OwnedPluginAgentType[]): void {
  agentTypes = [...next]
}

export function listPluginAgentTypes(): OwnedPluginAgentType[] {
  return [...agentTypes]
}

export function clearPluginAgentTypes(): void {
  agentTypes = []
}

export function findPluginAgentType(id: string): OwnedPluginAgentType | undefined {
  return agentTypes.find((entry) => entry.agentType.id === id)
}

/** Provider ids a plugin agent type restricts the model picker to. */
export function findPluginAgentTypeProvider(id: string | undefined): string | undefined {
  if (!id) return undefined
  return findPluginAgentType(id)?.agentType.providerId
}
