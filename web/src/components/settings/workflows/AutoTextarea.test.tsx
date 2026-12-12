// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AutoTextarea } from './AutoTextarea'

describe('AutoTextarea', () => {
  afterEach(cleanup)

  it('renders a textarea with the given value and rows', () => {
    render(<AutoTextarea value="hello" rows={4} onChange={() => {}} />)
    const el = document.querySelector('textarea') as HTMLTextAreaElement
    expect(el.value).toBe('hello')
    expect(el.getAttribute('rows')).toBe('4')
  })

  it('defaults to 3 rows', () => {
    render(<AutoTextarea value="x" onChange={() => {}} />)
    expect(document.querySelector('textarea')!.getAttribute('rows')).toBe('3')
  })

  it('stays usable when the environment reports no scroll height', () => {
    render(<AutoTextarea value={'line\nline\nline\nline'} onChange={() => {}} />)
    const el = document.querySelector('textarea') as HTMLTextAreaElement
    expect(el.style.height).not.toBe('0px')
    expect(el.value.split('\n')).toHaveLength(4)
  })

  it('keeps the caller class and hides the scrollbar', () => {
    render(<AutoTextarea value="x" className="my-class" onChange={() => {}} />)
    const el = document.querySelector('textarea') as HTMLTextAreaElement
    expect(el.className).toContain('my-class')
    expect(el.className).toContain('overflow-hidden')
  })
})
