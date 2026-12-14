import { useT } from '../../hooks/useT'
import { ConfirmModal } from '../shared/ConfirmModal'

interface UpdateChannelSectionProps {
  channel: string
  pendingChannel: string | null
  onSelect: (channel: string) => void
  onConfirm: () => void
  onCancel: () => void
}

export function UpdateChannelSection({
  channel,
  pendingChannel,
  onSelect,
  onConfirm,
  onCancel,
}: UpdateChannelSectionProps) {
  const t = useT()

  return (
    <>
      <div className="mt-4">
        <label className="block text-sm font-medium text-text-primary mb-1">
          {t({ en: 'Update Channel', fr: 'Canal de mise à jour' })}
        </label>
        <p className="text-sm text-text-muted mb-3">
          {t({
            en: 'Select which release channel OpenFox follows for updates.',
            fr: 'Sélectionnez le canal de publication qu’OpenFox suit pour les mises à jour.',
          })}
        </p>
        <select
          value={channel}
          onChange={(e) => onSelect(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-bg-primary border border-border rounded-lg text-text-primary focus:outline-none focus:ring-2 focus:ring-accent-primary"
        >
          <option value="stable">
            {t({
              en: 'Stable (recommended, published releases)',
              fr: 'Stable (recommandé, versions publiées)',
            })}
          </option>
          <option value="pre-release">
            {t({
              en: 'Pre-release (preview features, may be unstable)',
              fr: 'Pre-release (nouveautés en avance, peut être instable)',
            })}
          </option>
          <option value="dev">
            {t({
              en: 'Dev (active development branch, tests not guaranteed)',
              fr: 'Dev (branche de développement, tests non garantis)',
            })}
          </option>
        </select>
      </div>

      {channel === 'pre-release' && (
        <div className="mt-3 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300">
          {t({
            en: 'Warning: this branch may be unstable. If you encounter any issues following an update, please report them on Git so we can fix them before the release is shipped.',
            fr: 'Attention : cette branche peut être instable. Si vous rencontrez des problèmes suite à une mise à jour, merci de faire un retour sur Git pour que l’on corrige avant que la version soit livrée.',
          })}
        </div>
      )}

      {channel === 'dev' && (
        <div className="mt-3 p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300">
          {t({
            en: 'Warning: this branch is even less stable because tests are not guaranteed.',
            fr: 'Attention : cette branche est encore moins stable car les tests ne sont pas garantis.',
          })}
        </div>
      )}

      <ConfirmModal
        isOpen={pendingChannel !== null}
        onClose={onCancel}
        onConfirm={onConfirm}
        title={
          pendingChannel === 'pre-release'
            ? t({ en: 'Switch to Pre-release branch?', fr: 'Passer sur la branche pre-release ?' })
            : pendingChannel === 'dev'
              ? t({ en: 'Switch to Dev branch?', fr: 'Passer sur la branche de dev ?' })
              : t({ en: 'Switch to Stable channel?', fr: 'Passer sur la branche stable ?' })
        }
        confirmLabel={t({ en: 'Switch branch', fr: 'Changer de branche' })}
        confirmVariant={pendingChannel === 'dev' || pendingChannel === 'pre-release' ? 'danger' : 'primary'}
        message={t({
          en: 'You can switch back at any time.',
          fr: 'Vous pouvez revenir en arrière à tout moment.',
        })}
      />
    </>
  )
}
