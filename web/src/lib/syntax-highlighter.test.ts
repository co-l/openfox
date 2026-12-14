// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'

const mockCreateHighlighter = vi.fn()
const mockLoadLanguage = vi.fn()
const mockDispose = vi.fn()

let resolveCreate: ((h: typeof mockHighlighter) => void) | null = null
const mockHighlighter = {
  loadLanguage: mockLoadLanguage,
  dispose: mockDispose,
  codeToHtml: vi.fn(() => '<pre>code</pre>'),
}

vi.mock('shiki', () => ({
  createHighlighter: (...args: unknown[]) => {
    mockCreateHighlighter(...args)
    return new Promise((resolve) => {
      resolveCreate = resolve
    })
  },
  bundledLanguages: {
    kotlin: 'kotlin-loader',
    swift: 'swift-loader',
  },
}))

describe('syntax-highlighter', () => {
  it('creates highlighter only once under concurrent calls', async () => {
    vi.clearAllMocks()
    resolveCreate = null

    const mod = await import('./syntax-highlighter')

    const promise1 = mod.getHighlighter()
    const promise2 = mod.getHighlighter()

    resolveCreate!(mockHighlighter)

    const [h1, h2] = await Promise.all([promise1, promise2])

    expect(mockCreateHighlighter).toHaveBeenCalledTimes(1)
    expect(h1).toBe(h2)
  })

  it('loads a language not in coreLangs from bundledLanguages', async () => {
    vi.clearAllMocks()
    resolveCreate = null

    const mod = await import('./syntax-highlighter')

    // Highlighter already created by previous test — getHighlighter returns instantly
    await mod.loadLanguage('kotlin')

    expect(mockLoadLanguage).toHaveBeenCalledWith('kotlin-loader')
  })

  it('does not reload an already loaded language', async () => {
    vi.clearAllMocks()

    const mod = await import('./syntax-highlighter')

    await mod.loadLanguage('kotlin')
    await mod.loadLanguage('kotlin')

    expect(mockLoadLanguage).toHaveBeenCalledTimes(0)
  })

  it('deduplicates concurrent loadLanguage calls for the same language', async () => {
    vi.clearAllMocks()

    const mod = await import('./syntax-highlighter')

    await Promise.all([mod.loadLanguage('swift'), mod.loadLanguage('swift')])

    expect(mockLoadLanguage).toHaveBeenCalledTimes(1)
  })

  describe('useShikiTheme', () => {
    it('maps custom theme with light basePreset to vitesse-light', async () => {
      const { useThemeStore } = await import('../stores/theme')
      useThemeStore.setState({ isCustom: true, basePreset: 'light', currentPreset: 'light' })

      const mod = await import('./syntax-highlighter')
      const theme = mod.getShikiTheme()
      expect(theme).toBe('vitesse-light')
    })

    it('maps custom theme with dark basePreset to github-dark-default', async () => {
      const { useThemeStore } = await import('../stores/theme')
      useThemeStore.setState({ isCustom: true, basePreset: 'dark', currentPreset: 'dark' })

      const mod = await import('./syntax-highlighter')
      const theme = mod.getShikiTheme()
      expect(theme).toBe('github-dark-default')
    })

    it('maps custom theme with dracula basePreset to dracula', async () => {
      const { useThemeStore } = await import('../stores/theme')
      useThemeStore.setState({ isCustom: true, basePreset: 'dracula', currentPreset: 'dracula' })

      const mod = await import('./syntax-highlighter')
      const theme = mod.getShikiTheme()
      expect(theme).toBe('dracula')
    })

    it('maps custom theme with monokai basePreset to monokai', async () => {
      const { useThemeStore } = await import('../stores/theme')
      useThemeStore.setState({ isCustom: true, basePreset: 'monokai', currentPreset: 'monokai' })

      const mod = await import('./syntax-highlighter')
      const theme = mod.getShikiTheme()
      expect(theme).toBe('monokai')
    })

    it('maps custom theme with nord basePreset to nord', async () => {
      const { useThemeStore } = await import('../stores/theme')
      useThemeStore.setState({ isCustom: true, basePreset: 'nord', currentPreset: 'nord' })

      const mod = await import('./syntax-highlighter')
      const theme = mod.getShikiTheme()
      expect(theme).toBe('nord')
    })

    it('falls back to github-dark-default for unknown basePreset', async () => {
      const { useThemeStore } = await import('../stores/theme')
      useThemeStore.setState({ isCustom: true, basePreset: '', currentPreset: 'dark' })

      const mod = await import('./syntax-highlighter')
      const theme = mod.getShikiTheme()
      expect(theme).toBe('github-dark-default')
    })

    it('uses THEME_MAP for non-custom preset', async () => {
      const { useThemeStore } = await import('../stores/theme')
      useThemeStore.setState({ isCustom: false, currentPreset: 'monokai' })

      const mod = await import('./syntax-highlighter')
      const theme = mod.getShikiTheme()
      expect(theme).toBe('monokai')
    })
  })

  describe('getLanguageFromPath', () => {
    it('detects extension-less names on Unix and Windows paths', async () => {
      const mod = await import('./syntax-highlighter')

      expect(mod.getLanguageFromPath('/home/me/app/Dockerfile')).toBe('docker')
      expect(mod.getLanguageFromPath('C:\\Users\\me\\app\\Dockerfile')).toBe('docker')
      expect(mod.getLanguageFromPath('C:\\Users\\me\\app\\CMakeLists.txt')).toBe('cmake')
      expect(mod.getLanguageFromPath('C:\\Users\\me\\app\\main.rs')).toBe('rust')
    })
  })

  describe('highlightCode robustness (streaming partial fences)', () => {
    it('highlights a partial fence language as plain text instead of throwing', async () => {
      const mod = await import('./syntax-highlighter')
      mockHighlighter.codeToHtml.mockClear()

      // 'powers' is a truncated 'powershell' — plausible, but nothing loads it.
      const result = await mod.highlightCode('partial fence', 'powers')
      expect(typeof result).toBe('string')
      expect(mockHighlighter.codeToHtml).toHaveBeenCalledWith('partial fence', expect.objectContaining({ lang: 'text' }))
    })

    it('caches the plain-text result so streamed chunks do not re-highlight', async () => {
      const mod = await import('./syntax-highlighter')
      mockHighlighter.codeToHtml.mockClear()

      const first = await mod.highlightCode('streamed chunk', 'powers')
      const second = await mod.highlightCode('streamed chunk', 'powers')
      expect(first).toBe(second)
      expect(mockHighlighter.codeToHtml).toHaveBeenCalledTimes(1)
    })

    it('warns once about an unloadable language instead of on every streamed chunk', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const mod = await import('./syntax-highlighter')
        await mod.highlightCode('warn chunk 1', 'nope-lang')
        await mod.highlightCode('warn chunk 2', 'nope-lang')
        await mod.highlightCode('warn chunk 3', 'nope-lang')
        const loadWarns = warn.mock.calls.filter((call) => String(call[0]).includes('Failed to load language'))
        expect(loadWarns).toHaveLength(1)
      } finally {
        warn.mockRestore()
      }
    })

    it('degrades to a plain <pre> when codeToHtml throws (last-resort guard)', async () => {
      const mod = await import('./syntax-highlighter')
      mockHighlighter.codeToHtml.mockImplementationOnce(() => {
        throw new Error('ShikiError: Language not found')
      })

      const result = await mod.highlightCode('last resort', 'text')
      expect(result).toContain('<pre')
      expect(result).toContain('last resort')
    })
  })
})
