import { useEffect, useState, useCallback } from 'react'
import { useLocation } from 'wouter'
import { authFetch } from '../../../lib/api'
import { useT } from '../../../hooks/useT'
import { Button } from '../../shared/Button'
import { Input } from '../../shared/Input'
import { Toggle } from '../../shared/Toggle'
import { SETTINGS_KEYS, setSetting } from '../../../lib/resources'
import { useSetting } from '../../../hooks/useSetting'
import { useTestButton } from '../../../hooks/useTestButton'
import { RetryPatternsEditor, isValidRegex, type RetryPatternsValue } from '../RetryPatternsEditor'
import { useConfig } from '../../../hooks/useConfig'
import { useUpdateStore } from '../../../stores/update'
import { AutoUpdateModal } from '../../AutoUpdateModal'
import { ChangelogModal } from '../../ChangelogModal'
import { BackupsSection } from '../BackupsSection'
import { UpdateChannelSection } from '../UpdateChannelSection'
import { useAgents } from '../../../hooks/useAgents'

export function AdvancedTab({ onClose }: { onClose: () => void }) {
  const t = useT()
  const [, navigate] = useLocation()
  const showOpenInEditor = useSetting(SETTINGS_KEYS.DISPLAY_SHOW_OPEN_IN_EDITOR).value === 'true'
  const dynamicSystemPrompt = useSetting(SETTINGS_KEYS.LLM_DYNAMIC_SYSTEM_PROMPT).value === 'true'
  const cavemanThinking = useSetting(SETTINGS_KEYS.LLM_CAVEMAN_THINKING).value === 'true'
  const cacheWarming = useSetting(SETTINGS_KEYS.CACHE_WARMING).value === 'true'
  const autoContinueOnBoot = useSetting(SETTINGS_KEYS.AUTO_CONTINUE_ON_BOOT).value === 'true'
  const parallelSubAgents = useSetting(SETTINGS_KEYS.AGENT_ALLOW_PARALLEL_SUB_AGENTS).value === 'true'
  const retryPatternsSetting = useSetting(SETTINGS_KEYS.RETRY_PATTERNS).value
  const proxyUrlSetting = useSetting(SETTINGS_KEYS.PROXY_URL).value
  const proxyAutoDetectSetting = useSetting(SETTINGS_KEYS.PROXY_AUTO_DETECT).value
  const vscodeRemotePrefixSetting = useSetting(SETTINGS_KEYS.VSCODE_REMOTE_PREFIX).value
  const defaultAgentSetting = useSetting(SETTINGS_KEYS.DEFAULT_AGENT).value
  const showChangelogSetting = useSetting(SETTINGS_KEYS.DISPLAY_SHOW_CHANGELOG_ON_UPDATE, 'true').value
  const updateChannelSetting = useSetting(SETTINGS_KEYS.UPDATE_CHANNEL, 'stable').value

  const [localToggles, setLocalToggles] = useState({
    openInEditor: showOpenInEditor,
    dynamicPrompt: dynamicSystemPrompt,
    cacheWarming,
    cavemanThinking,
    autoContinueOnBoot,
    parallelSubAgents,
  })

  const [retryPatterns, setRetryPatterns] = useState<RetryPatternsValue>({ patterns: [], maxRetriesPerTurn: 10 })
  const [proxyUrl, setProxyUrl] = useState('')
  const [proxyAutoDetect, setProxyAutoDetect] = useState(proxyAutoDetectSetting === 'true')
  const [vscodeRemotePrefix, setVscodeRemotePrefix] = useState('')
  const [defaultAgent, setDefaultAgent] = useState('')
  const [defaultAgentLoaded, setDefaultAgentLoaded] = useState(false)
  const [updateChannel, setUpdateChannel] = useState(updateChannelSetting || 'stable')
  const [pendingChannel, setPendingChannel] = useState<string | null>(null)
  const [proxyTestText, proxyTestError, proxyTestSuccess, testProxy] = useTestButton()
  const [showUpdateModal, setShowUpdateModal] = useState(false)
  const [showChangelogModal, setShowChangelogModal] = useState(false)
  const version = useConfig().config?.version ?? null
  const updateStatus = useUpdateStore((state) => state.status)
  const latestVersion = useUpdateStore((state) => state.latest)
  const checkForUpdate = useUpdateStore((state) => state.check)
  const versionInfo = version && latestVersion ? { current: version, latest: latestVersion } : null
  // "Up to date" only answers a manual check; the background check on app
  // load may be hours old by the time this tab is opened.
  const [manuallyChecked, setManuallyChecked] = useState(false)
  const { agents } = useAgents()
  const topLevelAgents = agents.filter((a) => !a.subagent)

  useEffect(() => {
    setLocalToggles({
      openInEditor: showOpenInEditor,
      dynamicPrompt: dynamicSystemPrompt,
      cacheWarming,
      cavemanThinking,
      autoContinueOnBoot,
      parallelSubAgents,
    })
  }, [showOpenInEditor, dynamicSystemPrompt, cacheWarming, cavemanThinking, autoContinueOnBoot, parallelSubAgents])

  useEffect(() => {
    if (retryPatternsSetting) {
      try {
        setRetryPatterns(JSON.parse(retryPatternsSetting))
      } catch {
        // ignore parse errors
      }
    }
  }, [retryPatternsSetting])

  useEffect(() => {
    if (proxyUrlSetting !== '') {
      setProxyUrl(proxyUrlSetting)
    }
  }, [proxyUrlSetting])

  useEffect(() => {
    setProxyAutoDetect(proxyAutoDetectSetting === 'true')
  }, [proxyAutoDetectSetting])

  useEffect(() => {
    setVscodeRemotePrefix(vscodeRemotePrefixSetting)
  }, [vscodeRemotePrefixSetting])

  useEffect(() => {
    if (defaultAgentSetting !== '') {
      setDefaultAgent(defaultAgentSetting)
      setDefaultAgentLoaded(true)
    }
  }, [defaultAgentSetting])

  useEffect(() => {
    if (updateChannelSetting) {
      setUpdateChannel(updateChannelSetting)
    }
  }, [updateChannelSetting])

  const handleChannelSelect = (newChannel: string) => {
    if (newChannel === updateChannel) return
    setPendingChannel(newChannel)
  }

  const handleConfirmChannelChange = () => {
    if (!pendingChannel) return
    const channelToApply = pendingChannel
    setPendingChannel(null)
    setUpdateChannel(channelToApply)
    void setSetting(SETTINGS_KEYS.UPDATE_CHANNEL, channelToApply)
    void checkForUpdate(true, channelToApply)
  }

  const handleRetryPatternsChange = useCallback((value: RetryPatternsValue) => {
    setRetryPatterns(value)
    const saved = { ...value, patterns: value.patterns.filter((p) => isValidRegex(p.pattern)) }
    void setSetting(SETTINGS_KEYS.RETRY_PATTERNS, JSON.stringify(saved))
  }, [])

  const handleProxyUrlChange = (value: string) => {
    setProxyUrl(value)
    void setSetting(SETTINGS_KEYS.PROXY_URL, value)
  }

  const handleToggleProxyAutoDetect = () => {
    const next = !proxyAutoDetect
    setProxyAutoDetect(next)
    void setSetting(SETTINGS_KEYS.PROXY_AUTO_DETECT, next ? 'true' : 'false')
  }

  const handleVscodeRemotePrefixChange = (value: string) => {
    setVscodeRemotePrefix(value)
    void setSetting(SETTINGS_KEYS.VSCODE_REMOTE_PREFIX, value)
  }

  function handleTestProxy() {
    testProxy(async () => {
      const res = await authFetch('/api/proxy/test', { method: 'POST' })
      return res.json()
    })
  }

  const handleToggleOpenInEditor = () => {
    const newValue = !localToggles.openInEditor
    setLocalToggles((prev) => ({ ...prev, openInEditor: newValue }))
    void setSetting(SETTINGS_KEYS.DISPLAY_SHOW_OPEN_IN_EDITOR, String(newValue))
  }

  const handleToggleDynamicSystemPrompt = () => {
    const newValue = !localToggles.dynamicPrompt
    setLocalToggles((prev) => ({ ...prev, dynamicPrompt: newValue }))
    void setSetting(SETTINGS_KEYS.LLM_DYNAMIC_SYSTEM_PROMPT, String(newValue))
  }

  const handleToggleCacheWarming = () => {
    const newValue = !localToggles.cacheWarming
    setLocalToggles((prev) => ({ ...prev, cacheWarming: newValue }))
    void setSetting(SETTINGS_KEYS.CACHE_WARMING, String(newValue))
  }

  const handleToggleCavemanThinking = () => {
    const newValue = !localToggles.cavemanThinking
    setLocalToggles((prev) => ({ ...prev, cavemanThinking: newValue }))
    void setSetting(SETTINGS_KEYS.LLM_CAVEMAN_THINKING, String(newValue))
  }

  const handleToggleAutoContinueOnBoot = () => {
    const newValue = !localToggles.autoContinueOnBoot
    setLocalToggles((prev) => ({ ...prev, autoContinueOnBoot: newValue }))
    void setSetting(SETTINGS_KEYS.AUTO_CONTINUE_ON_BOOT, String(newValue))
  }

  const handleToggleParallelSubAgents = () => {
    const newValue = !localToggles.parallelSubAgents
    setLocalToggles((prev) => ({ ...prev, parallelSubAgents: newValue }))
    void setSetting(SETTINGS_KEYS.AGENT_ALLOW_PARALLEL_SUB_AGENTS, String(newValue))
  }

  function handleLaunchOnboarding() {
    onClose()
    navigate('/onboarding')
  }

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-sm font-medium text-text-primary mb-1">
          {updateStatus === 'available' && (
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent-primary mr-1.5 align-middle" />
          )}
          {t({ en: 'Updates', fr: 'Mises à jour' })}
        </h3>
        <p className="text-sm text-text-muted mb-4">
          {version ? (
            <>
              {t({ en: 'Current version:', fr: 'Version actuelle :' })}{' '}
              <span className="font-mono">{`v${version}`}</span>
            </>
          ) : (
            t({
              en: 'Check for a new OpenFox version.',
              fr: 'Vérifiez si une nouvelle version d’OpenFox est disponible.',
            })
          )}
        </p>
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            onClick={() => {
              setManuallyChecked(true)
              void checkForUpdate(true, updateChannel)
            }}
            disabled={updateStatus === 'checking'}
          >
            {updateStatus === 'checking'
              ? t({ en: 'Checking…', fr: 'Vérification…' })
              : t({ en: 'Check for Updates', fr: 'Vérifier les mises à jour' })}
          </Button>
          {manuallyChecked && updateStatus === 'upToDate' && (
            <span className="text-sm text-text-muted">{t({ en: 'Up to date', fr: 'À jour' })}</span>
          )}
          {updateStatus === 'error' && (
            <span className="text-sm text-text-muted">
              {t({ en: 'Update check failed', fr: 'Échec de la vérification des mises à jour' })}
            </span>
          )}
          {updateStatus === 'available' && (
            <button onClick={() => setShowUpdateModal(true)} className="text-sm text-accent-primary hover:underline">
              {t(
                { en: 'Update to v{{version}} →', fr: 'Mettre à jour vers la v{{version}} →' },
                { version: latestVersion ?? '' },
              )}
            </button>
          )}
        </div>

        <UpdateChannelSection
          channel={updateChannel}
          pendingChannel={pendingChannel}
          onSelect={handleChannelSelect}
          onConfirm={handleConfirmChannelChange}
          onCancel={() => setPendingChannel(null)}
        />
      </div>
      <AutoUpdateModal
        isOpen={showUpdateModal}
        onClose={() => setShowUpdateModal(false)}
        versionInfo={versionInfo}
        channel={updateChannel}
      />
      <div className="flex items-center justify-between pt-2">
        <button onClick={() => setShowChangelogModal(true)} className="text-sm text-accent-primary hover:underline">
          {t({ en: 'View Changelog →', fr: 'Voir le journal →' })}
        </button>
        <label className="flex items-center gap-2 cursor-pointer">
          <span className="text-xs text-text-muted">
            {t({ en: 'Show on update', fr: 'Afficher lors des mises à jour' })}
          </span>
          <Toggle
            enabled={showChangelogSetting === 'true'}
            onClick={() => {
              const newValue = showChangelogSetting === 'true' ? 'false' : 'true'
              void setSetting(SETTINGS_KEYS.DISPLAY_SHOW_CHANGELOG_ON_UPDATE, newValue)
            }}
          />
        </label>
      </div>
      <ChangelogModal isOpen={showChangelogModal} onClose={() => setShowChangelogModal(false)} />
      <hr className="border-border" />
      <BackupsSection channel={updateChannel} />
      <hr className="border-border" />
      <div>
        <h3 className="text-sm font-medium text-text-primary mb-1">
          {t({ en: 'Default Agent', fr: 'Agent par défaut' })}
        </h3>
        <p className="text-sm text-text-muted mb-3">
          {t({
            en: 'Choose which agent is used by default for new sessions. The stock Planner is read-only; custom agents can have broader capabilities.',
            fr: 'Choisissez l’agent utilisé par défaut pour les nouvelles sessions. Le Planner standard est en lecture seule ; les agents personnalisés peuvent avoir des capacités plus étendues.',
          })}
        </p>
        <select
          value={defaultAgentLoaded ? defaultAgent : ''}
          onChange={(e) => {
            const val = e.target.value
            setDefaultAgent(val)
            void setSetting(SETTINGS_KEYS.DEFAULT_AGENT, val)
          }}
          className="w-full px-3 py-2 text-sm bg-bg-primary border border-border rounded-lg text-text-primary focus:outline-none focus:ring-2 focus:ring-accent-primary"
        >
          {!defaultAgentLoaded && <option value="">{t({ en: 'Loading…', fr: 'Chargement…' })}</option>}
          {defaultAgentLoaded && (
            <option value="">{t({ en: 'System default (planner)', fr: 'Défaut système (planner)' })}</option>
          )}
          {topLevelAgents.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </select>
        {topLevelAgents.length === 0 && defaultAgentLoaded && (
          <p className="text-xs text-text-muted mt-1">
            {t({
              en: 'No agents available. Create one in the Agents modal.',
              fr: 'Aucun agent disponible. Créez-en un dans la fenêtre des agents.',
            })}
          </p>
        )}
      </div>
      <hr className="border-border" />
      <SettingsToggle
        title={t({ en: 'Parallel sub-agent calls', fr: 'Appels de sous-agents en parallèle' })}
        description={t({
          en: 'When an agent launches several sub-agents in a single batch, run them simultaneously. Off by default: calls run one after the other to save context and compute on local models.',
          fr: 'Lorsqu’un agent lance plusieurs sous-agents dans un même lot, les exécute simultanément. Désactivé par défaut : les appels s’exécutent les uns après les autres pour économiser le contexte et le calcul sur les modèles locaux.',
        })}
        enabled={localToggles.parallelSubAgents}
        onToggle={handleToggleParallelSubAgents}
        boldTitle
      />
      <hr className="border-border" />
      <div>
        <h3 className="text-sm font-medium text-text-primary mb-1">{t({ en: 'Onboarding', fr: 'Prise en main' })}</h3>
        <p className="text-sm text-text-muted mb-4">
          {t({
            en: 'Manage providers, workdir and vision fallback.',
            fr: 'Gérez les fournisseurs, le dossier de travail et le fallback vision.',
          })}
        </p>
        <Button variant="secondary" onClick={handleLaunchOnboarding}>
          {t({ en: 'Launch Onboarding', fr: 'Lancer la prise en main' })}
        </Button>
      </div>
      <hr className="border-border" />
      <div>
        <SettingsToggle
          title={t({ en: 'Show "Open in VSCode" links', fr: 'Afficher les liens « Ouvrir dans VSCode »' })}
          description={t({
            en: 'Display a link on file reads to open the file directly in VS Code.',
            fr: 'Affiche un lien sur les lectures de fichiers pour ouvrir le fichier directement dans VS Code.',
          })}
          enabled={localToggles.openInEditor}
          onToggle={handleToggleOpenInEditor}
        />
        {localToggles.openInEditor && (
          <div className="mt-4">
            <h3 className="text-sm font-medium text-text-primary mb-1">
              {t({ en: 'VSCode SSH Remote Prefix', fr: 'Préfixe VSCode SSH distant' })}
            </h3>
            <p className="text-sm text-text-muted mb-3">
              {t({
                en: 'Insert a prefix in every "Open in VSCode" link to open files on a remote host over an SSH tunnel. Requires SSH credentials configured on the local machine running VS Code. Leave empty for local or WSL machines.',
                fr: 'Insère un préfixe dans chaque lien « Ouvrir dans VSCode » pour ouvrir des fichiers sur un hôte distant via un tunnel SSH. Nécessite des identifiants SSH configurés sur la machine locale exécutant VS Code. Laissez vide pour une machine locale ou WSL.',
              })}
            </p>
            <div className="flex items-center gap-0.5 px-3 py-2 bg-bg-tertiary border border-border rounded font-mono text-sm focus-within:ring-2 focus-within:ring-accent-primary/50 focus-within:border-accent-primary">
              <span className="text-text-secondary shrink-0 select-none">vscode://</span>
              <input
                type="text"
                value={vscodeRemotePrefix}
                onChange={(e) => handleVscodeRemotePrefixChange(e.target.value)}
                placeholder="vscode-remote/ssh-remote+username@192.168.1.100"
                spellCheck={false}
                className="flex-1 min-w-0 bg-transparent text-text-primary placeholder-text-muted focus:outline-none"
              />
              <span className="text-text-secondary shrink-0 select-none mr-4">/path/to/file</span>
            </div>
            <p className="text-xs text-text-muted mt-1">
              {t({ en: 'Example:', fr: 'Exemple :' })}{' '}
              <span className="font-mono">vscode://vscode-remote/ssh-remote+username@192.168.1.100/path/to/file</span>
            </p>
          </div>
        )}
      </div>
      <hr className="border-border" />
      <SettingsToggle
        title={t({ en: 'Speculative Cache Warming', fr: 'Préchauffage spéculatif du cache' })}
        description={t({
          en: 'On first keystroke in an empty session, prefill the LLM KV cache to reduce time-to-first-token.',
          fr: 'Au premier caractère saisi dans une session vide, préremplit le cache KV du LLM pour réduire le délai avant le premier jeton.',
        })}
        enabled={localToggles.cacheWarming}
        onToggle={handleToggleCacheWarming}
        boldTitle
      />
      <hr className="border-border" />
      <div>
        <h3 className="text-sm font-medium text-text-primary mb-3">{t({ en: 'Network', fr: 'Réseau' })}</h3>
        <div>
          <label className="text-xs text-text-secondary block mb-1">{t({ en: 'HTTP Proxy', fr: 'Proxy HTTP' })}</label>
          <div className="flex gap-2 items-center">
            <Input
              type="text"
              value={proxyUrl}
              onChange={(e) => handleProxyUrlChange(e.target.value)}
              placeholder="http://proxy:8080"
              className="flex-1"
            />
            <Button
              variant="secondary"
              onClick={handleTestProxy}
              style={proxyTestSuccess ? { color: 'rgb(63, 185, 80)' } : undefined}
            >
              {proxyTestText}
            </Button>
          </div>
          {proxyTestError && <p className="text-xs text-red-500 mt-1">{proxyTestError}</p>}
          <label className="flex items-start justify-between gap-3 cursor-pointer mt-2">
            <div className="flex-1 min-w-0">
              <div className="text-xs text-text-secondary">
                {t({ en: 'Auto-detect proxy availability', fr: 'Détecter automatiquement la disponibilité du proxy' })}
              </div>
              <div className="text-xs text-text-muted mt-0.5">
                {t({
                  en: 'Check that the proxy is running before using it, and go direct when it is not. Useful when the same machine is used with and without the proxy.',
                  fr: 'Vérifie que le proxy est démarré avant de l’utiliser, et passe en connexion directe sinon. Utile quand la même machine est utilisée avec et sans le proxy.',
                })}
              </div>
            </div>
            <div className="flex-shrink-0">
              <Toggle enabled={proxyAutoDetect} onClick={handleToggleProxyAutoDetect} />
            </div>
          </label>
          <p className="text-xs text-text-muted mt-1">
            {t({
              en: 'Proxy server all OpenFox network requests (AI, model fetching, web search, terminal). Leave empty for direct connection.',
              fr: 'Passe toutes les requêtes réseau d’OpenFox par le serveur proxy (IA, téléchargement de modèles, recherche web, terminal). Laissez vide pour une connexion directe.',
            })}
          </p>
        </div>
      </div>
      <hr className="border-border" />
      <div>
        <h3 className="text-sm font-medium text-text-primary mb-3">
          {t({ en: 'Auto-Retry Patterns', fr: 'Modèles de nouvelle tentative automatique' })}
        </h3>
        <p className="text-sm text-text-muted mb-3">
          {t({
            en: 'Define regex patterns that, when matched against LLM responses mid-stream, trigger an automatic retry with a "continue" prompt. The content that triggered the match is preserved in the chat feed.',
            fr: 'Définissez des motifs regex qui, lorsqu’ils correspondent aux réponses du LLM en cours de diffusion, déclenchent une nouvelle tentative automatique avec une invite « continue ». Le contenu ayant déclenché la correspondance est conservé dans le fil.',
          })}
        </p>
        <RetryPatternsEditor value={retryPatterns} onChange={handleRetryPatternsChange} />
      </div>
      <hr className="border-border" />
      <SettingsToggle
        title={t({ en: 'Dynamic System Prompt', fr: 'Prompt système dynamique' })}
        description={t({
          en: 'Rebuild the system prompt on every turn. Recommended value: off.',
          fr: 'Reconstruit le prompt système à chaque tour. Valeur recommandée : désactivé.',
        })}
        enabled={localToggles.dynamicPrompt}
        onToggle={handleToggleDynamicSystemPrompt}
        boldTitle
      />
      <hr className="border-border" />
      <SettingsToggle
        title={t({ en: 'Caveman thinking', fr: 'Pensée caveman' })}
        description={t({
          en: 'Instruct the agent to reason in compressed, telegraphic fragments to cut thinking tokens. Experimental — may affect output quality.',
          fr: 'Demande à l’agent de raisonner en fragments télégraphiques pour réduire les jetons de réflexion. Expérimental — peut affecter la qualité des réponses.',
        })}
        enabled={localToggles.cavemanThinking}
        onToggle={handleToggleCavemanThinking}
        boldTitle
      />
      <hr className="border-border" />
      <SettingsToggle
        title={t({ en: 'Auto-continue on boot', fr: 'Reprise automatique au démarrage' })}
        description={t({
          en: 'When the server starts, automatically continue sessions that were running when it stopped. Responses cut off mid-generation receive the same "stream interrupted" reminder as a dropped LLM connection. Applies on the next start. Each continued session triggers one LLM call, so several running sessions will resume in parallel.',
          fr: 'Au démarrage du serveur, reprend automatiquement les sessions qui étaient en cours lors de son arrêt. Les réponses coupées en pleine génération reçoivent le même rappel « flux interrompu » qu’une connexion LLM perdue. S’applique au prochain démarrage. Chaque session reprise déclenche un appel LLM ; plusieurs sessions en cours reprendront donc en parallèle.',
        })}
        enabled={localToggles.autoContinueOnBoot}
        onToggle={handleToggleAutoContinueOnBoot}
        boldTitle
      />
    </div>
  )
}

function SettingsToggle({
  title,
  description,
  enabled,
  onToggle,
  boldTitle,
}: {
  title: string
  description: string
  enabled: boolean
  onToggle: () => void
  boldTitle?: boolean
}) {
  return (
    <label className="flex items-start justify-between gap-3 cursor-pointer">
      <div className="flex-1 min-w-0">
        <div className={`text-sm ${boldTitle ? 'font-medium' : ''} text-text-primary`}>{title}</div>
        <div className="text-sm text-text-muted mt-0.5">{description}</div>
      </div>
      <div className="flex-shrink-0">
        <Toggle enabled={enabled} onClick={onToggle} />
      </div>
    </label>
  )
}
