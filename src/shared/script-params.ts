/**
 * Script launch parameters.
 *
 * A script's inputs are the `{{placeholder}}` occurrences in its command body.
 * They are declared implicitly (no extra file format to learn) and rendered with
 * the same modal and coercion rules as workflow parameters.
 *
 * Placeholders that the runtime supplies itself (`workdir`, dotted keys such as
 * `stepOutput.stdout`) are not user inputs and are excluded.
 */

import type { WorkflowParameter } from './types.js'
import { withParameterDefaults } from './workflow-params.js'

/** Template variables the script runtime resolves on its own — never asked to the user. */
const RUNTIME_PARAMETERS = new Set(['workdir', 'reason', 'stepOutput', 'params'])

/**
 * Extract the user-fillable input ids of a script command, in order of first
 * occurrence and deduplicated.
 */
export function scriptParamIds(command: string | undefined): string[] {
  if (!command) return []
  const seen = new Set<string>()
  const ids: string[] = []
  const regex = /\{\{([\w.-]+)\}\}/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(command)) !== null) {
    const raw = match[1]!
    if (RUNTIME_PARAMETERS.has(raw)) continue
    // Dotted names (stepOutput.stdout, stepOutput.lint.result) are workflow outputs.
    if (raw.includes('.')) continue
    if (seen.has(raw)) continue
    seen.add(raw)
    ids.push(raw)
  }
  return ids
}

/** Build the parameter list a launch modal renders: one required text field per input. */
export function scriptParameters(command: string | undefined): WorkflowParameter[] {
  return scriptParamIds(command).map((id, index) => ({ id, label: id, position: index, required: true }))
}

/**
 * Resolve the inputs a script declares.
 *
 * Declared `inputs` (with their type/default/options) always win. A script
 * without them falls back to the `{{placeholder}}` names found in its command,
 * all rendered as plain text fields.
 */
export function resolveScriptInputs(command: string | undefined, declared?: WorkflowParameter[]): WorkflowParameter[] {
  if (declared && declared.length > 0) {
    return [...declared].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  }
  return scriptParameters(command)
}

/**
 * Seed the launch form: declared defaults first, then nothing for inferred
 * text inputs (the user must type them).
 */
export function scriptInputDefaults(parameters: WorkflowParameter[]): Record<string, string> {
  return withParameterDefaults(parameters, {})
}

/**
 * Substitute `{{key}}` for the supplied values. Placeholders with no value are
 * left untouched so the failure is visible instead of silently blank.
 */
export function applyScriptParams(
  command: string,
  values: Record<string, string>,
  extra: Record<string, string> = {},
): string {
  let result = command
  for (const [key, value] of Object.entries({ ...extra, ...values })) {
    result = result.replaceAll(`{{${key}}}`, value)
  }
  return result
}
