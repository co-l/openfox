import { describe, expect, it } from 'vitest'
import {
  computeLayout,
  nodeHeight,
  snapPosition,
  wrapDescription,
  wrapTitle,
  wrapText,
  charsPerLine,
  NODE_H,
  LINE_H,
  TITLE_LINE_H,
  DESC_FONT,
  SNAP_THRESHOLD,
} from './layout'
import type { WorkflowStep } from '../../../lib/workflows-actions'
import type { AgentInfo } from '../../../lib/agents-actions'

const agentTypes: AgentInfo[] = [
  { id: 'builder', name: 'Builder', description: '', subagent: false, allowedTools: [] },
  { id: 'verifier', name: 'Verifier', description: '', subagent: true, allowedTools: [] },
]

function makeStep(overrides: Partial<WorkflowStep> = {}): WorkflowStep {
  return {
    id: 's1',
    name: 'Implement',
    type: 'agent',
    phase: 'build',
    agentId: 'builder',
    transitions: [],
    ...overrides,
  }
}

describe('wrapText', () => {
  it('wraps on word boundaries', () => {
    expect(wrapText('one two three', 7)).toEqual(['one two', 'three'])
  })

  it('keeps the whole text instead of truncating it', () => {
    const lines = wrapText('aaa bbb ccc ddd eee', 7)
    expect(lines.join(' ')).toBe('aaa bbb ccc ddd eee')
    expect(lines.every((l) => l.length <= 7)).toBe(true)
  })

  it('breaks a single word longer than the line', () => {
    expect(wrapText('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij'])
  })

  it('returns no lines for blank input', () => {
    expect(wrapText('   ', 10)).toEqual([])
  })
})

describe('wrapDescription / wrapTitle', () => {
  it('keeps the full description', () => {
    const text = 'Implement the task against the acceptance criteria'
    expect(wrapDescription(text).join(' ')).toBe(text)
  })

  it('keeps the full title', () => {
    const text = 'Setting up workspace for the current task'
    expect(wrapTitle(text).join(' ')).toBe(text)
  })

  it('wraps into more lines when the text is long', () => {
    const short = wrapDescription('Short')
    const long = wrapDescription('A very long description that certainly needs several lines to fit in the card')
    expect(short).toHaveLength(1)
    expect(long.length).toBeGreaterThan(1)
  })

  it('fits more characters per line at the smaller description font', () => {
    expect(charsPerLine(DESC_FONT)).toBeGreaterThan(charsPerLine(11))
  })
})

describe('computeLayout', () => {
  it('uses the step name as label and the agent name as sublabel', () => {
    const { nodes } = computeLayout([makeStep()], 's1', 'start', agentTypes)
    const node = nodes.find((n) => n.id === 's1')!
    expect(node.label).toBe('Implement')
    expect(node.sublabel).toBe('Builder')
  })

  it('falls back to the agent name when the step has no name', () => {
    const { nodes } = computeLayout([makeStep({ name: '' })], 's1', 'start', agentTypes)
    const node = nodes.find((n) => n.id === 's1')!
    expect(node.label).toBe('Builder')
    // No redundant sub-label when it would duplicate the title.
    expect(node.sublabel).toBeUndefined()
  })

  it('never truncates the title: long names wrap over several lines', () => {
    const name = 'Setting up workspace for the current task'
    const { nodes } = computeLayout([makeStep({ name })], 's1', 'start', agentTypes)
    const node = nodes.find((n) => n.id === 's1')!
    expect(node.titleLines!.length).toBeGreaterThan(1)
    expect(node.titleLines!.join(' ')).toBe(name)
  })

  it('never truncates the description, however long it is', () => {
    const description =
      'Implement the task and make sure you fulfil all the acceptance criteria before moving on to verification'
    const { nodes } = computeLayout([makeStep({ description })], 's1', 'start', agentTypes)
    const node = nodes.find((n) => n.id === 's1')!
    expect(node.descLines!.length).toBeGreaterThan(1)
    expect(node.descLines!.join(' ')).toBe(description)
  })

  it('carries wrapped description lines and grows the node', () => {
    const long =
      'Implement the task and make sure you fulfil all the acceptance criteria before moving on to verification'
    const plain = computeLayout([makeStep()], 's1', 'start', agentTypes)
    const described = computeLayout([makeStep({ description: long })], 's1', 'start', agentTypes)
    const plainNode = plain.nodes.find((n) => n.id === 's1')!
    const describedNode = described.nodes.find((n) => n.id === 's1')!
    expect(plainNode.descLines).toBeUndefined()
    expect(describedNode.descLines).toHaveLength(4)
    expect(describedNode.h).toBeGreaterThan(plainNode.h)
    expect(described.height).toBeGreaterThan(plain.height)
  })

  it('keeps short descriptions inside the baseline card height', () => {
    const steps = [makeStep(), makeStep({ id: 's2', description: 'second' })]
    const { nodes } = computeLayout(steps, 's1', 'start', agentTypes)
    expect(nodes.find((n) => n.id === 's1')!.h).toBe(NODE_H)
    expect(nodes.find((n) => n.id === 's2')!.h).toBe(NODE_H)
  })
})

