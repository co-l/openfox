import type { WorkflowStep } from '../../../lib/workflows-actions'
import type { AgentInfo } from '../../../lib/agents-actions'
import type { LocalizedString, PluginWorkflowStepTypeView } from '@shared/plugin.js'

export const NODE_W = 150
/** Baseline height of a one-line card with no description. */
export const NODE_H = 54
export const LINE_H = 11
export const SUB_LINE_H = 10
export const TITLE_LINE_H = 13
export const TITLE_FONT = 11
export const DESC_FONT = 8
export const SUB_FONT = 8
/** Average glyph width as a fraction of the font size (rough but stable). */
export const CHAR_WIDTH_RATIO = 0.56
export const NODE_PAD_X = 8
export const NODE_PAD_Y = 10
export const TERM_W = 80
export const TERM_H = 30
export const GAP_Y = 70
export const COL_GAP = 100
export const PAD = 50
export const BACK_MARGIN = 50
export const PORT_R = 4
/** Breathing room kept between a card and the viewBox edges. */
export const EDGE_PAD = 20

export const CONDITION_LABELS: Record<string, string> = {
  step_result: 'Result',
  metadata_all_match: 'Metadata match',
  metadata_all_in: 'Metadata in',
  always: 'otherwise',
}

export const CONDITION_TYPES = [
  { value: 'step_result', label: 'Step result is...' },
  { value: 'metadata_all_match', label: 'Metadata all match (key=value)' },
  { value: 'metadata_all_in', label: 'Metadata all in list' },
  { value: 'always', label: 'Always (fallback)' },
] as const

export const STEP_TYPES = [
  { value: 'agent', label: 'Agent' },
  { value: 'sub_agent', label: 'Sub-Agent' },
  { value: 'shell', label: 'Shell' },
  { value: 'user', label: 'User (pause)' },
  { value: 'parallel', label: 'Parallel' },
] as const

export interface StepTypeOption {
  value: string
  /** Localized label, so a plugin-contributed type reads correctly in FR. */
  label: LocalizedString
}

/**
 * Built-in step types plus every step type contributed by a plugin. Plugin
 * entries carry the `pluginType` id and the declarative parameter schema the
 * step panel renders generically — the core knows no plugin by name.
 */
export function getStepTypeOptions(pluginStepTypes: readonly PluginWorkflowStepTypeView[] = []): StepTypeOption[] {
  return [
    ...STEP_TYPES.map((s) => ({ value: s.value as string, label: { en: s.label, fr: s.label } })),
    ...pluginStepTypes.map((s) => ({ value: `plugin:${s.id}`, label: s.label })),
  ]
}

export interface LayoutNode {
  id: string
  type: 'step' | 'terminal'
  /** Full card title (step name, or the agent name when unnamed). */
  label: string
  /** Title pre-wrapped into as many lines as needed — never truncated. */
  titleLines?: string[]
  /** Agent / sub-agent running the step — rendered smaller under the label. */
  sublabel?: string
  /** Agent sub-label, wrapped in full when it is too long for one line. */
  sublabelLines?: string[]
  /** Step description in full, wrapped over as many lines as needed. */
  descLines?: string[]
  color?: string
  cx: number
  cy: number
  w: number
  h: number
}

/** Characters that fit on one line of a node at a given font size. */
export function charsPerLine(fontSize: number, width = NODE_W): number {
  return Math.max(4, Math.floor((width - 2 * NODE_PAD_X) / (fontSize * CHAR_WIDTH_RATIO)))
}

/**
 * Greedy word wrap that never truncates: the full text is always returned,
 * spread over as many lines as needed. A single over-long word gets broken.
 */
