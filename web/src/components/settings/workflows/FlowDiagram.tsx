import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import type { WorkflowStep } from '../../../lib/workflows-actions'
import type { AgentInfo } from '../../../lib/agents-actions'
import type { PluginWorkflowStepTypeView } from '@shared/plugin.js'
import {
  computeLayout,
  LINE_H,
  SUB_LINE_H,
  TITLE_LINE_H,
  NODE_PAD_Y,
  PORT_R,
  snapPosition,
  type LayoutEdge,
  type LayoutNode,
  type DragState,
} from './layout'
import { useT } from '../../../hooks/useT'
import { useLocaleStore } from '../../../stores/locale'

const MIN_ZOOM = 0.4
const MAX_ZOOM = 3
export const ZOOM_STEP = 1.15

export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

interface FlowDiagramProps {
  steps: WorkflowStep[]
  entryStep: string
  selectedNodeId: string | null
  selectedEdgeKey: string | null
  startConditionLabel: string
  agentTypes: AgentInfo[]
  /** Step types contributed by plugins, rendered from their declarative schema. */
  pluginStepTypes?: PluginWorkflowStepTypeView[]
  isReadOnly: boolean
  onSelectNode: (id: string | null) => void
  /** Persist a manually dragged card position (canvas units). */
  onMoveStep?: (id: string, position: { x: number; y: number }) => void
  /** Drop every manual position and fall back to the automatic layout. */
  onResetPositions?: () => void
  /** Persist a dragged Start / Done pill position. */
  onMoveTerminal?: (which: 'start' | 'done', position: { x: number; y: number }) => void
  terminalPositions?: { start?: { x: number; y: number }; done?: { x: number; y: number } }
  onSelectEdge: (key: string | null) => void
  onRemoveStep: (id: string) => void
  onCreateTransition: (fromNodeId: string, toNodeId: string) => void
  onReconnectTo: (edgeKey: string, newTarget: string) => void
  onReconnectFrom: (edgeKey: string, newSourceId: string) => void
  onDeleteTransition: (edgeKey: string) => void
}

