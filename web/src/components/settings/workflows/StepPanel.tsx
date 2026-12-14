import type { WorkflowStep, TemplateVariable, ParallelChildStep } from '../../../lib/workflows-actions'
import type { AgentInfo } from '../../../lib/agents-actions'
import type { ScriptInfo } from '../../../lib/scripts-actions'
import type { PluginWorkflowStepParameter, PluginWorkflowStepTypeView } from '@shared/plugin.js'
import { resolveAgent, getStepTypeOptions } from './layout'
import { AutoTextarea } from './AutoTextarea'
import { Tooltip } from '../../shared/Tooltip'
import { useT } from '../../../hooks/useT'
import { useLocaleStore } from '../../../stores/locale'

const inputClass =
  'w-full px-2 py-1.5 bg-bg-tertiary border border-border rounded text-sm focus:outline-none focus:ring-1 focus:ring-accent-primary'
const selectClass =
  'w-full px-2 py-1.5 bg-bg-tertiary border border-border rounded text-sm focus:outline-none focus:ring-1 focus:ring-accent-primary'
const labelClass = 'block text-[11px] text-text-secondary mb-0.5'

/** Slugify a child id so it stays addressable as a stepOutput key ([a-z0-9-]). */
function slugifyChildId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

function TemplateVariablesHint({
  variables,
  onInsert,
}: {
  variables: TemplateVariable[]
  onInsert: (name: string) => void
}) {
  if (variables.length === 0) return null
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {variables.map((v) => (
        <Tooltip key={v.name} content={v.description} delay={0} triggerClassName="inline-flex">
          <button
            type="button"
            onClick={() => onInsert(v.name)}
            className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-bg-primary border border-border text-text-secondary hover:text-accent-primary hover:border-accent-primary/40 transition-colors"
          >
            {`{{${v.name}}}`}
          </button>
        </Tooltip>
      ))}
    </div>
  )
}

function PromptField({
  value,
  rows,
  placeholder,
  variables,
  onValueChange,
  onInsert,
}: {
  value: string
  rows: number
  placeholder: string
  variables: TemplateVariable[]
  onValueChange: (value: string) => void
  onInsert: (name: string) => void
}) {
  const t = useT()
  return (
    <div>
      <label className={labelClass}>{t({ en: 'Prompt', fr: 'Invite' })}</label>
      <AutoTextarea
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        rows={rows}
        className={`${inputClass} resize-none text-xs`}
        placeholder={placeholder}
      />
      <TemplateVariablesHint variables={variables} onInsert={onInsert} />
    </div>
  )
}

function SubAgentTypeSelect({
  value,
  agentTypes,
  onChange,
}: {
  value: string
  agentTypes: AgentInfo[]
  onChange: (id: string) => void
}) {
  const t = useT()
  return (
    <div>
      <label className={labelClass}>{t({ en: 'Sub-Agent Type', fr: 'Type de sous-agent' })}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
        <option value="">{t({ en: '— select —', fr: '— sélectionner —' })}</option>
        {agentTypes
          .filter((a) => a.subagent)
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
      </select>
    </div>
  )
}

function ScriptSelect({
  value,
  scripts,
  onChange,
}: {
  value: string | undefined
  scripts: ScriptInfo[]
  onChange: (scriptId: string | undefined) => void
}) {
  const t = useT()
  return (
    <div>
      <label className={labelClass}>{t({ en: 'Script', fr: 'Script' })}</label>
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || undefined)}
        className={`${selectClass} text-xs`}
      >
        <option value="">{t({ en: 'None (inline command)', fr: 'Aucun (commande libre)' })}</option>
        {scripts.map((script) => (
          <option key={script.id} value={script.id}>
            {script.name}
          </option>
        ))}
      </select>
    </div>
  )
}

function TimeoutField({ value, onChange }: { value: number; onChange: (ms: number) => void }) {
  const t = useT()
  return (
    <div>
      <label className={labelClass}>{t({ en: 'Timeout (ms)', fr: 'Délai (ms)' })}</label>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`${inputClass} font-mono text-xs`}
      />
    </div>
  )
}

