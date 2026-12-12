import { describe, it, expect } from 'vitest'
import {
  scriptParamIds,
  scriptParameters,
  applyScriptParams,
  resolveScriptInputs,
  scriptInputDefaults,
} from './script-params.js'
import type { WorkflowParameter } from './types.js'

describe('scriptParamIds', () => {
  it('returns the placeholders of a command in order', () => {
    expect(scriptParamIds('jira assign {{issue}} --user {{user}}')).toEqual(['issue', 'user'])
  })

  it('deduplicates repeated placeholders', () => {
    expect(scriptParamIds('echo {{a}} {{a}} {{b}}')).toEqual(['a', 'b'])
  })

  it('ignores runtime variables the script never asks for', () => {
    expect(scriptParamIds('cd {{workdir}} && echo {{reason}}')).toEqual([])
  })

  it('ignores dotted workflow outputs', () => {
    expect(scriptParamIds('echo {{stepOutput.stdout}} {{issue}}')).toEqual(['issue'])
  })

  it('returns an empty list for a command without placeholders', () => {
    expect(scriptParamIds('npm run lint')).toEqual([])
    expect(scriptParamIds(undefined)).toEqual([])
    expect(scriptParamIds('')).toEqual([])
  })

  it('keeps hyphens and underscores in ids', () => {
    expect(scriptParamIds('echo {{issue_key}} {{dry-run}}')).toEqual(['issue_key', 'dry-run'])
  })
})

describe('scriptParameters', () => {
  it('builds one text parameter per input with a stable position', () => {
    expect(scriptParameters('echo {{issue}} {{repo}}')).toEqual([
      { id: 'issue', label: 'issue', position: 0, required: true },
      { id: 'repo', label: 'repo', position: 1, required: true },
    ])
  })

  it('returns an empty list when the script takes no input', () => {
    expect(scriptParameters('git status')).toEqual([])
  })
})

describe('applyScriptParams', () => {
  it('substitutes supplied values', () => {
    expect(applyScriptParams('echo {{issue}}', { issue: 'ABC-1' })).toBe('echo ABC-1')
  })

  it('substitutes every occurrence', () => {
    expect(applyScriptParams('echo {{a}} {{a}}', { a: 'x' })).toBe('echo x x')
  })

  it('leaves unknown placeholders untouched', () => {
    expect(applyScriptParams('echo {{issue}} {{other}}', { issue: 'X' })).toBe('echo X {{other}}')
  })

  it('lets extra runtime values fill their placeholders', () => {
    expect(applyScriptParams('cd {{workdir}} && echo {{issue}}', { issue: 'X' }, { workdir: '/w' })).toBe(
      'cd /w && echo X',
    )
  })

  it('gives supplied values precedence over runtime values', () => {
    expect(applyScriptParams('echo {{workdir}}', { workdir: 'mine' }, { workdir: '/auto' })).toBe('echo mine')
  })
})

describe('resolveScriptInputs', () => {
  it('prefers declared inputs over the inferred placeholders', () => {
    const declared: WorkflowParameter[] = [
      { id: 'env', label: 'Environment', type: 'select', options: ['dev', 'prod'], position: 0 },
    ]
    expect(resolveScriptInputs('deploy {{env}} {{other}}', declared)).toEqual(declared)
  })

  it('sorts declared inputs by position', () => {
    const declared: WorkflowParameter[] = [
      { id: 'b', label: 'B', position: 2 },
      { id: 'a', label: 'A', position: 1 },
    ]
    expect(resolveScriptInputs('echo', declared).map((p) => p.id)).toEqual(['a', 'b'])
  })

  it('falls back to the inferred placeholders when nothing is declared', () => {
    expect(resolveScriptInputs('echo {{a}} {{b}}')).toEqual([
      { id: 'a', label: 'a', position: 0, required: true },
      { id: 'b', label: 'b', position: 1, required: true },
    ])
  })

  it('treats an empty declaration as none', () => {
    expect(resolveScriptInputs('echo {{x}}', [])).toHaveLength(1)
  })
})

describe('scriptInputDefaults', () => {
  it('seeds declared defaults, including select and boolean', () => {
    const params: WorkflowParameter[] = [
      { id: 'env', label: 'Env', type: 'select', options: ['dev', 'prod'], defaultValue: 'prod' },
      { id: 'dry', label: 'Dry', type: 'boolean', defaultValue: 'true' },
      { id: 'note', label: 'Note', type: 'textarea' },
    ]
    expect(scriptInputDefaults(params)).toEqual({ env: 'prod', dry: 'true' })
  })

  it('falls back to the first select option', () => {
    const params: WorkflowParameter[] = [{ id: 'env', label: 'Env', type: 'select', options: ['a', 'b'] }]
    expect(scriptInputDefaults(params)).toEqual({ env: 'a' })
  })
})
