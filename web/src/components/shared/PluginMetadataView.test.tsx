// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PluginMetadataView } from './PluginMetadataView'

describe('PluginMetadataView', () => {
  afterEach(cleanup)

  it('renders nothing without plugin metadata', () => {
    const { container } = render(<PluginMetadataView metadata={undefined} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('ignores metadata that is not a plugin payload', () => {
    const { container } = render(<PluginMetadataView metadata={{ url: 'https://x' }} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders the title, fields and badges', () => {
    render(
      <PluginMetadataView
        metadata={{
          pluginMetadata: {
            title: 'Laya · 2 question(s)',
            fields: [
              { label: 'department', value: 'billing — billing 91%, technical 4%' },
              { label: 'urgency', value: '2' },
            ],
            badges: [
              { label: 'urgency: review', tone: 'warning' },
              { label: 'english', tone: 'info' },
            ],
          },
        }}
      />,
    )
    expect(screen.getByText('Laya · 2 question(s)')).toBeInTheDocument()
    expect(screen.getByText('department')).toBeInTheDocument()
    expect(screen.getByText('billing — billing 91%, technical 4%')).toBeInTheDocument()
    expect(screen.getByText('urgency: review')).toBeInTheDocument()
    expect(screen.getByText('english')).toBeInTheDocument()
  })

  it('resolves localized labels and values', () => {
    render(
      <PluginMetadataView
        metadata={{
          pluginMetadata: {
            title: { en: 'Decision', fr: 'Décision' },
            fields: [{ label: { en: 'Route', fr: 'Route' }, value: { en: 'auto', fr: 'auto' } }],
            badges: [{ label: { en: 'ok', fr: 'ok' } }],
          },
        }}
      />,
    )
    // Default test locale is en.
    expect(screen.getByText('Decision')).toBeInTheDocument()
    expect(screen.getByText('Route')).toBeInTheDocument()
    expect(screen.getByText('ok')).toBeInTheDocument()
  })

  it('accepts badges without fields', () => {
    render(<PluginMetadataView metadata={{ pluginMetadata: { badges: [{ label: 'ok' }] } }} />)
    expect(screen.getByText('ok')).toBeInTheDocument()
  })
})
