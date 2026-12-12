/**
 * Script Registry
 *
 * Discovers, loads, and manages reusable shell scripts from a `scripts`
 * directory (global config dir) and `{projectDir}/.openfox/scripts`.
 * Scripts are stored as `.script.md` files: the frontmatter carries the
 * metadata, the body is the shell command.
 */

import { writeFile, mkdir, unlink } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import matter from 'gray-matter'
import { pathExists, loadItemsFromDir, saveItemToDir, deleteItemFromDir } from '../shared/item-loader.js'
import type { ScriptDefinition } from './types.js'

const __bundleDir = dirname(fileURLToPath(import.meta.url))
const DEFAULTS_DIR = join(__bundleDir, 'defaults')
const DEFAULTS_DIR_ALT = join(__bundleDir, 'script-defaults')
export const SCRIPT_EXTENSION = '.script.md'

export function getScriptsDir(configDir: string): string {
  return join(configDir, 'scripts')
}

export function getProjectScriptsDir(projectDir: string): string {
  return join(projectDir, '.openfox', 'scripts')
}

type LoadedItem = { metadata: ScriptDefinition['metadata']; prompt: string }

function toScripts(items: LoadedItem[]): ScriptDefinition[] {
  return items.map((item) => ({ metadata: item.metadata, command: item.prompt }))
}

async function loadScriptsFromDir(dir: string): Promise<ScriptDefinition[]> {
  return toScripts(await loadItemsFromDir<LoadedItem>(dir, { extension: SCRIPT_EXTENSION, logName: 'script' }))
}

export async function loadDefaultScripts(): Promise<ScriptDefinition[]> {
  const defaults = await loadScriptsFromDir(DEFAULTS_DIR)
  if (defaults.length) return defaults
  return loadScriptsFromDir(DEFAULTS_DIR_ALT)
}

export async function loadUserScripts(configDir: string): Promise<ScriptDefinition[]> {
  return loadScriptsFromDir(getScriptsDir(configDir))
}

export async function loadProjectScripts(projectDir: string): Promise<ScriptDefinition[]> {
  return loadScriptsFromDir(getProjectScriptsDir(projectDir))
}

export async function loadAllScripts(configDir: string, projectDir?: string): Promise<ScriptDefinition[]> {
  const [defaultScripts, userScripts] = await Promise.all([loadDefaultScripts(), loadUserScripts(configDir)])
  const scriptMap = new Map<string, ScriptDefinition>()
  for (const script of defaultScripts) scriptMap.set(script.metadata.id, script)
  for (const script of userScripts) scriptMap.set(script.metadata.id, script)
  if (projectDir) {
    for (const script of await loadProjectScripts(projectDir)) {
      scriptMap.set(script.metadata.id, script)
    }
  }
  return Array.from(scriptMap.values())
}

export function findScriptById(scriptId: string, scripts: ScriptDefinition[]): ScriptDefinition | undefined {
  return scripts.find((s) => s.metadata.id === scriptId)
}

export async function scriptExists(configDir: string, scriptId: string, projectDir?: string): Promise<boolean> {
  if (await pathExists(join(getScriptsDir(configDir), `${scriptId}${SCRIPT_EXTENSION}`))) return true
  if (projectDir && (await pathExists(join(getProjectScriptsDir(projectDir), `${scriptId}${SCRIPT_EXTENSION}`))))
    return true
  return false
}

export async function saveScript(configDir: string, script: ScriptDefinition): Promise<void> {
  const scriptsDir = getScriptsDir(configDir)
  if (!(await pathExists(scriptsDir))) {
    await mkdir(scriptsDir, { recursive: true })
  }
  await writeFile(join(scriptsDir, `${script.metadata.id}${SCRIPT_EXTENSION}`), serializeScript(script), 'utf-8')
}

export async function saveScriptToProject(projectDir: string, script: ScriptDefinition): Promise<void> {
  await saveItemToDir(getProjectScriptsDir(projectDir), script, SCRIPT_EXTENSION, serializeScript)
}

export async function deleteProjectScript(
  projectDir: string,
  scriptId: string,
): Promise<{ success: boolean; reason?: string }> {
  return deleteItemFromDir(getProjectScriptsDir(projectDir), scriptId, SCRIPT_EXTENSION)
}

export async function deleteScript(
  configDir: string,
  scriptId: string,
): Promise<{ success: boolean; reason?: string }> {
  const filePath = join(getScriptsDir(configDir), `${scriptId}${SCRIPT_EXTENSION}`)
  if (!(await pathExists(filePath))) {
    return { success: false }
  }
  try {
    await unlink(filePath)
    return { success: true }
  } catch {
    return { success: false, reason: 'Failed to delete script' }
  }
}

function serializeScript(script: ScriptDefinition): string {
  const { id, ...rest } = script.metadata
  const known: Record<string, unknown> = { id, ...rest }
  const cleaned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(known)) {
    if (value !== undefined) cleaned[key] = value
  }
  return matter.stringify(script.command, cleaned)
}