describe('computeLayout saved positions', () => {
  it('uses the saved position instead of the column layout', () => {
    const { nodes, posMap } = computeLayout([makeStep({ position: { x: 300, y: 420 } })], 's1', 'start', agentTypes)
    const node = nodes.find((n) => n.id === 's1')!
    expect(node.cx).toBe(300)
    expect(node.cy).toBe(420)
    expect(posMap.get('s1')).toMatchObject({ cx: 300, cy: 420 })
  })

  it('keeps the automatic layout for steps without a position', () => {
    const auto = computeLayout([makeStep()], 's1', 'start', agentTypes)
    const autoNode = auto.nodes.find((n) => n.id === 's1')!
    const mixed = computeLayout(
      [makeStep(), makeStep({ id: 's2', position: { x: 500, y: 600 } })],
      's1',
      'start',
      agentTypes,
    )
    const s1 = mixed.nodes.find((n) => n.id === 's1')!
    expect(s1.cx).toBe(autoNode.cx)
    expect(s1.cy).toBe(autoNode.cy)
  })

  it('extends the viewBox leftwards for cards dragged past the origin', () => {
    const { width, minX, nodes } = computeLayout(
      [makeStep({ position: { x: -400, y: 200 } })],
      's1',
      'start',
      agentTypes,
    )
    const node = nodes.find((n) => n.id === 's1')!
    expect(minX).toBeLessThan(0)
    expect(minX).toBeLessThanOrEqual(node.cx - node.w / 2)
    expect(width).toBeGreaterThan(0)
  })

  it('extends the viewBox upwards so a card is never clipped', () => {
    const { minY, nodes } = computeLayout([makeStep({ position: { x: 300, y: -150 } })], 's1', 'start', agentTypes)
    const node = nodes.find((n) => n.id === 's1')!
    expect(minY).toBeLessThan(0)
    expect(minY).toBeLessThanOrEqual(node.cy - node.h / 2)
  })

  it('keeps the origin at 0,0 when every card is in the default area', () => {
    const { minX, minY } = computeLayout([makeStep()], 's1', 'start', agentTypes)
    expect(minX).toBe(0)
    expect(minY).toBe(0)
  })

  it('widens the canvas so a card dragged to the right stays visible', () => {
    const plain = computeLayout([makeStep()], 's1', 'start', agentTypes)
    const moved = computeLayout([makeStep({ position: { x: 900, y: 200 } })], 's1', 'start', agentTypes)
    expect(moved.width).toBeGreaterThan(plain.width)
  })
})

describe('snapPosition', () => {
  const others = [{ cx: 300, cy: 400 }]

  it('snaps onto a nearby center on both axes', () => {
    expect(snapPosition({ x: 305, y: 396 }, others)).toEqual({ x: 300, y: 400 })
  })

  it('leaves far positions untouched', () => {
    expect(snapPosition({ x: 500, y: 700 }, others)).toEqual({ x: 500, y: 700 })
  })

  it('snaps each axis independently so only the close axis is pulled', () => {
    expect(snapPosition({ x: 304, y: 800 }, others)).toEqual({ x: 300, y: 800 })
  })

  it('respects the threshold boundary', () => {
    expect(snapPosition({ x: 300 + SNAP_THRESHOLD + 1, y: 400 }, others)).toEqual({
      x: 300 + SNAP_THRESHOLD + 1,
      y: 400,
    })
    expect(snapPosition({ x: 300 + SNAP_THRESHOLD, y: 400 }, others)).toEqual({ x: 300, y: 400 })
  })

  it('picks the nearest candidate', () => {
    const two = [
      { cx: 300, cy: 100 },
      { cx: 704, cy: 100 },
    ]
    expect(snapPosition({ x: 306, y: 103 }, two)).toEqual({ x: 300, y: 100 })
  })
})

describe('computeLayout terminal positions', () => {
  it('uses the saved Start position', () => {
    const { nodes } = computeLayout([makeStep()], 's1', 'start', agentTypes, { start: { x: 40, y: 90 } })
    const start = nodes.find((n) => n.id === '$start')!
    expect(start.cx).toBe(40)
    expect(start.cy).toBe(90)
  })

  it('uses the saved Done position', () => {
    const { nodes } = computeLayout([makeStep()], 's1', 'start', agentTypes, { done: { x: 500, y: 700 } })
    const done = nodes.find((n) => n.id === '$done')!
    expect(done.cx).toBe(500)
    expect(done.cy).toBe(700)
  })

  it('keeps the automatic positions when none are saved', () => {
    const plain = computeLayout([makeStep()], 's1', 'start', agentTypes)
    const withEmpty = computeLayout([makeStep()], 's1', 'start', agentTypes, {})
    expect(withEmpty.nodes.find((n) => n.id === '$start')).toMatchObject({
      cx: plain.nodes.find((n) => n.id === '$start')!.cx,
      cy: plain.nodes.find((n) => n.id === '$start')!.cy,
    })
  })
})

describe('nodeHeight', () => {
  it('keeps the baseline height for a one-line card', () => {
    expect(nodeHeight(['Title'], false)).toBe(NODE_H)
  })

  it('grows with title lines, the agent sub-label and description lines', () => {
    const long = ['a', 'b', 'c', 'd', 'e']
    const base = nodeHeight(long, false)
    expect(nodeHeight(long, true)).toBe(base + 10)
    expect(nodeHeight(long, false, ['x', 'y'])).toBe(base + 2 * LINE_H)
    expect(nodeHeight([...long, 'f'], false)).toBe(base + TITLE_LINE_H)
  })
})
