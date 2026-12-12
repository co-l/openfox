import { describe, expect, it } from 'vitest'
import type { WorkflowParameter } from './types.js'
import {
  coerceParameterValue,
  isParameterSatisfied,
  parameterDefault,
  parameterType,
  withParameterDefaults,
} from './workflow-params.js'

function param(overrides: Partial<WorkflowParameter> = {}): WorkflowParameter {
  return { id: 'p', label: 'P', ...overrides }
}

describe('parameterType', () => {
  it('defaults to text for legacy definitions', () => {
    expect(parameterType(param())).toBe('text')
  })

  it('honours an explicit type', () => {
    expect(parameterType(param({ type: 'select' }))).toBe('select')
  })
})

describe('parameterDefault', () => {
  it('returns the declared default for text-ish types', () => {
    expect(parameterDefault(param({ type: 'textarea', defaultValue: 'hello' }))).toBe('hello')
  })

  it('falls back to the first option for selects', () => {
    expect(parameterDefault(param({ type: 'select', options: ['a', 'b'] }))).toBe('a')
  })

  it('prefers the declared value for selects', () => {
    expect(parameterDefault(param({ type: 'select', options: ['a', 'b'], defaultValue: 'b' }))).toBe('b')
  })

  it('ignores a non-boolean default on a boolean', () => {
    expect(parameterDefault(param({ type: 'boolean', defaultValue: 'yes' }))).toBeUndefined()
    expect(parameterDefault(param({ type: 'boolean', defaultValue: 'true' }))).toBe('true')
  })

  it('returns undefined with nothing declared', () => {
    expect(parameterDefault(param())).toBeUndefined()
  })
})

describe('coerceParameterValue', () => {
  it('normalizes numbers', () => {
    expect(coerceParameterValue(param({ type: 'number' }), ' 42 ')).toBe('42')
    expect(coerceParameterValue(param({ type: 'number' }), '4.5')).toBe('4.5')
  })

  it('rejects non-numeric input for numbers', () => {
    expect(coerceParameterValue(param({ type: 'number' }), 'abc')).toBeUndefined()
    expect(coerceParameterValue(param({ type: 'number' }), '  ')).toBeUndefined()
  })

  it('accepts only true/false for booleans', () => {
    expect(coerceParameterValue(param({ type: 'boolean' }), 'true')).toBe('true')
    expect(coerceParameterValue(param({ type: 'boolean' }), 'false')).toBe('false')
    expect(coerceParameterValue(param({ type: 'boolean' }), 'TRUE')).toBeUndefined()
  })

  it('rejects values outside the select options', () => {
    const p = param({ type: 'select', options: ['a', 'b'] })
    expect(coerceParameterValue(p, 'b')).toBe('b')
    expect(coerceParameterValue(p, 'c')).toBeUndefined()
  })

  it('passes text through unchanged', () => {
    expect(coerceParameterValue(param(), 'anything')).toBe('anything')
    expect(coerceParameterValue(param(), '')).toBe('')
  })
})

describe('withParameterDefaults', () => {
  it('fills missing params with their defaults', () => {
    const params = [param({ id: 'branch', type: 'text', defaultValue: 'main' })]
    expect(withParameterDefaults(params, {})).toEqual({ branch: 'main' })
  })

  it('keeps supplied values over defaults', () => {
    const params = [param({ id: 'branch', defaultValue: 'main' })]
    expect(withParameterDefaults(params, { branch: 'dev' })).toEqual({ branch: 'dev' })
  })

  it('drops invalid typed values and restores the default', () => {
    const params = [param({ id: 'depth', type: 'number', defaultValue: '3' })]
    expect(withParameterDefaults(params, { depth: 'deep' })).toEqual({ depth: '3' })
  })

  it('drops invalid typed values when no default exists', () => {
    const params = [param({ id: 'depth', type: 'number' })]
    expect(withParameterDefaults(params, { depth: 'deep' })).toEqual({})
  })

  it('keeps undeclared params untouched', () => {
    expect(withParameterDefaults(undefined, { '0': 'x' })).toEqual({ '0': 'x' })
  })
})

describe('isParameterSatisfied', () => {
  it('treats optional params as always satisfied', () => {
    expect(isParameterSatisfied(param(), undefined)).toBe(true)
  })

  it('requires a non-empty value for required params', () => {
    expect(isParameterSatisfied(param({ required: true }), undefined)).toBe(false)
    expect(isParameterSatisfied(param({ required: true }), '')).toBe(false)
    expect(isParameterSatisfied(param({ required: true }), 'x')).toBe(true)
  })
})