function SuccessCodesField({ value, onValueChange }: { value: number[]; onValueChange: (codes: number[]) => void }) {
  const t = useT()
  return (
    <div>
      <label className={labelClass}>{t({ en: 'Success Codes', fr: 'Codes de succès' })}</label>
      <input
        value={value.join(', ')}
        onChange={(e) =>
          onValueChange(
            e.target.value
              .split(',')
              .map((s) => Number(s.trim()))
              .filter((n) => !isNaN(n)),
          )
        }
        className={`${inputClass} font-mono text-xs`}
      />
    </div>
  )
}

/** Seed a plugin step's config from the step type's declared parameter defaults. */
function buildDefaultPluginConfig(
  stepType: PluginWorkflowStepTypeView,
  existing?: Record<string, unknown>,
): Record<string, unknown> {
  const config: Record<string, unknown> = {}
  for (const parameter of stepType.parameters) {
    if (existing && existing[parameter.key] !== undefined) {
      config[parameter.key] = existing[parameter.key]
    } else if (parameter.default !== undefined) {
      config[parameter.key] = parameter.default
    }
  }
  return config
}

/** Generic editor for one declarative plugin step parameter. */
function PluginParameterField({
  parameter,
  value,
  variables,
  onChange,
}: {
  parameter: PluginWorkflowStepParameter
  value: unknown
  variables: TemplateVariable[]
  onChange: (next: unknown) => void
}) {
  const t = useT()
  const label = t(parameter.label)
  const description = parameter.description ? t(parameter.description) : undefined
  // The executor exposes dotted names (`stepOutput.stdout`, `params.foo`) that the
  // /api/templates/variables list only carries as their flat root, so match on the
  // prefix too and insert the exact name the plugin declared.
  const offered: TemplateVariable[] = parameter.templateVariables
    ? parameter.templateVariables.map((declared) => {
        const root = declared.split('.')[0] ?? declared
        const match = variables.find((v) => v.name === declared || v.name === root)
        return { name: declared, description: match?.description ?? declared }
      })
    : []

  const insertHint = (name: string) => {
    onChange(`${typeof value === 'string' ? value : ''}{{${name}}}`)
  }

  return (
    <div>
      <label className={labelClass}>{label}</label>
      {parameter.type === 'boolean' ? (
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
          className="accent-accent-primary"
        />
      ) : parameter.type === 'select' ? (
        <select value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={selectClass}>
          {!parameter.required && <option value="">{t({ en: '— none —', fr: '— aucun —' })}</option>}
          {(parameter.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {t(option.label)}
            </option>
          ))}
        </select>
      ) : parameter.type === 'textarea' ? (
        <AutoTextarea
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          rows={4}
          className={`${inputClass} resize-none text-xs`}
          placeholder={description ?? ''}
        />
      ) : (
        <input
          type={parameter.type === 'number' ? 'number' : 'text'}
          value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
          onChange={(e) => onChange(parameter.type === 'number' ? Number(e.target.value) : e.target.value)}
          className={`${inputClass} text-xs`}
          placeholder={description ?? ''}
        />
      )}
      {description && parameter.type !== 'textarea' && (
        <p className="text-[10px] text-text-muted mt-0.5">{description}</p>
      )}
      {offered.length > 0 && <TemplateVariablesHint variables={offered} onInsert={insertHint} />}
    </div>
  )
}

