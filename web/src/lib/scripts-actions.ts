import { authFetch } from './api'
import { saveEntity, duplicateEntity } from './entity-mutations'
import { scriptsResource, scriptResource, scopedUrl } from './resources'
import type { WorkflowParameter } from '@shared/types.js'

export interface ScriptInfo {
  id: string
  name: string
  description?: string
  /** Timeout in milliseconds applied when the script is launched. */
  timeout?: number
  /**
   * Inputs the launch modal renders. Declared inputs (typed, with defaults and
   * options) when the script declares them; otherwise inferred text fields
   * from the command's `{{placeholders}}`.
   */
  inputs?: WorkflowParameter[]
}

export interface ScriptFull {
  metadata: ScriptInfo
  command: string
}

export interface ScriptRunResult {
  exitCode: number
  stdout: string
  stderr: string
  success: boolean
}

export async function createScript(
  script: ScriptFull,
  destination?: 'project' | 'user',
  workdir?: string,
): Promise<{ success: boolean; error?: string }> {
  const result = await saveEntity('POST', scopedUrl('/api/scripts', workdir), {
    ...script,
    destination,
  } as unknown as Record<string, unknown>)
  if (result.success) await scriptsResource.refresh(workdir)
  return result
}

export async function updateScript(
  id: string,
  script: Partial<ScriptFull>,
  workdir?: string,
): Promise<{ success: boolean; error?: string }> {
  const result = await saveEntity(
    'PUT',
    scopedUrl(`/api/scripts/${id}`, workdir),
    script as unknown as Record<string, unknown>,
  )
  if (result.success) {
    await scriptsResource.refresh(workdir)
    scriptResource.invalidate(id, workdir)
  }
  return result
}

export async function deleteScript(scriptId: string, workdir?: string): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await authFetch(scopedUrl(`/api/scripts/${scriptId}`, workdir), { method: 'DELETE' })
    const data = await res.json()
    if (res.ok) {
      await scriptsResource.refresh(workdir)
      scriptResource.invalidate(scriptId, workdir)
      return { success: true }
    }
    return { success: false, error: data.error ?? 'Failed to delete script' }
  } catch {
    return { success: false, error: 'Network error' }
  }
}

export async function duplicateScript(
  scriptId: string,
  destination?: 'project' | 'user',
  workdir?: string,
): Promise<{ success: boolean; error?: string }> {
  return duplicateEntity(
    scopedUrl(`/api/scripts/${scriptId}/duplicate`, workdir),
    async () => {
      await scriptsResource.refresh(workdir)
    },
    destination,
  )
}

/** Run a stored script in the given workdir (no LLM involved). */
export async function runScript(
  scriptId: string,
  workdir?: string,
  params?: Record<string, string>,
  sessionId?: string,
): Promise<ScriptRunResult | null> {
  const res = await authFetch(scopedUrl(`/api/scripts/${scriptId}/run`, workdir), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ params: params ?? {}, ...(sessionId ? { sessionId } : {}) }),
  })
  if (!res.ok) return null
  return (await res.json()) as ScriptRunResult
}
