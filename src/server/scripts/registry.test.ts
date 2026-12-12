/**
 * Script Registry Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  loadAllScripts,
  loadUserScripts,
  loadProjectScripts,
  findScriptById,
  saveScript,
  saveScriptToProject,
  deleteScript,
  deleteProjectScript,
  scriptExists,
} from './registry.js'

let tempDir: string

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'script-registry-test-'))
})

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true })
})

describe('loadUserScripts', () => {
  it('returns an empty array when the scripts directory does not exist', async () => {
    expect(await loadUserScripts(tempDir)).toEqual([])
  })

  it('loads .script.md files, mapping the body to command', async () => {
    const scriptsDir = join(tempDir, 'scripts')
    await mkdir(scriptsDir, { recursive: true })
    await writeFile(
      join(scriptsDir, 'jira-setup.script.md'),
      `---
id: jira-setup
name: Jira setup
timeout: 90000
---

./scripts/jira-setup.sh {{issue}}
`,
    )

    const scripts = await loadUserScripts(tempDir)
    expect(scripts).toHaveLength(1)
    expect(scripts[0]!.metadata).toEqual({ id: 'jira-setup', name: 'Jira setup', timeout: 90000 })
    expect(scripts[0]!.command).toBe('./scripts/jira-setup.sh {{issue}}')
  })

  it('skips files without frontmatter id or with an empty body', async () => {
    const scriptsDir = join(tempDir, 'scripts')
    await mkdir(scriptsDir, { recursive: true })
    await writeFile(join(scriptsDir, 'no-id.script.md'), '---\nname: No id\n---\n\necho hi\n')
    await writeFile(join(scriptsDir, 'empty.script.md'), '---\nid: empty\nname: Empty\n---\n\n')

    expect(await loadUserScripts(tempDir)).toEqual([])
  })
})

describe('saveScript / loadUserScripts round trip', () => {
  it('creates the scripts directory and writes a reloadable file', async () => {
    await saveScript(tempDir, { metadata: { id: 'lint', name: 'Lint' }, command: 'npm run lint' })

    const scripts = await loadUserScripts(tempDir)
    expect(scripts).toHaveLength(1)
    expect(scripts[0]!.metadata.id).toBe('lint')
    expect(scripts[0]!.command).toBe('npm run lint')
  })

  it('omits undefined metadata fields from the frontmatter', async () => {
    await saveScript(tempDir, { metadata: { id: 'bare', name: 'Bare' }, command: 'echo hi' })

    const scripts = await loadUserScripts(tempDir)
    expect(scripts[0]!.metadata).not.toHaveProperty('description')
    expect(scripts[0]!.metadata).not.toHaveProperty('timeout')
  })
})

describe('declared typed inputs', () => {
  it('round-trips a declared inputs array through save and load', async () => {
    await saveScript(tempDir, {
      metadata: {
        id: 'deploy',
        name: 'Deploy',
        inputs: [
          { id: 'env', label: 'Env', type: 'select', options: ['dev', 'prod'], defaultValue: 'prod' },
          { id: 'dry', label: 'Dry run', type: 'boolean', defaultValue: 'true' },
          { id: 'note', label: 'Note', type: 'textarea' },
        ],
      },
      command: 'deploy {{env}}',
    })

    const scripts = await loadUserScripts(tempDir)
    expect(scripts[0]!.metadata.inputs).toEqual([
      { id: 'env', label: 'Env', type: 'select', options: ['dev', 'prod'], defaultValue: 'prod' },
      { id: 'dry', label: 'Dry run', type: 'boolean', defaultValue: 'true' },
      { id: 'note', label: 'Note', type: 'textarea' },
    ])
  })
})

describe('project scripts', () => {
  it('saves and loads project scripts under .openfox/scripts', async () => {
    await saveScriptToProject(tempDir, { metadata: { id: 'proj', name: 'Proj' }, command: 'echo project' })

    const scripts = await loadProjectScripts(tempDir)
    expect(scripts).toHaveLength(1)
    expect(scripts[0]!.command).toBe('echo project')
  })

  it('deletes a project script', async () => {
    await saveScriptToProject(tempDir, { metadata: { id: 'proj', name: 'Proj' }, command: 'echo project' })

    expect(await deleteProjectScript(tempDir, 'proj')).toEqual({ success: true })
    expect(await loadProjectScripts(tempDir)).toEqual([])
  })
})

describe('loadAllScripts', () => {
  it('lets a project script override a user script with the same id', async () => {
    await saveScript(tempDir, { metadata: { id: 'shared', name: 'User' }, command: 'echo user' })
    await saveScriptToProject(tempDir, { metadata: { id: 'shared', name: 'Project' }, command: 'echo project' })

    const all = await loadAllScripts(tempDir, tempDir)
    expect(all).toHaveLength(1)
    expect(all[0]!.command).toBe('echo project')
  })

  it('returns user scripts when no project dir is given', async () => {
    await saveScript(tempDir, { metadata: { id: 'user-only', name: 'User' }, command: 'echo user' })

    const all = await loadAllScripts(tempDir)
    expect(all.map((s) => s.metadata.id)).toEqual(['user-only'])
  })
})

describe('helpers', () => {
  it('findScriptById finds a script by its metadata id', async () => {
    const scripts = [{ metadata: { id: 'a', name: 'A' }, command: 'echo a' }]
    expect(findScriptById('a', scripts)?.metadata.name).toBe('A')
    expect(findScriptById('missing', scripts)).toBeUndefined()
  })

  it('scriptExists sees user and project scripts', async () => {
    await saveScript(tempDir, { metadata: { id: 'user', name: 'User' }, command: 'echo u' })
    await saveScriptToProject(tempDir, { metadata: { id: 'proj', name: 'Proj' }, command: 'echo p' })

    expect(await scriptExists(tempDir, 'user')).toBe(true)
    expect(await scriptExists(tempDir, 'proj', tempDir)).toBe(true)
    expect(await scriptExists(tempDir, 'nope')).toBe(false)
  })

  it('deleteScript returns success for a user script and failure when absent', async () => {
    await saveScript(tempDir, { metadata: { id: 'user', name: 'User' }, command: 'echo u' })

    expect(await deleteScript(tempDir, 'user')).toEqual({ success: true })
    expect((await deleteScript(tempDir, 'user')).success).toBe(false)
  })
})