export function FlowDiagram({
  steps,
  entryStep,
  selectedNodeId,
  selectedEdgeKey,
  startConditionLabel,
  agentTypes,
  pluginStepTypes = [],
  isReadOnly,
  onSelectNode,
  onMoveStep,
  onResetPositions,
  onMoveTerminal,
  terminalPositions,
  onSelectEdge,
  onRemoveStep,
  onCreateTransition,
  onReconnectTo,
  onReconnectFrom,
  onDeleteTransition,
}: FlowDiagramProps) {
  const t = useT()
  const locale = useLocaleStore((state) => state.locale)
  const svgRef = useRef<SVGSVGElement>(null)
  const dragEndedRef = useRef(false)
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null)
  const [dragState, setDragState] = useState<DragState | null>(null)
  const [dragHoverTarget, setDragHoverTarget] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isPanning, setIsPanning] = useState(false)
  const panStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(null)
  // Set once the pointer actually travelled during a pan, so the click that
  // follows the mouseup does not clear the current selection.
  const panMovedRef = useRef(false)
  const [nodeDrag, setNodeDrag] = useState<{ ids: string[]; dx: number; dy: number } | null>(null)
  // Cards picked with Ctrl/Cmd+click; they move together on the next drag.
  const [multiSelectedIds, setMultiSelectedIds] = useState<string[]>([])
  const hasManualPositions = steps.some((s) => s.position) || !!terminalPositions?.start || !!terminalPositions?.done
  const nodeDragMovedRef = useRef(false)
  // Set when a drag actually moved the card, so the click that follows the
  // mouseup does not re-select (or unselect) the step.
  const suppressClickRef = useRef(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const { nodes, edges, width, height, minX, minY, posMap } = useMemo(
    () => computeLayout(steps, entryStep, startConditionLabel, agentTypes, terminalPositions, pluginStepTypes, locale),
    [steps, entryStep, startConditionLabel, agentTypes, terminalPositions, pluginStepTypes, locale],
  )

  // The canvas is infinite: dropping a card left of / above the origin extends
  // the viewBox backwards. Shift the pan by the same amount so nothing visually
  // jumps (the card stays exactly where it was dropped).
  const prevOriginRef = useRef<{ minX: number; minY: number } | null>(null)
  useEffect(() => {
    const prev = prevOriginRef.current
    prevOriginRef.current = { minX, minY }
    if (!prev || nodeDrag) return
    const dx = minX - prev.minX
    const dy = minY - prev.minY
    if (dx === 0 && dy === 0) return
    setPan((p) => ({ x: p.x - dx * zoom, y: p.y - dy * zoom }))
  }, [minX, minY, nodeDrag, zoom])

  const getSVGPoint = useCallback((e: React.MouseEvent | MouseEvent) => {
    const svg = svgRef.current
    if (!svg) return { x: 0, y: 0 }
    const ctm = svg.getScreenCTM()?.inverse()
    const pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    if (ctm && typeof pt.matrixTransform === 'function') {
      const svgPt = pt.matrixTransform(ctm)
      return { x: svgPt.x, y: svgPt.y }
    }
    const rect = svg.getBoundingClientRect()
    const vb = svg.viewBox.baseVal
    if (!rect.width || !rect.height) return { x: 0, y: 0 }
    return {
      x: vb.x + ((e.clientX - rect.left) * vb.width) / rect.width,
      y: vb.y + ((e.clientY - rect.top) * vb.height) / rect.height,
    }
  }, [])

  const isValidTarget = useCallback(
    (nodeId: string): boolean => {
      if (!nodeId || !dragState) return false
      if (nodeId === '$start') return false
      if (dragState.type === 'reconnect-from') {
        return nodeId !== '$done'
      }
      return true
    },
    [dragState],
  )

  // Alignment guides shown while a dragged card is magnetically snapped.
  const [guides, setGuides] = useState<{ x?: number; y?: number } | null>(null)

  const nodeDragStartRef = useRef<{
    kind: 'steps' | 'terminal'
    ids: string[]
    id: string
    startCx: number
    startCy: number
    clientX: number
    clientY: number
    scale: number
    starts: Record<string, { x: number; y: number }>
  } | null>(null)

  const startNodeDrag = useCallback(
    (ev: React.MouseEvent, node: LayoutNode) => {
      if (isReadOnly) return
      // macOS turns Ctrl+left-click into a secondary click (button 2), so the
      // primary-button guard has to accept that combination too.
      const macCtrlClick = ev.button === 2 && ev.ctrlKey
      if (ev.button !== 0 && !macCtrlClick) return
      ev.stopPropagation()
      ev.preventDefault()
      nodeDragMovedRef.current = false

      const additive = ev.metaKey || ev.ctrlKey || ev.shiftKey || macCtrlClick
      if (additive) {
        // Modifier click only toggles membership: no drag, no selection reset.
        setMultiSelectedIds((prev) =>
          prev.includes(node.id) ? prev.filter((id) => id !== node.id) : [...prev, node.id],
        )
        // The click that follows must not toggle again; the click handler
        // ignores modified clicks entirely, so no suppression flag is needed.
        return
      }

      const ids = multiSelectedIds.includes(node.id) ? multiSelectedIds : [node.id]
      if (ids === multiSelectedIds && multiSelectedIds.length === 0) return
      if (ids.length === 0) return
      if (ids !== multiSelectedIds) setMultiSelectedIds([])

      const starts: Record<string, { x: number; y: number }> = {}
      for (const id of ids) {
        const pos = posMap.get(id)
        if (pos) starts[id] = { x: pos.cx, y: pos.cy }
      }
      const rect = svgRef.current?.getBoundingClientRect()
      nodeDragStartRef.current = {
        kind: 'steps',
        ids: Object.keys(starts),
        id: node.id,
        startCx: node.cx,
        startCy: node.cy,
        clientX: ev.clientX,
        clientY: ev.clientY,
        scale: rect && rect.width > 0 ? rect.width / width : 1,
        starts,
      }
      lastDeltaRef.current = { dx: 0, dy: 0 }
      setNodeDrag({ ids: Object.keys(starts), dx: 0, dy: 0 })
    },
    [isReadOnly, width, multiSelectedIds, posMap],
  )

  const startTerminalDrag = useCallback(
    (ev: React.MouseEvent, node: LayoutNode) => {
      if (isReadOnly) return
      const macCtrlClick = ev.button === 2 && ev.ctrlKey
      if (ev.button !== 0 && !macCtrlClick) return
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return
      ev.stopPropagation()
      ev.preventDefault()
      nodeDragMovedRef.current = false
      const rect = svgRef.current?.getBoundingClientRect()
      nodeDragStartRef.current = {
        kind: 'terminal',
        ids: [node.id],
        id: node.id,
        startCx: node.cx,
        startCy: node.cy,
        clientX: ev.clientX,
        clientY: ev.clientY,
        scale: rect && rect.width > 0 ? rect.width / width : 1,
        starts: { [node.id]: { x: node.cx, y: node.cy } },
      }
      lastDeltaRef.current = { dx: 0, dy: 0 }
      setNodeDrag({ ids: [node.id], dx: 0, dy: 0 })
    },
    [isReadOnly, width],
  )

  const onMoveStepRef = useRef(onMoveStep)
  onMoveStepRef.current = onMoveStep
  const onMoveTerminalRef = useRef(onMoveTerminal)
  onMoveTerminalRef.current = onMoveTerminal
  // Last committed drag delta. The drag effect restarts on every state update,
  // so the delta has to survive outside its closure.
  const lastDeltaRef = useRef({ dx: 0, dy: 0 })

  useEffect(() => {
    if (!nodeDrag) return
    const start = nodeDragStartRef.current
    if (!start) return
    const { ids } = nodeDrag
    const scale = start.scale || 1
    const moving = new Set(ids)

    const onMove = (ev: MouseEvent) => {
      const rawDx = (ev.clientX - start.clientX) / scale
      const rawDy = (ev.clientY - start.clientY) / scale
      if (rawDx === 0 && rawDy === 0) return
      nodeDragMovedRef.current = true

      // Magnetism: when the grabbed card's center gets close to another card's
      // center, pull it onto that axis so arrows end up perfectly straight.
      const others = nodes.filter((n) => !moving.has(n.id)).map((n) => ({ cx: n.cx, cy: n.cy }))
      const snapped = snapPosition({ x: start.startCx + rawDx, y: start.startCy + rawDy }, others)
      const dx = snapped.x - start.startCx
      const dy = snapped.y - start.startCy
      const guide =
        snapped.x !== Math.round(start.startCx + rawDx) || snapped.y !== Math.round(start.startCy + rawDy)
          ? {
              ...(snapped.x !== Math.round(start.startCx + rawDx) ? { x: snapped.x } : {}),
              ...(snapped.y !== Math.round(start.startCy + rawDy) ? { y: snapped.y } : {}),
            }
          : null
      setGuides(guide)
      lastDeltaRef.current = { dx, dy }

      // Move the cards with a local transform instead of committing positions:
      // re-running the layout on every mousemove would move the viewBox origin
      // along with the cards, which feels like an invisible wall.
      setNodeDrag({ ids, dx, dy })
    }

    const onUp = () => {
      nodeDragStartRef.current = null
      setGuides(null)
      setNodeDrag(null)
      if (nodeDragMovedRef.current) {
        const d = lastDeltaRef.current
        if (start.kind === 'terminal') {
          const from = start.starts[start.id]
          if (from) {
            onMoveTerminalRef.current?.(start.id === '$start' ? 'start' : 'done', {
              x: Math.round(from.x + d.dx),
              y: Math.round(from.y + d.dy),
            })
          }
        } else {
          for (const id of ids) {
            const from = start.starts[id]
            if (!from) continue
            onMoveStepRef.current?.(id, { x: Math.round(from.x + d.dx), y: Math.round(from.y + d.dy) })
          }
        }
      }
      suppressClickRef.current = nodeDragMovedRef.current
      nodeDragMovedRef.current = false
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [nodeDrag, nodes])

  const startNewDrag = useCallback(
    (ev: React.MouseEvent, fromNodeId: string) => {
      if (isReadOnly || ev.button !== 0) return
      ev.stopPropagation()
      ev.preventDefault()
      const pt = getSVGPoint(ev)
      setDragState({ type: 'new', fromNodeId, mouseX: pt.x, mouseY: pt.y })
    },
    [getSVGPoint, isReadOnly],
  )

  const startReconnectTo = useCallback(
    (ev: React.MouseEvent, edge: LayoutEdge) => {
      if (isReadOnly || ev.button !== 0) return
      ev.stopPropagation()
      ev.preventDefault()
      const pt = getSVGPoint(ev)
      setDragState({ type: 'reconnect-to', fromNodeId: edge.from, edgeKey: edge.edgeKey, mouseX: pt.x, mouseY: pt.y })
    },
    [getSVGPoint, isReadOnly],
  )

  const startReconnectFrom = useCallback(
    (ev: React.MouseEvent, edge: LayoutEdge) => {
      if (isReadOnly || ev.button !== 0) return
      ev.stopPropagation()
      ev.preventDefault()
      const pt = getSVGPoint(ev)
      setDragState({
        type: 'reconnect-from',
        fromNodeId: edge.from,
        fixedTargetId: edge.to,
        edgeKey: edge.edgeKey,
        mouseX: pt.x,
        mouseY: pt.y,
      })
    },
    [getSVGPoint, isReadOnly],
  )

  const handleMouseMove = useCallback(
    (ev: React.MouseEvent) => {
      if (!dragState) return
      const pt = getSVGPoint(ev)
      setDragState((prev) => (prev ? { ...prev, mouseX: pt.x, mouseY: pt.y } : null))
    },
    [dragState, getSVGPoint],
  )

  const handleMouseUp = useCallback(() => {
    if (!dragState) return
    dragEndedRef.current = true
    if (dragHoverTarget && isValidTarget(dragHoverTarget)) {
      if (dragState.type === 'new') {
        onCreateTransition(dragState.fromNodeId, dragHoverTarget)
      } else if (dragState.type === 'reconnect-to') {
        onReconnectTo(dragState.edgeKey!, dragHoverTarget)
      } else if (dragState.type === 'reconnect-from') {
        onReconnectFrom(dragState.edgeKey!, dragHoverTarget)
      }
    }
    setDragState(null)
    setDragHoverTarget(null)
  }, [dragState, dragHoverTarget, isValidTarget, onCreateTransition, onReconnectTo, onReconnectFrom])

  const handleBackgroundClick = useCallback(
    (ev: React.MouseEvent) => {
      if (ev.button !== 0) return
      if (nodeDrag) return
      if (panMovedRef.current) {
        panMovedRef.current = false
        return
      }
      if (dragEndedRef.current) {
        dragEndedRef.current = false
        return
      }
      setMultiSelectedIds([])
      onSelectNode(null)
      onSelectEdge(null)
    },
    [onSelectNode, onSelectEdge, nodeDrag],
  )

  const startPan = useCallback(
    (ev: React.MouseEvent) => {
      // Left button pans the empty canvas; middle button keeps working as
      // before. Cards, ports and pills stop propagation, so a left-drag on
      // them never reaches this handler.
      if (ev.button !== 0 && ev.button !== 1) return
      // The zoom toolbar lives inside the canvas container.
      if (ev.target instanceof Element && ev.target.closest('button')) return
      ev.preventDefault()
      panStartRef.current = { clientX: ev.clientX, clientY: ev.clientY, panX: pan.x, panY: pan.y }
      panMovedRef.current = false
      setIsPanning(true)
    },
    [pan],
  )

  useEffect(() => {
    if (!isPanning) return
    const onMove = (ev: MouseEvent) => {
      const start = panStartRef.current
      if (!start) return
      ev.preventDefault()
      const dx = ev.clientX - start.clientX
      const dy = ev.clientY - start.clientY
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) panMovedRef.current = true
      setPan({ x: start.panX + dx, y: start.panY + dy })
    }
    const onUp = () => {
      panStartRef.current = null
      setIsPanning(false)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [isPanning])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (ev: WheelEvent) => {
      if (ev.deltaY === 0) return
      ev.preventDefault()
      setZoom((z) => clampZoom(z * (ev.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    if (isReadOnly) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedEdgeKey && selectedEdgeKey !== 'start') {
        e.preventDefault()
        onDeleteTransition(selectedEdgeKey)
        onSelectEdge(null)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isReadOnly, selectedEdgeKey, onDeleteTransition, onSelectEdge])

  // Live position of a node: the dragged card is committed only on mouseup, so
  // edges must apply its in-flight offset themselves to follow the drag.
  const posOf = (id: string) => {
    const base = posMap.get(id)
    if (!base || !nodeDrag || !nodeDrag.ids.includes(id)) return base
    return { ...base, cx: base.cx + nodeDrag.dx, cy: base.cy + nodeDrag.dy }
  }

  const computeEdgePath = (
    e: LayoutEdge,
  ): {
    path: string
    labelX: number
    labelY: number
    labelAnchor: 'middle' | 'start' | 'end'
    fromPt: { x: number; y: number }
    toPt: { x: number; y: number }
  } | null => {
    const from = posOf(e.from)
    const to = posOf(e.to)
    if (!from || !to) return null

    let path: string
    let labelX: number
    let labelY: number
    let labelAnchor: 'middle' | 'start' | 'end' = 'middle'
    let fromPt: { x: number; y: number }
    let toPt: { x: number; y: number }

    if (e.direction === 'down') {
      const x1 = from.cx + e.fromPort * (from.w / 2 - 10)
      const y1 = from.cy + from.h / 2
      const x2 = to.cx + e.toPort * (to.w / 2 - 10)
      const y2 = to.cy - to.h / 2
      const dy = y2 - y1
      const dx = x2 - x1
      path = `M ${x1} ${y1} C ${x1} ${y1 + dy * 0.4}, ${x2 - dx * 0.2} ${y2 - dy * 0.1}, ${x2} ${y2}`
      labelX = x1 + (x2 - x1) * 0.5
      labelY = y1 + dy * 0.6
      fromPt = { x: x1, y: y1 }
      toPt = { x: x2, y: y2 }
    } else if (e.direction === 'back') {
      const isSelf = e.from === e.to
      const routeRight = from.cx >= minX + width / 2
      const offset = e.backEdgeIndex * 16
      const edgeX = routeRight ? minX + width - 20 - offset : minX + 20 + offset

      if (isSelf) {
        const loopRight = from.cx >= minX + width / 2
        const loopOut = 30 + e.backEdgeIndex * 14
        const top = from.cy - from.h / 2
        const side = loopRight ? from.cx + from.w / 2 : from.cx - from.w / 2
        const outX = loopRight ? side + loopOut : side - loopOut
        const enterX = from.cx + (loopRight ? from.w / 4 : -from.w / 4)
        const peakY = top - 20 - e.backEdgeIndex * 10
        path = `M ${side} ${from.cy} C ${outX} ${from.cy}, ${outX} ${peakY}, ${enterX} ${top}`
        labelX = outX + 10
        labelY = peakY + 4
        labelAnchor = 'middle'
        fromPt = { x: side, y: from.cy }
        toPt = { x: enterX, y: top }
      } else {
        const x1 = routeRight ? from.cx + from.w / 2 : from.cx - from.w / 2
        const x2 = to.cx + (routeRight ? to.w / 4 : -to.w / 4)
        const topY = Math.min(from.cy, to.cy) - to.h / 2 - 18 - e.backEdgeIndex * 14
        path = `M ${x1} ${from.cy} L ${edgeX} ${from.cy} L ${edgeX} ${topY} L ${x2} ${topY} L ${x2} ${to.cy - to.h / 2}`
        labelX = edgeX
        labelY = (from.cy + topY) / 2
        labelAnchor = routeRight ? 'start' : 'end'
        fromPt = { x: x1, y: from.cy }
        toPt = { x: x2, y: to.cy - to.h / 2 }
      }
    } else {
      const goesRight = to.cx > from.cx
      const yOff = e.sameEdgeIndex === 0 ? -12 : 12
      const x1 = goesRight ? from.cx + from.w / 2 : from.cx - from.w / 2
      const x2 = goesRight ? to.cx - to.w / 2 : to.cx + to.w / 2
      const y1 = from.cy + yOff
      const y2 = to.cy + yOff
      const midX = (x1 + x2) / 2
      path = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`
      labelX = midX
      labelY = (y1 + y2) / 2 - 6
      fromPt = { x: x1, y: y1 }
      toPt = { x: x2, y: y2 }
    }

    return { path, labelX, labelY, labelAnchor, fromPt, toPt }
  }

  const renderEdge = (e: LayoutEdge, i: number) => {
    const computed = computeEdgePath(e)
    if (!computed) return null
    const { path, labelX, labelY, labelAnchor } = computed

    const isSelected = selectedEdgeKey === e.edgeKey
    const showLabel = e.label && e.label !== 'otherwise'

    return (
      <g key={i}>
        <path
          d={path}
          fill="none"
          stroke="transparent"
          strokeWidth={14}
          className="cursor-pointer"
          onClick={(ev) => {
            ev.stopPropagation()
            if (!isReadOnly) onSelectEdge(isSelected ? null : e.edgeKey)
          }}
        />
        <path
          d={path}
          fill="none"
          stroke={isSelected ? '#58a6ff' : '#484f58'}
          strokeWidth={isSelected ? 2.2 : 1.2}
          markerEnd={isSelected ? 'url(#arrow-selected)' : 'url(#arrow)'}
          pointerEvents="none"
        />
        {showLabel && (
          <text
            x={labelX + (labelAnchor === 'start' ? 5 : labelAnchor === 'end' ? -5 : 0)}
            y={labelY + 3}
            textAnchor={labelAnchor}
            className="text-[8px]"
            fill={isSelected ? '#79c0ff' : '#8b949e'}
            style={{ paintOrder: 'stroke', stroke: '#0d1117', strokeWidth: 3, strokeLinejoin: 'round' }}
            pointerEvents="none"
          >
            {e.label}
          </text>
        )}
      </g>
    )
  }

  const renderEdgeHandles = () => {
    if (!selectedEdgeKey || dragState) return null
    const edge = edges.find((e) => e.edgeKey === selectedEdgeKey)
    if (!edge) return null
    const computed = computeEdgePath(edge)
    if (!computed) return null

    const { fromPt, toPt } = computed
    const handleR = 6

    return (
      <>
        {edge.edgeKey !== 'start' && (
          <circle
            cx={fromPt.x}
            cy={fromPt.y}
            r={handleR}
            fill="#58a6ff"
            fillOpacity={0.25}
            stroke="#58a6ff"
            strokeWidth={2}
            strokeOpacity={0.8}
            className="cursor-grab"
            onMouseDown={(ev) => startReconnectFrom(ev, edge)}
          />
        )}
        <circle
          cx={toPt.x}
          cy={toPt.y}
          r={handleR}
          fill="#58a6ff"
          fillOpacity={0.25}
          stroke="#58a6ff"
          strokeWidth={2}
          strokeOpacity={0.8}
          className="cursor-grab"
          onMouseDown={(ev) => startReconnectTo(ev, edge)}
        />
      </>
    )
  }

  const renderGuides = () => {
    if (!guides) return null
    return (
      <g pointerEvents="none">
        {guides.x !== undefined && (
          <line
            x1={guides.x}
            y1={minY}
            x2={guides.x}
            y2={minY + height}
            stroke="#58a6ff"
            strokeWidth={1}
            strokeDasharray="4 4"
            strokeOpacity={0.6}
          />
        )}
        {guides.y !== undefined && (
          <line
            x1={minX}
            y1={guides.y}
            x2={minX + width}
            y2={guides.y}
            stroke="#58a6ff"
            strokeWidth={1}
            strokeDasharray="4 4"
            strokeOpacity={0.6}
          />
        )}
      </g>
    )
  }

  const renderDragLine = () => {
    if (!dragState) return null

    let x1: number, y1: number, x2: number, y2: number

    if (dragState.type === 'reconnect-from') {
      const targetNode = posMap.get(dragState.fixedTargetId!)
      if (!targetNode) return null
      x1 = dragState.mouseX
      y1 = dragState.mouseY
      x2 = targetNode.cx
      y2 = targetNode.cy - targetNode.h / 2
    } else {
      const sourceNode = posMap.get(dragState.fromNodeId)
      if (!sourceNode) return null
      x1 = sourceNode.cx
      y1 = sourceNode.cy + sourceNode.h / 2
      x2 = dragState.mouseX
      y2 = dragState.mouseY
    }

    const dy = y2 - y1
    const path =
      Math.abs(dy) > 10
        ? `M ${x1} ${y1} C ${x1} ${y1 + dy * 0.4}, ${x2} ${y2 - dy * 0.4}, ${x2} ${y2}`
        : `M ${x1} ${y1} L ${x2} ${y2}`

    return (
      <path
        d={path}
        fill="none"
        stroke="#58a6ff"
        strokeWidth={2}
        strokeDasharray="6 3"
        strokeOpacity={0.7}
        pointerEvents="none"
      />
    )
  }

  const renderOutputPort = (node: LayoutNode) => {
    const py = node.cy + node.h / 2
    const isActive = dragState?.fromNodeId === node.id
    return (
      <circle
        cx={node.cx}
        cy={py}
        r={PORT_R}
        fill={isActive ? '#58a6ff' : '#1c2128'}
        stroke={isActive ? '#58a6ff' : '#484f58'}
        strokeWidth={1.5}
        strokeOpacity={isActive ? 1 : 0.5}
        className="cursor-crosshair"
        onMouseDown={(ev) => startNewDrag(ev, node.id)}
      />
    )
  }

  const renderInputPort = (node: LayoutNode) => {
    const py = node.cy - node.h / 2
    const isTarget = dragState && dragHoverTarget === node.id && isValidTarget(node.id)
    return (
      <circle
        cx={node.cx}
        cy={py}
        r={PORT_R}
        fill={isTarget ? '#3fb950' : '#1c2128'}
        stroke={isTarget ? '#3fb950' : '#484f58'}
        strokeWidth={1.5}
        strokeOpacity={isTarget ? 1 : 0.5}
      />
    )
  }

  return (
    <div
      ref={containerRef}
      className={`relative ${isPanning ? 'cursor-grabbing select-none' : 'cursor-grab'}`}
      onMouseDown={startPan}
      onAuxClick={(ev) => {
        if (ev.button === 1) ev.preventDefault()
      }}
    >
      <div className="sticky top-1 z-10 flex items-center justify-end gap-1 pb-1">
        <div className="flex items-center gap-1 rounded border border-border bg-bg-secondary/90 px-1 py-0.5">
          <button
            type="button"
            aria-label={t({ en: 'Zoom out', fr: 'Dézoomer' })}
            onClick={() => setZoom((z) => clampZoom(z / ZOOM_STEP))}
            disabled={zoom <= MIN_ZOOM}
            className="w-5 h-5 rounded text-xs leading-none text-text-secondary hover:text-accent-primary disabled:opacity-40"
          >
            {'\u2212'}
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1)
              setPan({ x: 0, y: 0 })
            }}
            title={t({ en: 'Reset zoom', fr: 'Réinitialiser le zoom' })}
            className="min-w-[34px] text-[10px] font-mono text-text-muted hover:text-accent-primary"
          >
            {`${Math.round(zoom * 100)}%`}
          </button>
          {onResetPositions && hasManualPositions && (
            <button
              type="button"
              onClick={onResetPositions}
              aria-label={t({ en: 'Auto layout', fr: 'Disposition auto' })}
              title={t({ en: 'Auto layout', fr: 'Disposition auto' })}
              className="w-5 h-5 rounded text-xs leading-none text-text-secondary hover:text-accent-primary"
            >
              {t({ en: '↺', fr: '↺' })}
            </button>
          )}
          <button
            type="button"
            aria-label={t({ en: 'Zoom in', fr: 'Zoomer' })}
            onClick={() => setZoom((z) => clampZoom(z * ZOOM_STEP))}
            disabled={zoom >= MAX_ZOOM}
            className="w-5 h-5 rounded text-xs leading-none text-text-secondary hover:text-accent-primary disabled:opacity-40"
          >
            {'+'}
          </button>
        </div>
      </div>
      <svg
        ref={svgRef}
        viewBox={`${minX} ${minY} ${width} ${height}`}
        width={width * zoom}
        height={height * zoom}
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px)`,
          overflow: 'visible',
          marginLeft: 'auto',
          marginRight: 'auto',
        }}
        className="block"
        preserveAspectRatio="xMidYMin meet"
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onClick={handleBackgroundClick}
      >
        <defs>
          <marker id="arrow" viewBox="0 0 10 7" refX="10" refY="3.5" markerWidth="7" markerHeight="5" orient="auto">
            <polygon points="0 0, 10 3.5, 0 7" fill="#484f58" />
          </marker>
          <marker
            id="arrow-selected"
            viewBox="0 0 10 7"
            refX="10"
            refY="3.5"
            markerWidth="7"
            markerHeight="5"
            orient="auto"
          >
            <polygon points="0 0, 10 3.5, 0 7" fill="#58a6ff" />
          </marker>
        </defs>

        {edges.map((e, i) => renderEdge(e, i))}

        {nodes.map((node) => {
          const isNodeSelected = selectedNodeId === node.id
          const x = node.cx - node.w / 2
          const y = node.cy - node.h / 2
          const isHovered = hoveredNodeId === node.id
          const isDragTarget = dragState && dragHoverTarget === node.id && isValidTarget(node.id)

          if (node.type === 'terminal') {
            const isStart = node.id === '$start'
            const color = isStart ? '#58a6ff' : '#3fb950'
            const hasOutput = isStart
            const hasInput = !isStart

            return (
              <g
                key={node.id}
                transform={nodeDrag?.ids.includes(node.id) ? `translate(${nodeDrag.dx} ${nodeDrag.dy})` : undefined}
                onMouseDown={(ev) => startTerminalDrag(ev, node)}
                onClick={(ev) => {
                  ev.stopPropagation()
                  if (suppressClickRef.current) {
                    suppressClickRef.current = false
                    return
                  }
                  if (isStart && !isReadOnly) {
                    onSelectEdge('start')
                  }
                }}
                className={isReadOnly ? undefined : 'cursor-grab active:cursor-grabbing'}
              >
                {isDragTarget && (
                  <rect
                    x={x - 3}
                    y={y - 3}
                    width={node.w + 6}
                    height={node.h + 6}
                    rx={node.h / 2 + 3}
                    fill="none"
                    stroke="#3fb950"
                    strokeOpacity={0.6}
                    strokeWidth={2}
                  />
                )}
                {isStart && selectedEdgeKey === 'start' && (
                  <rect
                    x={x - 3}
                    y={y - 3}
                    width={node.w + 6}
                    height={node.h + 6}
                    rx={node.h / 2 + 3}
                    fill="none"
                    stroke="#58a6ff"
                    strokeOpacity={0.5}
                    strokeWidth={2}
                  />
                )}
                <rect
                  x={x}
                  y={y}
                  width={node.w}
                  height={node.h}
                  rx={node.h / 2}
                  fill={color}
                  fillOpacity={0.08}
                  stroke={color}
                  strokeOpacity={0.4}
                  strokeWidth={1.5}
                />
                <text
                  x={node.cx}
                  y={node.cy + 4}
                  textAnchor="middle"
                  fill={color}
                  className="text-[10px] font-medium"
                  pointerEvents="none"
                >
                  {node.label}
                </text>
                {hasOutput && renderOutputPort(node)}
                {hasInput && renderInputPort(node)}
              </g>
            )
          }

          const color = node.color ?? '#6b7280'
          const titleLines = node.titleLines?.length ? node.titleLines : [node.label]
          const sublabelLines = node.sublabel ? (node.sublabelLines ?? [node.sublabel]) : []
          const descLines = node.descLines ?? []
          const blockH =
            titleLines.length * TITLE_LINE_H + sublabelLines.length * SUB_LINE_H + descLines.length * LINE_H
          const topY = node.cy - blockH / 2 + NODE_PAD_Y
          const offset = nodeDrag?.ids.includes(node.id) ? nodeDrag : null
          const isMultiSelected = multiSelectedIds.includes(node.id)
          return (
            <g
              key={node.id}
              transform={offset ? `translate(${offset.dx} ${offset.dy})` : undefined}
              onMouseDown={(ev) => startNodeDrag(ev, node)}
              onContextMenu={(ev) => ev.preventDefault()}
              onClick={(ev) => {
                ev.stopPropagation()
                if (suppressClickRef.current) {
                  suppressClickRef.current = false
                  return
                }
                if (isReadOnly) return
                // Modifier clicks are already handled on mousedown; toggling here
                // too would cancel them out.
                if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return
                if (multiSelectedIds.length > 0) {
                  setMultiSelectedIds([])
                  return
                }
                onSelectNode(isNodeSelected ? null : node.id)
              }}
              onMouseEnter={() => setHoveredNodeId(node.id)}
              onMouseLeave={() => setHoveredNodeId(null)}
              className={isReadOnly ? undefined : 'cursor-grab active:cursor-grabbing'}
            >
              {isDragTarget && (
                <rect
                  x={x - 3}
                  y={y - 3}
                  width={node.w + 6}
                  height={node.h + 6}
                  rx={12}
                  fill="none"
                  stroke="#3fb950"
                  strokeOpacity={0.6}
                  strokeWidth={2}
                />
              )}
              {isMultiSelected && (
                <>
                  <rect
                    x={x - 5}
                    y={y - 5}
                    width={node.w + 10}
                    height={node.h + 10}
                    rx={13}
                    fill="#58a6ff"
                    fillOpacity={0.16}
                    stroke="#58a6ff"
                    strokeWidth={2.5}
                    style={{ filter: 'drop-shadow(0 0 4px rgba(88,166,255,0.8))' }}
                    pointerEvents="none"
                  />
                  <circle cx={x + 10} cy={y + 10} r={5} fill="#58a6ff" pointerEvents="none" />
                </>
              )}
              {isNodeSelected && (
                <rect
                  x={x - 3}
                  y={y - 3}
                  width={node.w + 6}
                  height={node.h + 6}
                  rx={12}
                  fill="none"
                  stroke="#58a6ff"
                  strokeOpacity={0.5}
                  strokeWidth={2}
                />
              )}
              <rect
                x={x}
                y={y}
                width={node.w}
                height={node.h}
                rx={10}
                fill={color}
                fillOpacity={0.08}
                stroke={color}
                strokeOpacity={0.6}
                strokeWidth={isNodeSelected ? 2 : 1.5}
              />
              {titleLines.map((line, li) => (
                <text
                  key={`title-${li}`}
                  x={node.cx}
                  y={topY + li * TITLE_LINE_H}
                  textAnchor="middle"
                  fill="#c9d1d9"
                  className="text-[11px] font-medium"
                  pointerEvents="none"
                >
                  {line}
                </text>
              ))}
              {sublabelLines.map((line, li) => (
                <text
                  key={`sub-${li}`}
                  x={node.cx}
                  y={topY + titleLines.length * TITLE_LINE_H + li * SUB_LINE_H}
                  textAnchor="middle"
                  fill="#8b949e"
                  className="text-[8px]"
                  pointerEvents="none"
                >
                  {line}
                </text>
              ))}
              {descLines.map((line, li) => (
                <text
                  key={`desc-${li}`}
                  x={node.cx}
                  y={topY + titleLines.length * TITLE_LINE_H + sublabelLines.length * SUB_LINE_H + li * LINE_H}
                  textAnchor="middle"
                  fill="#6e7681"
                  className="text-[8px]"
                  pointerEvents="none"
                >
                  {line}
                </text>
              ))}
              {!isReadOnly && renderOutputPort(node)}
              {!isReadOnly && renderInputPort(node)}
              {isHovered && !dragState && !isReadOnly && (
                <g
                  onClick={(ev) => {
                    ev.stopPropagation()
                    onRemoveStep(node.id)
                  }}
                  className="cursor-pointer"
                >
                  <circle
                    cx={x + node.w - 2}
                    cy={y + 2}
                    r={8}
                    fill="#0d1117"
                    fillOpacity={0.9}
                    stroke="#f85149"
                    strokeOpacity={0.5}
                    strokeWidth={1}
                  />
                  <line
                    x1={x + node.w - 5}
                    y1={y - 1}
                    x2={x + node.w + 1}
                    y2={y + 5}
                    stroke="#f85149"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                  />
                  <line
                    x1={x + node.w + 1}
                    y1={y - 1}
                    x2={x + node.w - 5}
                    y2={y + 5}
                    stroke="#f85149"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                  />
                </g>
              )}
            </g>
          )
        })}

        {dragState &&
          nodes.map((node) => {
            if (!isValidTarget(node.id)) return null
            return (
              <rect
                key={`drop-${node.id}`}
                x={node.cx - node.w / 2 - 8}
                y={node.cy - node.h / 2 - 8}
                width={node.w + 16}
                height={node.h + 16}
                fill="transparent"
                rx={12}
                onMouseEnter={() => setDragHoverTarget(node.id)}
                onMouseLeave={() => setDragHoverTarget(null)}
                onMouseUp={(ev) => {
                  ev.stopPropagation()
                  handleMouseUp()
                }}
              />
            )
          })}

        {renderGuides()}
        {renderDragLine()}
        {renderEdgeHandles()}
      </svg>
    </div>
  )
}
