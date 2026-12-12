/**
 * Script System Types
 *
 * A script is a reusable shell command stored on disk (global config or
 * project `.openfox/scripts/`) that can be launched from the Scripts panel or
 * referenced by a workflow `shell` step, without any LLM involvement.
 */

import type { WorkflowParameter } from '../../shared/types.js'

export interface ScriptMetadata {
  id: string
  name: string
  description?: string
  /** Timeout in milliseconds applied when the script is launched (default 60000). */
  timeout?: number
  /**
   * Declared launch inputs. When present they win over the `{{placeholder}}`
   * names inferred from the command, so a script can offer typed widgets
   * (select / boolean / textarea / number) with defaults and options.
   */
  inputs?: WorkflowParameter[]
}

export interface ScriptDefinition {
  metadata: ScriptMetadata
  /** The shell command to run. Supports template variables when used in a workflow. */
  command: string
}
