/**
 * Workflow launch parameters — types, defaults and value coercion.
 *
 * Shared by the server (launch validation + template context) and the web
 * client (launch modal + workflow editor) so a parameter declared with a
 * `type` and a `defaultValue` behaves identically on both sides.
 *
 * Every value stays a string: template variables are textual substitutions,
 * and booleans/numbers are rendered as 'true'/'false' and their decimal form.
 */

import type { WorkflowParameter, WorkflowParameterType } from './types.js'

/** Supported parameter widgets, in the order they are offered in the editor. */
export const WORKFLOW_PARAMETER_TYPES: WorkflowParameterType[] = ['text', 'textarea', 'number', 'boolean', 'select']

/** Parameter type, defaulting to 'text' for legacy definitions. */
export function parameterType(param: WorkflowParameter): WorkflowParameterType {
  return param.type ?? 'text'
}

/**
 * Effective default value of a parameter, or undefined when it has none.
 * Selects fall back to their first option, matching the editor's behaviour.
 */
export function parameterDefault(param: WorkflowParameter): string | undefined {
  const type = parameterType(param)
  if (type === 'select') {
    const declared = param.defaultValue?.trim()
    if (declared) return declared
    return param.options?.[0]
  }
  if (type === 'boolean') {
    if (param.defaultValue === 'true' || param.defaultValue === 'false') return param.defaultValue
    return undefined
  }
  return param.defaultValue
}

/**
 * Coerce a user-supplied value into the shape its parameter type expects.
 * Returns undefined when the value is unusable (e.g. a number field holding
 * something that is not numeric), so callers can decide to fall back.
 */
export function coerceParameterValue(param: WorkflowParameter, raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined
  switch (parameterType(param)) {
    case 'number': {
      const trimmed = raw.trim()
      if (trimmed === '') return undefined
      const parsed = Number(trimmed)
      return Number.isFinite(parsed) ? String(parsed) : undefined
    }
    case 'boolean':
      return raw === 'true' || raw === 'false' ? raw : undefined
    case 'select':
      return param.options && !param.options.includes(raw) ? undefined : raw
    default:
      return raw
  }
}

/**
 * Merge declared defaults under the supplied values so `{{param}}` always
 * resolves to something sensible. Supplied values win; invalid values for
 * typed parameters are dropped in favour of the default.
 */
export function withParameterDefaults(
  parameters: WorkflowParameter[] | undefined,
  supplied: Record<string, string>,
): Record<string, string> {
  const result: Record<string, string> = { ...supplied }
  for (const param of parameters ?? []) {
    const raw = result[param.id]
    const value = (raw === undefined ? undefined : coerceParameterValue(param, raw)) ?? parameterDefault(param)
    if (value === undefined) delete result[param.id]
    else result[param.id] = value
  }
  return result
}

/** Whether a parameter is satisfied — required parameters need a non-empty value. */
export function isParameterSatisfied(param: WorkflowParameter, value: string | undefined): boolean {
  if (!param.required) return true
  return value !== undefined && value !== ''
}
