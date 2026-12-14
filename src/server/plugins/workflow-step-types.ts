import type { PluginWorkflowStepType } from '../../plugin/index.js'

export interface OwnedPluginWorkflowStepType {
  pluginId: string
  stepType: PluginWorkflowStepType
}

let stepTypes: OwnedPluginWorkflowStepType[] = []

export function setPluginWorkflowStepTypes(next: OwnedPluginWorkflowStepType[]): void {
  stepTypes = [...next]
}

export function listPluginWorkflowStepTypes(): OwnedPluginWorkflowStepType[] {
  return [...stepTypes]
}

export function clearPluginWorkflowStepTypes(): void {
  stepTypes = []
}

export function findPluginWorkflowStepType(id: string): OwnedPluginWorkflowStepType | undefined {
  return stepTypes.find((entry) => entry.stepType.id === id)
}