export function StepPanel({
  step,
  isEntry,
  agentTypes,
  pluginStepTypes = [],
  scripts,
  transitionCount,
  templateVariables,
  onUpdate,
  onRemove,
  onSetEntry,
}: {
  step: WorkflowStep
  isEntry: boolean
  agentTypes: AgentInfo[]
  pluginStepTypes?: PluginWorkflowStepTypeView[]
  scripts: ScriptInfo[]
  transitionCount: number
  templateVariables: TemplateVariable[]
  onUpdate: (step: WorkflowStep) => void
  onRemove: () => void
  onSetEntry: () => void
}) {
  const t = useT()
  const locale = useLocaleStore((state) => state.locale)
  const { color, name: agentName } = resolveAgent(step, agentTypes, pluginStepTypes, locale)

  const updateChild = (index: number, patch: Partial<ParallelChildStep>) => {
    const children = [...(step.children ?? [])]
    const child = children[index]
    if (!child) return
    let next: ParallelChildStep = { ...child, ...patch }
    // Keep ids addressable: slugify a rename (spaces/special chars are not
    // valid stepOutput keys) and auto-suffix a collision with a sibling
    if (patch.id !== undefined && patch.id !== child.id) {
      const slugged = slugifyChildId(patch.id) || `child-${index + 1}`
      const siblingIds = children.filter((_, i) => i !== index).map((c) => c.id)
      let id = slugged
      if (siblingIds.includes(id)) {
        let n = 2
        id = `${slugged}-${n}`
        while (siblingIds.includes(id)) {
          n += 1
          id = `${slugged}-${n}`
        }
      }
      next = { ...next, id }
    }
    // A type switch drops the previous type's fields
    if (patch.type !== undefined && patch.type !== child.type) {
      next =
        patch.type === 'shell'
          ? { id: next.id, type: 'shell', command: next.command ?? '' }
          : { id: next.id, type: 'sub_agent', subAgentType: next.subAgentType ?? '' }
    }
    children[index] = next
    onUpdate({ ...step, children })
  }

  const removeChild = (index: number) => {
    onUpdate({ ...step, children: (step.children ?? []).filter((_, i) => i !== index) })
  }

  const addChild = () => {
    const children = [...(step.children ?? [])]
    const taken = new Set(children.map((c) => c.id))
    let n = 1
    let id = `child-${n}`
    while (taken.has(id)) {
      n += 1
      id = `child-${n}`
    }
    onUpdate({ ...step, children: [...children, { id, type: 'shell', command: '' }] })
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span
            className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
            style={{ backgroundColor: color + '20', color }}
          >
            {agentName}
          </span>
          {isEntry && (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-accent-primary/15 text-accent-primary">
              {t({ en: 'Entry', fr: 'Entrée' })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {!isEntry && (
            <button onClick={onSetEntry} className="p-1 rounded text-text-muted hover:text-accent-primary text-xs">
              {t({ en: 'Set entry', fr: 'Définir comme entrée' })}
            </button>
          )}
          <button onClick={onRemove} className="p-1 rounded text-text-muted hover:text-accent-error text-xs">
            {t({ en: 'Delete', fr: 'Supprimer' })}
          </button>
        </div>
      </div>

      <div>
        <label className={labelClass}>{t({ en: 'Name', fr: 'Nom' })}</label>
        <input
          value={step.name}
          onChange={(e) => onUpdate({ ...step, name: e.target.value })}
          placeholder={t({ en: 'Step name', fr: 'Nom de l’étape' })}
          className={inputClass}
        />
      </div>

      <div>
        <label className={labelClass}>{t({ en: 'Description', fr: 'Description' })}</label>
        <AutoTextarea
          value={step.description ?? ''}
          onChange={(e) => onUpdate({ ...step, description: e.target.value || undefined })}
          rows={3}
          placeholder={t({ en: 'Shown under the name in the diagram', fr: 'Affiché sous le nom dans le diagramme' })}
          className={`${inputClass} resize-none text-xs`}
        />
      </div>

      <div>
        <label className={labelClass}>{t({ en: 'Type', fr: 'Type' })}</label>
        <select
          value={step.type === 'plugin' ? `plugin:${step.pluginType ?? ''}` : step.type}
          onChange={(e) => {
            const raw = e.target.value
            const contributed = raw.startsWith('plugin:')
              ? pluginStepTypes.find((s) => `plugin:${s.id}` === raw)
              : undefined
            if (contributed) {
              const next: WorkflowStep = {
                ...step,
                type: 'plugin',
                phase: 'build',
                pluginType: contributed.id,
                name: step.name?.trim() ? step.name : contributed.label.en,
                config: buildDefaultPluginConfig(contributed, step.config),
              }
              delete next.agentId
              delete next.subAgentType
              delete next.prompt
              delete next.nudgePrompt
              delete next.command
              delete next.scriptId
              delete next.timeout
              delete next.successExitCodes
              delete next.children
              delete next.maxConcurrency
              onUpdate(next)
              return
            }
            const newType = raw as WorkflowStep['type']
            const phase = newType === 'sub_agent' ? 'verification' : 'build'
            let next: WorkflowStep
            if (newType === 'agent') {
              const agent = agentTypes.find((a) => !a.subagent)
              next = {
                ...step,
                type: newType,
                phase,
                agentId: agent?.id ?? 'builder',
                name: agent?.name ?? t({ en: 'Agent', fr: 'Agent' }),
              }
            } else if (newType === 'sub_agent') {
              const agent = agentTypes.find((a) => a.subagent)
              next = {
                ...step,
                type: newType,
                phase,
                subAgentType: agent?.id ?? '',
                name: agent?.name ?? t({ en: 'Sub-Agent', fr: 'Sous-agent' }),
              }
            } else if (newType === 'user') {
              next = { ...step, type: newType, phase, name: t({ en: 'User', fr: 'Utilisateur' }) }
            } else if (newType === 'parallel') {
              next = {
                ...step,
                type: newType,
                phase,
                name: t({ en: 'Parallel', fr: 'Parallèle' }),
                children: step.children ?? [],
              }
              // Parallel owns only children + maxConcurrency — drop other types' fields
              delete next.agentId
              delete next.subAgentType
              delete next.prompt
              delete next.command
              delete next.timeout
              delete next.successExitCodes
            } else {
              next = { ...step, type: newType, phase, name: t({ en: 'Shell', fr: 'Shell' }) }
            }
            // Leaving parallel drops the parallel-only fields
            if (step.type === 'parallel' && newType !== 'parallel') {
              delete next.children
              delete next.maxConcurrency
            }
            // Leaving a plugin step drops the step type id but keeps `config`:
            // it may hold a long textarea, and switching back re-uses it.
            if (step.type === 'plugin' && newType !== 'plugin') {
              delete next.pluginType
            }
            onUpdate(next)
          }}
          className={selectClass}
        >
          {/* A step whose contributing plugin is gone has no matching option:
              show it explicitly instead of letting the browser display "Agent". */}
          {step.type === 'plugin' && !pluginStepTypes.some((s) => s.id === step.pluginType) && (
            <option value={`plugin:${step.pluginType ?? ''}`} disabled>
              {t({
                en: `${step.pluginType ?? 'plugin'} (plugin missing)`,
                fr: `${step.pluginType ?? 'plugin'} (plugin absent)`,
              })}
            </option>
          )}
          {getStepTypeOptions(pluginStepTypes).map((option) => (
            <option key={option.value} value={option.value}>
              {t(option.label)}
            </option>
          ))}
        </select>
      </div>

      {step.type === 'agent' && (
        <div>
          <label className={labelClass}>{t({ en: 'Agent Type', fr: 'Type d’agent' })}</label>
          <select
            value={step.agentId ?? 'builder'}
            onChange={(e) => {
              const agent = agentTypes.find((a) => a.id === e.target.value)
              onUpdate({
                ...step,
                agentId: e.target.value,
                name: agent?.name ?? e.target.value,
              })
            }}
            className={selectClass}
          >
            {agentTypes
              .filter((a) => !a.subagent)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </div>
      )}

      {step.type === 'sub_agent' && (
        <SubAgentTypeSelect
          value={step.subAgentType ?? ''}
          agentTypes={agentTypes}
          onChange={(id) => {
            const agent = agentTypes.find((a) => a.id === id)
            onUpdate({ ...step, subAgentType: id, name: agent?.name ?? id })
          }}
        />
      )}

      {(step.type === 'agent' || step.type === 'sub_agent') && (
        <>
          <PromptField
            value={step.prompt ?? ''}
            rows={6}
            placeholder={t({ en: 'Injected on first entry...', fr: 'Injecté à la première entrée...' })}
            variables={templateVariables}
            onValueChange={(v) => onUpdate({ ...step, prompt: v || undefined })}
            onInsert={(name) => onUpdate({ ...step, prompt: (step.prompt ?? '') + `{{${name}}}` })}
          />
          <div>
            <label className={labelClass}>{t({ en: 'Nudge Prompt', fr: 'Invite de relance' })}</label>
            <AutoTextarea
              value={step.nudgePrompt ?? ''}
              onChange={(e) => onUpdate({ ...step, nudgePrompt: e.target.value || undefined })}
              rows={4}
              className={`${inputClass} resize-none text-xs`}
              placeholder={t({ en: 'Injected on re-entry...', fr: 'Injecté à chaque ré-entrée...' })}
            />
            <TemplateVariablesHint
              variables={templateVariables}
              onInsert={(name) => onUpdate({ ...step, nudgePrompt: (step.nudgePrompt ?? '') + `{{${name}}}` })}
            />
          </div>
        </>
      )}

      {step.type === 'shell' && (
        <>
          <div>
            <ScriptSelect
              value={step.scriptId}
              scripts={scripts}
              onChange={(scriptId) => onUpdate({ ...step, scriptId })}
            />
            <p className="text-[10px] text-text-muted mt-0.5">
              {t({
                en: 'A stored script runs instead of the inline command below.',
                fr: 'Un script enregistré s’exécute à la place de la commande ci-dessous.',
              })}
            </p>
          </div>
          <div>
            <label className={labelClass}>
              {t({ en: 'Command', fr: 'Commande' })}
              {step.scriptId && <span className="text-text-muted"> {t({ en: '(ignored)', fr: '(ignorée)' })}</span>}
            </label>
            <AutoTextarea
              value={step.command ?? ''}
              onChange={(e) => onUpdate({ ...step, command: e.target.value })}
              rows={2}
              className={`${inputClass} font-mono text-xs resize-none`}
              placeholder="cd {{workdir}} && npm run lint"
            />
            <TemplateVariablesHint
              variables={templateVariables}
              onInsert={(name) => onUpdate({ ...step, command: (step.command ?? '') + `{{${name}}}` })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <TimeoutField value={step.timeout ?? 60000} onChange={(ms) => onUpdate({ ...step, timeout: ms })} />
            <SuccessCodesField
              value={step.successExitCodes ?? [0]}
              onValueChange={(codes) => onUpdate({ ...step, successExitCodes: codes })}
            />
          </div>
        </>
      )}

      {step.type === 'plugin' &&
        (() => {
          const stepType = pluginStepTypes.find((s) => s.id === step.pluginType)
          if (!stepType) {
            return (
              <p className="text-[11px] text-text-muted">
                {t({
                  en: `Plugin step type "${step.pluginType ?? ''}" is not available. Enable the plugin that provides it.`,
                  fr: `Le type d'étape "${step.pluginType ?? ''}" n'est pas disponible. Activez le plugin qui le fournit.`,
                })}
              </p>
            )
          }
          return (
            <div className="space-y-2">
              {stepType.description && <p className="text-[11px] text-text-muted">{t(stepType.description)}</p>}
              {stepType.parameters.map((parameter) => (
                <PluginParameterField
                  key={parameter.key}
                  parameter={parameter}
                  value={step.config?.[parameter.key]}
                  variables={templateVariables}
                  onChange={(next) =>
                    onUpdate({
                      ...step,
                      config: { ...(step.config ?? {}), [parameter.key]: next },
                    })
                  }
                />
              ))}
            </div>
          )
        })()}

      {step.type === 'parallel' && (
        <div className="space-y-2">
          <div>
            <label className={labelClass}>{t({ en: 'Max concurrency', fr: 'Concurrence max' })}</label>
            <input
              type="number"
              value={step.maxConcurrency ?? ''}
              onChange={(e) =>
                onUpdate({
                  ...step,
                  maxConcurrency: e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
              placeholder={t({ en: 'all children', fr: 'tous les enfants' })}
              className={`${inputClass} font-mono text-xs`}
            />
          </div>

          {(step.children ?? []).map((child, index) => (
            <div key={`${child.id}-${index}`} className="border border-border/60 rounded p-2 space-y-2">
              <div className="flex items-center gap-2">
                <input
                  value={child.id}
                  onChange={(e) => updateChild(index, { id: e.target.value })}
                  aria-label={t({ en: 'Child ID', fr: 'ID de l’étape enfant' })}
                  placeholder={t({ en: 'Child ID', fr: 'ID de l’étape enfant' })}
                  className={`${inputClass} font-mono text-xs flex-1`}
                />
                <select
                  value={child.type}
                  onChange={(e) => updateChild(index, { type: e.target.value as ParallelChildStep['type'] })}
                  className={`${selectClass} w-28`}
                >
                  <option value="sub_agent">{t({ en: 'Sub-Agent', fr: 'Sous-agent' })}</option>
                  <option value="shell">{t({ en: 'Shell', fr: 'Shell' })}</option>
                </select>
                <button
                  onClick={() => removeChild(index)}
                  className="p-1 rounded text-text-muted hover:text-accent-error text-xs"
                >
                  {t({ en: 'Delete', fr: 'Supprimer' })}
                </button>
              </div>

              {child.type === 'sub_agent' && (
                <>
                  <SubAgentTypeSelect
                    value={child.subAgentType ?? ''}
                    agentTypes={agentTypes}
                    onChange={(id) => updateChild(index, { subAgentType: id })}
                  />
                  <PromptField
                    value={child.prompt ?? ''}
                    rows={3}
                    placeholder={t({ en: 'Child prompt…', fr: 'Invite de l’étape enfant…' })}
                    variables={templateVariables}
                    onValueChange={(v) => updateChild(index, { prompt: v || undefined })}
                    onInsert={(name) => updateChild(index, { prompt: (child.prompt ?? '') + `{{${name}}}` })}
                  />
                </>
              )}

              {child.type === 'shell' && (
                <>
                  <ScriptSelect
                    value={child.scriptId}
                    scripts={scripts}
                    onChange={(scriptId) => updateChild(index, { scriptId })}
                  />
                  <div>
                    <label className={labelClass}>{t({ en: 'Command', fr: 'Commande' })}</label>
                    <AutoTextarea
                      value={child.command ?? ''}
                      onChange={(e) => updateChild(index, { command: e.target.value })}
                      rows={2}
                      className={`${inputClass} font-mono text-xs resize-none`}
                      placeholder={t({ en: 'npm run lint', fr: 'npm run lint' })}
                    />
                    <TemplateVariablesHint
                      variables={templateVariables}
                      onInsert={(name) => updateChild(index, { command: (child.command ?? '') + `{{${name}}}` })}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <TimeoutField
                      value={child.timeout ?? 60000}
                      onChange={(ms) => updateChild(index, { timeout: ms })}
                    />
                    <SuccessCodesField
                      value={child.successExitCodes ?? [0]}
                      onValueChange={(codes) => updateChild(index, { successExitCodes: codes })}
                    />
                  </div>
                </>
              )}
            </div>
          ))}

          <button
            onClick={addChild}
            className="w-full px-2 py-1 rounded text-xs border border-dashed border-border text-text-secondary hover:text-accent-primary hover:border-accent-primary/40"
          >
            {t({ en: 'Add child step', fr: 'Ajouter une étape enfant' })}
          </button>
        </div>
      )}

      <div>
        <label className={labelClass}>{t({ en: 'Sub-group', fr: 'Sous-groupe' })}</label>
        <input
          value={step.subGroup ?? ''}
          onChange={(e) => onUpdate({ ...step, subGroup: e.target.value || undefined })}
          placeholder="e.g. build, verify, review"
          className={inputClass}
        />
      </div>

      <div className="pt-1 border-t border-border/50">
        <p className="text-text-muted text-[10px]">
          {t(
            {
              en: {
                one: '{{count}} outgoing transition — drag from the bottom port to connect.',
                other: '{{count}} outgoing transitions — drag from the bottom port to connect.',
              },
              fr: {
                one: '{{count}} transition sortante — faites glisser depuis le port du bas pour connecter.',
                other: '{{count}} transitions sortantes — faites glisser depuis le port du bas pour connecter.',
              },
            },
            { count: transitionCount },
          )}
        </p>
      </div>
    </div>
  )
}