export function wrapText(text: string, maxChars: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (word.length > maxChars) {
      if (current) {
        lines.push(current)
        current = ''
      }
      for (let i = 0; i < word.length; i += maxChars) lines.push(word.slice(i, i + maxChars))
      continue
    }
    const candidate = current ? `${current} ${word}` : word
    if (candidate.length <= maxChars) {
      current = candidate
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines
}

/** Wrap a card title (full text, never truncated). */
export function wrapTitle(text: string, width = NODE_W): string[] {
  return wrapText(text, charsPerLine(TITLE_FONT, width))
}

/** Wrap a card description (full text, never truncated). */
export function wrapDescription(text: string, width = NODE_W): string[] {
  return wrapText(text, charsPerLine(DESC_FONT, width))
}

/** Height of a step node given its wrapped title / description. */
export function nodeHeight(titleLines: string[], hasSublabel: boolean, descLines?: string[]): number {
  const content = titleLines.length * TITLE_LINE_H + (hasSublabel ? SUB_LINE_H : 0) + (descLines?.length ?? 0) * LINE_H
  return Math.max(NODE_H, content + 2 * NODE_PAD_Y)
}

/** Distance (canvas units) under which a dragged card snaps onto another one. */
export const SNAP_THRESHOLD = 10

/**
 * Magnetic alignment: when a dragged card gets close to another card, pull its
 * center onto that card's center so the connecting arrow is dead straight
 * instead of a few pixels off.
 */
export function snapPosition(
  position: { x: number; y: number },
  others: ReadonlyArray<{ cx: number; cy: number }>,
  threshold = SNAP_THRESHOLD,
): { x: number; y: number } {
  let x = position.x
  let y = position.y
  let bestDx = Number.POSITIVE_INFINITY
  let bestDy = Number.POSITIVE_INFINITY
  for (const o of others) {
    const dx = Math.abs(o.cx - position.x)
    if (dx <= threshold && dx < bestDx) {
      bestDx = dx
      x = o.cx
    }
    const dy = Math.abs(o.cy - position.y)
    if (dy <= threshold && dy < bestDy) {
      bestDy = dy
      y = o.cy
    }
  }
  return { x: Math.round(x), y: Math.round(y) }
}

export interface LayoutEdge {
  from: string
  to: string
  label: string
  edgeKey: string
  direction: 'down' | 'back' | 'same'
  backEdgeIndex: number
  sameEdgeIndex: number
  fromPort: number
  toPort: number
}

export interface DragState {
  type: 'new' | 'reconnect-to' | 'reconnect-from'
  fromNodeId: string
  fixedTargetId?: string
  edgeKey?: string
  mouseX: number
  mouseY: number
}

export function resolveAgent(
  step: WorkflowStep,
  agentTypes: AgentInfo[],
  pluginStepTypes: readonly PluginWorkflowStepTypeView[] = [],
  locale: 'en' | 'fr' = 'en',
): { name: string; color: string } {
  if (step.type === 'agent') {
    const agent = agentTypes.find((a) => a.id === step.agentId)
    return { name: agent?.name ?? (step.agentId || 'Agent'), color: agent?.color || '#3b82f6' }
  }
  if (step.type === 'sub_agent') {
    const agent = agentTypes.find((a) => a.id === step.subAgentType)
    return { name: agent?.name ?? (step.subAgentType || 'Sub-Agent'), color: agent?.color || '#a855f7' }
  }
  if (step.type === 'user') {
    return { name: 'User', color: '#f59e0b' }
  }
  if (step.type === 'parallel') {
    return { name: 'Parallel', color: '#06b6d4' }
  }
  if (step.type === 'plugin') {
    const contributed = pluginStepTypes.find((s) => s.id === step.pluginType)
    // Plugin labels are localized pairs: resolve them for the active UI locale.
    const label = contributed ? (locale === 'fr' ? contributed.label.fr : contributed.label.en) : undefined
    return {
      name: label ?? step.pluginType ?? 'Plugin',
      color: contributed?.color || '#8b5cf6',
    }
  }
  return { name: 'Shell', color: '#22c55e' }
}

export interface TerminalPositions {
  start?: { x: number; y: number }
  done?: { x: number; y: number }
}

export function computeLayout(
  steps: WorkflowStep[],
  entryStep: string,
  startConditionLabel: string,
  agentTypes: AgentInfo[],
  terminalPositions?: TerminalPositions,
  pluginStepTypes: readonly PluginWorkflowStepTypeView[] = [],
  locale: 'en' | 'fr' = 'en',
) {
  const canvasW = BACK_MARGIN + PAD + NODE_W + COL_GAP + NODE_W + PAD + BACK_MARGIN
  const centerX = canvasW / 2
  const leftColCx = BACK_MARGIN + PAD + NODE_W / 2
  const rightColCx = BACK_MARGIN + PAD + NODE_W + COL_GAP + NODE_W / 2

  const nodes: LayoutNode[] = []
  const edges: LayoutEdge[] = []
  const posMap = new Map<string, { cx: number; cy: number; w: number; h: number }>()

  const leftSteps = steps.filter(
    (s) =>
      s.type === 'agent' || s.type === 'shell' || s.type === 'user' || s.type === 'parallel' || s.type === 'plugin',
  )
  const rightSteps = steps.filter((s) => s.type === 'sub_agent')
  const hasRight = rightSteps.length > 0
  const effectiveLeftCx = hasRight ? leftColCx : centerX
  const effectiveRightCx = leftSteps.length > 0 ? rightColCx : centerX

  const startCy = terminalPositions?.start?.y ?? PAD + TERM_H / 2
  const startCx = terminalPositions?.start?.x ?? effectiveLeftCx
  nodes.push({ id: '$start', type: 'terminal', label: 'Start', cx: startCx, cy: startCy, w: TERM_W, h: TERM_H })
  posMap.set('$start', { cx: startCx, cy: startCy, w: TERM_W, h: TERM_H })

  const addDoneNode = (cy: number) => {
    const doneCx = terminalPositions?.done?.x ?? effectiveLeftCx
    const doneCy = terminalPositions?.done?.y ?? cy
    nodes.push({ id: '$done', type: 'terminal', label: 'Done', cx: doneCx, cy: doneCy, w: TERM_W, h: TERM_H })
    posMap.set('$done', { cx: doneCx, cy: doneCy, w: TERM_W, h: TERM_H })
  }

  if (steps.length === 0) {
    const bottomY = startCy + TERM_H / 2 + GAP_Y * 2 + TERM_H / 2
    addDoneNode(bottomY)
    return { nodes, edges, width: canvasW, height: bottomY + TERM_H / 2 + PAD, minX: 0, minY: 0, posMap }
  }

  const startY = startCy + TERM_H / 2 + GAP_Y

  const describeStep = (step: WorkflowStep) => {
    const { name: agentName, color } = resolveAgent(step, agentTypes, pluginStepTypes, locale)
    const label = step.name?.trim() || agentName
    const titleLines = wrapTitle(label)
    const hasSublabel = agentName !== label
    const sublabelLines = hasSublabel ? wrapText(agentName, charsPerLine(SUB_FONT)) : undefined
    const descLines = step.description?.trim() ? wrapDescription(step.description) : undefined
    return { label, titleLines, sublabel: agentName, sublabelLines, descLines, color }
  }

  const placeColumn = (col: WorkflowStep[], cx: number) => {
    let cursor = startY
    col.forEach((step) => {
      const { label, titleLines, sublabel, sublabelLines, descLines, color } = describeStep(step)
      const h = nodeHeight(titleLines, !!sublabelLines?.length, descLines)
      const autoCy = cursor + h / 2
      const cy = step.position ? step.position.y : autoCy
      const nodeCx = step.position ? step.position.x : cx
      nodes.push({
        id: step.id,
        type: 'step',
        label,
        titleLines,
        sublabel: sublabelLines ? sublabel : undefined,
        sublabelLines,
        descLines,
        color,
        cx: nodeCx,
        cy,
        w: NODE_W,
        h,
      })
      posMap.set(step.id, { cx: nodeCx, cy, w: NODE_W, h })
      cursor += h + GAP_Y
    })
    return col.length > 0 ? cursor - GAP_Y : startCy + TERM_H / 2
  }
  const leftBot = placeColumn(leftSteps, effectiveLeftCx)
  const rightBot = placeColumn(rightSteps, effectiveRightCx)

  let maxRight = canvasW - PAD
  let maxBottom = Math.max(leftBot, rightBot)
  let minLeft = Infinity
  let minTop = Infinity
  for (const node of nodes) {
    maxRight = Math.max(maxRight, node.cx + node.w / 2)
    maxBottom = Math.max(maxBottom, node.cy + node.h / 2)
    minLeft = Math.min(minLeft, node.cx - node.w / 2)
    minTop = Math.min(minTop, node.cy - node.h / 2)
  }

  // A card can be dropped anywhere, including left of / above the origin. The
  // viewBox is allowed to start on negative coordinates so nothing is clipped
  // (otherwise the canvas edge acts as an invisible wall).
  const viewX = Math.min(0, minLeft - EDGE_PAD)
  const viewY = Math.min(0, minTop - EDGE_PAD)
  const canvasWidth = Math.max(canvasW, maxRight + PAD + BACK_MARGIN - viewX)

  const bottomY = maxBottom + GAP_Y + TERM_H / 2

  addDoneNode(bottomY)

  interface RawEdge {
    from: string
    to: string
    label: string
    edgeKey: string
    direction: 'down' | 'back' | 'same'
    backEdgeIndex: number
  }
  const rawEdges: RawEdge[] = []

  if (entryStep && posMap.has(entryStep)) {
    rawEdges.push({
      from: '$start',
      to: entryStep,
      label: startConditionLabel,
      edgeKey: 'start',
      direction: 'down',
      backEdgeIndex: 0,
    })
  }

  let backIdx = 0
  for (const step of steps) {
    step.transitions.forEach((t, ti) => {
      if (!t.goto || !posMap.has(t.goto)) return
      const fp = posMap.get(step.id)!
      const tp = posMap.get(t.goto)!
      const condLabel =
        t.when.type === 'step_result'
          ? `${t.when.result}`
          : t.when.type === 'metadata_all_match'
            ? `${t.when.key ?? '?'}=${t.when.value ?? '?'}`
            : t.when.type === 'metadata_all_in'
              ? `${t.when.key ?? '?'} in [${t.when.values?.join(',') ?? '?'}]`
              : (CONDITION_LABELS[t.when.type] ?? t.when.type)
      const isSelf = step.id === t.goto
      let dir: 'down' | 'back' | 'same'
      if (isSelf) dir = 'back'
      else if (tp.cy > fp.cy + 1) dir = 'down'
      else if (tp.cy < fp.cy - 1) dir = 'back'
      else dir = 'same'
      rawEdges.push({
        from: step.id,
        to: t.goto,
        label: condLabel,
        edgeKey: `${step.id}:${ti}`,
        direction: dir,
        backEdgeIndex: dir === 'back' ? backIdx++ : 0,
      })
    })
  }

  const outCount = new Map<string, number>()
  const inCount = new Map<string, number>()
  const outIdx = new Map<string, number>()
  const inIdx = new Map<string, number>()
  for (const e of rawEdges) {
    if (e.direction !== 'down') continue
    outCount.set(e.from, (outCount.get(e.from) ?? 0) + 1)
    inCount.set(e.to, (inCount.get(e.to) ?? 0) + 1)
  }
  const samePairCount = new Map<string, number>()
  const samePairIdx = new Map<string, number>()
  for (const e of rawEdges) {
    if (e.direction !== 'same') continue
    const pairKey = [e.from, e.to].sort().join('|')
    samePairCount.set(pairKey, (samePairCount.get(pairKey) ?? 0) + 1)
  }

  for (const e of rawEdges) {
    if (e.direction === 'back' || e.direction === 'same') {
      let sei = 0
      if (e.direction === 'same') {
        const pairKey = [e.from, e.to].sort().join('|')
        sei = samePairIdx.get(pairKey) ?? 0
        samePairIdx.set(pairKey, sei + 1)
      }
      edges.push({ ...e, fromPort: 0, toPort: 0, sameEdgeIndex: sei })
      continue
    }
    const oc = outCount.get(e.from) ?? 1
    const ic = inCount.get(e.to) ?? 1
    const oi = outIdx.get(e.from) ?? 0
    const ii = inIdx.get(e.to) ?? 0
    outIdx.set(e.from, oi + 1)
    inIdx.set(e.to, ii + 1)
    const fp = oc === 1 ? 0 : -0.6 + (1.2 * oi) / (oc - 1)
    const tp = ic === 1 ? 0 : -0.6 + (1.2 * ii) / (ic - 1)
    edges.push({ ...e, fromPort: fp, toPort: tp, sameEdgeIndex: 0 })
  }

  return {
    nodes,
    edges,
    width: canvasWidth,
    height: bottomY + TERM_H / 2 + PAD - viewY,
    minX: viewX,
    minY: viewY,
    posMap,
  }
}
