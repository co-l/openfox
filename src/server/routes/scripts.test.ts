import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import express from 'express'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

vi.mock('../workflows/shell.js', () => ({
  executeShellCommand: vi.fn(async () => ({ stdout: 'ok\n', stderr: '', exitCode: 0, success: true })),
}))

import { createScriptRoutes } from './scripts.js'
import { saveScript, saveScriptToProject, loadUserScripts } from '../scripts/registry.js'
import { executeShellCommand } from '../workflows/shell.js'

describe('script routes', () => {
  let rootDir: string
  let configDir: string
  let projectDir: string
  let server: ReturnType<express.Express['listen']>
  let baseUrl: string

  beforeEach(async () => {
    vi.clearAllMocks()
    rootDir = await mkdtemp(join(tmpdir(), 'openfox-script-routes-'))
    configDir = join(rootDir, 'config')
    projectDir = join(rootDir, 'project')
    const app = express()
    app.use(express.json({ limit: '10mb' }))
    app.use('/api/scripts', createScriptRoutes(configDir, projectDir))
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://localhost:${(server.address() as { port: number }).port}`
        resolve()
      })
    })
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(rootDir, { recursive: true, force: true })
  })

  it('lists user and project scripts separately', async () => {
    await saveScript(configDir, { metadata: { id: 'user-script', name: 'User' }, command: 'echo u' })
    await saveScriptToProject(projectDir, { metadata: { id: 'proj-script', name: 'Proj' }, command: 'echo p' })

    const res = await fetch(`${baseUrl}/api/scripts`)
    expect(res.status).toBe(200)
    const data = (await res.json()) as { userItems: unknown[]; projectItems: unknown[] }
    expect(data.userItems).toHaveLength(1)
    expect(data.projectItems).toHaveLength(1)
  })

  it('creates a script when metadata.name and command are present', async () => {
    const res = await fetch(`${baseUrl}/api/scripts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ metadata: { id: 'jira', name: 'Jira' }, command: 'echo jira' }),
    })
    expect(res.status).toBe(201)

    const scripts = await loadUserScripts(configDir)
    expect(scripts[0]!.metadata.id).toBe('jira')
    expect(scripts[0]!.command).toBe('echo jira')
  })

  it('rejects a script without a command', async () => {
    const res = await fetch(`${baseUrl}/api/scripts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ metadata: { id: 'broken', name: 'Broken' } }),
    })
    expect(res.status).toBe(400)
  })

  it('creates a script in the project when destination is project', async () => {
    const res = await fetch(`${baseUrl}/api/scripts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ metadata: { id: 'proj', name: 'Proj' }, command: 'echo p', destination: 'project' }),
    })
    expect(res.status).toBe(201)

    const res2 = await fetch(`${baseUrl}/api/scripts`)
    const data = (await res2.json()) as { userItems: unknown[]; projectItems: unknown[] }
    expect(data.userItems).toHaveLength(0)
    expect(data.projectItems).toHaveLength(1)
  })

  it('runs a script through the shell without any LLM call', async () => {
    await saveScript(configDir, { metadata: { id: 'lint', name: 'Lint', timeout: 5000 }, command: 'npm run lint' })

    const res = await fetch(`${baseUrl}/api/scripts/lint/run?workdir=${encodeURIComponent('/tmp/run-here')}`, {
      method: 'POST',
    })
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ stdout: 'ok\n', stderr: '', exitCode: 0, success: true })
    expect(vi.mocked(executeShellCommand)).toHaveBeenCalledWith('npm run lint', '/tmp/run-here', 5000)
  })

  it('substitutes launch params into the command before running it', async () => {
    await saveScript(configDir, {
      metadata: { id: 'jira', name: 'Jira' },
      command: 'jira assign {{issue}} --user {{user}}',
    })

    const res = await fetch(`${baseUrl}/api/scripts/jira/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ params: { issue: 'ABC-7', user: 'me' } }),
    })

    expect(res.status).toBe(200)
    expect(vi.mocked(executeShellCommand).mock.calls[0]![0]).toBe('jira assign ABC-7 --user me')
  })

  it('infers text inputs from the command placeholders', async () => {
    await saveScript(configDir, {
      metadata: { id: 'greet', name: 'Greet' },
      command: 'echo {{workdir}} {{who}} {{who}}',
    })

    const res = await fetch(`${baseUrl}/api/scripts`)
    const data = (await res.json()) as { userItems: { inputs?: { id: string; type?: string }[] }[] }
    expect(data.userItems[0]!.inputs).toEqual([{ id: 'who', label: 'who', position: 0, required: true }])
  })

  it('exposes declared typed inputs with their options and defaults', async () => {
    await saveScript(configDir, {
      metadata: {
        id: 'deploy',
        name: 'Deploy',
        inputs: [
          { id: 'env', label: 'Env', type: 'select', options: ['dev', 'prod'], defaultValue: 'prod', position: 0 },
          { id: 'dry', label: 'Dry run', type: 'boolean', defaultValue: 'true', position: 1 },
          { id: 'note', label: 'Note', type: 'textarea', position: 2 },
        ],
      },
      command: 'deploy {{env}} --dry={{dry}} --note "{{note}}"',
    })

    const res = await fetch(`${baseUrl}/api/scripts`)
    const data = (await res.json()) as {
      userItems: { inputs?: { id: string; type?: string; options?: string[]; defaultValue?: string }[] }[]
    }
    expect(data.userItems[0]!.inputs).toEqual([
      { id: 'env', label: 'Env', type: 'select', options: ['dev', 'prod'], defaultValue: 'prod', position: 0 },
      { id: 'dry', label: 'Dry run', type: 'boolean', defaultValue: 'true', position: 1 },
      { id: 'note', label: 'Note', type: 'textarea', position: 2 },
    ])
  })

  it('leaves unsupplied placeholders literal', async () => {
    await saveScript(configDir, { metadata: { id: 'r', name: 'R' }, command: 'echo {{missing}}' })

    await fetch(`${baseUrl}/api/scripts/r/run`, { method: 'POST' })

    expect(vi.mocked(executeShellCommand).mock.calls[0]![0]).toBe('echo {{missing}}')
  })

  it('echoes the run into the conversation when a sessionId is supplied', async () => {
    const added: { content: string; metadata?: { type: string } }[] = []
    const sessionManager = {
      getSession: vi.fn(() => ({ id: 's1' })),
      getEffectiveWorkdir: vi.fn(() => projectDir),
      addMessage: vi.fn((_id: string, m: { content: string; metadata?: { type: string } }) => {
        added.push(m)
        return { id: 'm', role: 'user', timestamp: '', content: m.content }
      }),
      emitBranchChange: vi.fn(),
    }
    const app = express()
    app.use(express.json())
    app.use('/api/scripts', createScriptRoutes(configDir, projectDir, sessionManager as never))
    const srv = app.listen(0)
    const p = (srv.address() as { port: number }).port

    await saveScript(configDir, { metadata: { id: 'talky', name: 'Talky' }, command: 'echo hi' })
    const res = await fetch(`http://localhost:${p}/api/scripts/talky/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 's1' }),
    })

    expect(res.status).toBe(200)
    expect(added).toHaveLength(2)
    expect(added[0]!.metadata?.type).toBe('script')
    srv.close()
  })

  it('does not touch the conversation when no sessionId is given', async () => {
    await saveScript(configDir, { metadata: { id: 'quiet', name: 'Quiet' }, command: 'echo hi' })

    const res = await fetch(`${baseUrl}/api/scripts/quiet/run`, { method: 'POST' })
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ stdout: 'ok\n', stderr: '', exitCode: 0, success: true })
  })

  it('returns 404 when running an unknown script', async () => {
    const res = await fetch(`${baseUrl}/api/scripts/ghost/run`, { method: 'POST' })
    expect(res.status).toBe(404)
    expect(vi.mocked(executeShellCommand)).not.toHaveBeenCalled()
  })

  it('deletes a user script', async () => {
    await saveScript(configDir, { metadata: { id: 'gone', name: 'Gone' }, command: 'echo gone' })

    const res = await fetch(`${baseUrl}/api/scripts/gone`, { method: 'DELETE' })
    expect(res.status).toBe(200)
    expect(await loadUserScripts(configDir)).toEqual([])
  })
})
