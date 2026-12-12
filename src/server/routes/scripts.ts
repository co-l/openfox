import { Router } from 'express'
import {
  loadDefaultScripts,
  loadUserScripts,
  loadProjectScripts,
  loadAllScripts,
  findScriptById,
  saveScript,
  saveScriptToProject,
  deleteScript,
  deleteProjectScript,
  scriptExists,
  SCRIPT_EXTENSION,
} from '../scripts/registry.js'
import type { ScriptDefinition } from '../scripts/types.js'
import { createCrudRoutes, resolveProjectDir, type CrudRouteConfig } from './crud-helpers.js'
import { executeShellCommand } from '../workflows/shell.js'
import { applyScriptParams, resolveScriptInputs } from '../../shared/script-params.js'
import { runScriptInSession } from '../scripts/run.js'
import type { SessionManager } from '../session/index.js'
import { serverT } from '../i18n.js'

const config: CrudRouteConfig<ScriptDefinition> = {
  dirName: 'scripts',
  ext: SCRIPT_EXTENSION,
  loadDefaults: loadDefaultScripts,
  loadUser: loadUserScripts,
  loadProject: loadProjectScripts,
  loadAll: loadAllScripts,
  findById: findScriptById,
  save: saveScript,
  saveToProject: saveScriptToProject,
  delete: deleteScript,
  deleteProject: deleteProjectScript,
  exists: scriptExists,
  isDefault: async () => false,
  validateCreate: (body) => {
    const meta = body['metadata'] as Record<string, unknown> | undefined
    if (!meta?.['name'] || !body['command']) {
      return serverT({
        en: 'Missing required fields: metadata.name, command',
        fr: 'Champs requis manquants : metadata.name, command',
      })
    }
    return null
  },
  mapToResponse: (s) =>
    ({
      ...s.metadata,
      // Typed inputs the launch modal renders; inferred from the command when
      // the script declares none.
      inputs: resolveScriptInputs(s.command, s.metadata.inputs),
    }) as unknown as { [key: string]: unknown },
}

export function createScriptRoutes(configDir: string, projectDir?: string, sessionManager?: SessionManager): Router {
  const router = createCrudRoutes<ScriptDefinition>(config, configDir, projectDir)

  router.post('/:id/run', async (req, res) => {
    const { id } = req.params
    const effectiveProjectDir = resolveProjectDir(req, projectDir)
    const workdir = typeof req.query['workdir'] === 'string' ? req.query['workdir'] : effectiveProjectDir
    if (!workdir) {
      return res.status(400).json({ error: serverT({ en: 'No workdir provided', fr: 'Aucun workdir fourni' }) })
    }
    const script = findScriptById(id, await loadAllScripts(configDir, effectiveProjectDir))
    if (!script) {
      return res.status(404).json({ error: serverT({ en: 'Script not found', fr: 'Script introuvable' }) })
    }
    const body = (req.body ?? {}) as { params?: Record<string, unknown>; sessionId?: unknown }
    const params: Record<string, string> = {}
    for (const [key, value] of Object.entries(body.params ?? {})) {
      if (typeof value === 'string') params[key] = value
    }
    const command = applyScriptParams(script.command, params, { workdir })

    // With a session, the run is echoed into the conversation like a workflow
    // shell step — the user sees the command and its output in the chat feed.
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : undefined
    if (sessionId && sessionManager?.getSession(sessionId)) {
      const result = await runScriptInSession({ sessionManager, sessionId, script, command, params })
      return res.json(result)
    }

    res.json(await executeShellCommand(command, workdir, script.metadata.timeout ?? 60_000))
  })

  return router
}
