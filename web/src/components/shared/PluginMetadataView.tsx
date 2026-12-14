import { useT } from '../../hooks/useT'
import { useLocaleStore } from '../../stores/locale'

/**
 * Generic renderer for tool-specific metadata contributed by plugins
 * (`PluginToolResult.metadata`). Plugins describe their payload declaratively
 * as `{ fields: [{ label, value, tone? }], badges?: [{ label, tone? }] }` so the
 * host renders it without knowing which plugin produced it.
 */
export interface PluginMetadataField {
  /** Plain text, or a localized pair so a card reads correctly in FR too. */
  label: string | { en: string; fr: string }
  value: string | { en: string; fr: string }
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger'
}

export interface PluginMetadataBadge {
  label: string | { en: string; fr: string }
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger'
}

export interface PluginMetadataPayload {
  title?: string | { en: string; fr: string }
  fields?: PluginMetadataField[]
  badges?: PluginMetadataBadge[]
}

/**
 * Resolve a metadata label. A plugin builds this payload server-side, where it
 * does not know the UI locale, so it may send either a plain string or an
 * `{ en, fr }` pair; the pair wins when present.
 */
function localizeLabel(value: string | { en: string; fr: string }, locale: 'en' | 'fr'): string {
  if (typeof value === 'string') return value
  return locale === 'fr' ? value.fr : value.en
}

const TONE_CLASS: Record<string, string> = {
  neutral: 'bg-bg-primary text-text-secondary border-border',
  info: 'bg-accent-primary/10 text-accent-primary border-accent-primary/30',
  success: 'bg-green-500/10 text-green-500 border-green-500/30',
  warning: 'bg-yellow-500/10 text-yellow-500 border-yellow-500/30',
  danger: 'bg-red-500/10 text-red-500 border-red-500/30',
}

function isMetadataPayload(value: unknown): value is PluginMetadataPayload {
  if (!value || typeof value !== 'object') return false
  const payload = value as PluginMetadataPayload
  return Array.isArray(payload.fields) || Array.isArray(payload.badges)
}

export function PluginMetadataView({ metadata }: { metadata?: Record<string, unknown> | undefined }) {
  const t = useT()
  const locale = useLocaleStore((state) => state.locale)
  const payload = metadata?.['pluginMetadata']
  if (!isMetadataPayload(payload)) return null
  const fields = payload.fields ?? []
  const badges = payload.badges ?? []
  if (fields.length === 0 && badges.length === 0 && !payload.title) return null

  return (
    <div className="rounded border border-border bg-bg-primary/60 p-2 space-y-1.5">
      <div className="text-[10px] uppercase tracking-wide text-text-muted">
        {payload.title ? localizeLabel(payload.title, locale) : t({ en: 'Details', fr: 'Détails' })}
      </div>
      {badges.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {badges.map((badge, index) => (
            <span
              key={`${localizeLabel(badge.label, locale)}-${index}`}
              className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${TONE_CLASS[badge.tone ?? 'neutral'] ?? TONE_CLASS['neutral']}`}
            >
              {localizeLabel(badge.label, locale)}
            </span>
          ))}
        </div>
      )}
      {fields.length > 0 && (
        <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-xs">
          {fields.map((field, index) => (
            <div key={`${localizeLabel(field.label, locale)}-${index}`} className="contents">
              <dt className="text-text-muted whitespace-nowrap">{localizeLabel(field.label, locale)}</dt>
              <dd className={`break-words ${field.tone ? (TONE_CLASS[field.tone] ?? '').split(' ')[1] : ''}`}>
                {localizeLabel(field.value, locale)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
