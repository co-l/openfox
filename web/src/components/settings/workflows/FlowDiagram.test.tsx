// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FlowDiagram } from './FlowDiagram'
import type { WorkflowStep } from '../../../lib/workflows-actions'
import type { AgentInfo } from '../../../lib/agents-actions'

const agentTypes: AgentInfo[] = [
  { id: 'builder', name: 'Builder', description: '', subagent: false, allowedTools: [] },
  { id: 'verifier', name: 'Verifier', description: '', subagent: true, allowedTools: [] },
]

const steps: WorkflowStep[] = [
  {
    id: 's1',
    name: 'Implement',
    description: 'Write the feature',
    type: 'agent',
    phase: 'build',
    agentId: 'builder',
    transitions: [{ when: { type: 'always' }, goto: '$done' }],
  },
]

function renderDiagram(overrides: Partial<React.ComponentProps<typeof FlowDiagram>> = {}) {
  const view = render(
    <FlowDiagram
      steps={steps}
      entryStep="s1"
      selectedNodeId={null}
      selectedEdgeKey={null}
      startConditionLabel="start"
      agentTypes={agentTypes}
      isReadOnly={false}
      onSelectNode={vi.fn()}
      onSelectEdge={vi.fn()}
      onRemoveStep={vi.fn()}
      onCreateTransition={vi.fn()}
      onReconnectTo={vi.fn()}
      onReconnectFrom={vi.fn()}
      onDeleteTransition={vi.fn()}
      {...overrides}
    />,
  )
  return view
}

const zoomLabel = () => screen.getByTitle('Reset zoom')

/** happy-dom has no SVG geometry; make client coords equal user-space coords. */
function mockSvgGeometry(svg: SVGSVGElement) {
  const vb = svg.viewBox.baseVal
  svg.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: vb.width, bottom: vb.height, width: vb.width, height: vb.height }) as DOMRect
}

describe('FlowDiagram zoom', () => {
  afterEach(cleanup)

  it('zooms in and out with the buttons', () => {
    renderDiagram()
    expect(zoomLabel()).toHaveTextContent('100%')

    fireEvent.click(screen.getByLabelText('Zoom in'))
    expect(zoomLabel()).toHaveTextContent('115%')

    fireEvent.click(screen.getByLabelText('Zoom out'))
    fireEvent.click(screen.getByLabelText('Zoom out'))
    expect(zoomLabel()).toHaveTextContent('87%')
  })

  it('resets to 100% when the percentage is clicked', () => {
    renderDiagram()
    fireEvent.click(screen.getByLabelText('Zoom in'))
    fireEvent.click(zoomLabel())
    expect(zoomLabel()).toHaveTextContent('100%')
  })

  it('zooms with the mouse wheel', () => {
    const { container } = renderDiagram()
    const wrapper = container.firstElementChild as HTMLElement

    fireEvent.wheel(wrapper, { deltaY: -100 })
    expect(zoomLabel()).toHaveTextContent('115%')

    fireEvent.wheel(wrapper, { deltaY: 100 })
    expect(zoomLabel()).toHaveTextContent('100%')
  })

  it('clamps zoom between 40% and 300%', () => {
    renderDiagram()
    for (let i = 0; i < 30; i++) fireEvent.click(screen.getByLabelText('Zoom in'))
    expect(zoomLabel()).toHaveTextContent('300%')
    for (let i = 0; i < 60; i++) fireEvent.click(screen.getByLabelText('Zoom out'))
    expect(zoomLabel()).toHaveTextContent('40%')
  })

  it('scales the svg with the zoom level', () => {
    renderDiagram()
    const svg = document.querySelector('svg')!
    const initial = Number(svg.getAttribute('width'))
    fireEvent.click(screen.getByLabelText('Zoom in'))
    expect(Number(svg.getAttribute('width'))).toBeCloseTo(initial * 1.15, 5)
  })
})

describe('FlowDiagram pan', () => {
  afterEach(cleanup)

  it('pans the view while the middle button is held', () => {
    const { container } = renderDiagram()
    const wrapper = container.firstElementChild as HTMLElement
    const svg = document.querySelector('svg') as SVGSVGElement

    expect(svg.style.transform).toBe('translate(0px, 0px)')

    fireEvent.mouseDown(wrapper, { button: 1, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 160, clientY: 130 })

    expect(svg.style.transform).toBe('translate(60px, 30px)')

    fireEvent.mouseUp(window)
    fireEvent.mouseMove(window, { clientX: 400, clientY: 400 })
    expect(svg.style.transform).toBe('translate(60px, 30px)')
  })

  it('pans the view while the left button drags the empty canvas', () => {
    renderDiagram()
    const svg = document.querySelector('svg') as SVGSVGElement

    expect(svg.style.transform).toBe('translate(0px, 0px)')

    fireEvent.mouseDown(svg, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.mouseMove(window, { clientX: 90, clientY: 60 })
    expect(svg.style.transform).toBe('translate(80px, 50px)')

    fireEvent.mouseUp(window)
    fireEvent.mouseMove(window, { clientX: 300, clientY: 300 })
    expect(svg.style.transform).toBe('translate(80px, 50px)')
  })

  it('starts a left-button pan from the canvas wrapper too', () => {
    const { container } = renderDiagram()
    const wrapper = container.firstElementChild as HTMLElement
    const svg = document.querySelector('svg') as SVGSVGElement

    fireEvent.mouseDown(wrapper, { button: 0, clientX: 0, clientY: 0 })
    fireEvent.mouseMove(window, { clientX: 25, clientY: 15 })
    expect(svg.style.transform).toBe('translate(25px, 15px)')

    fireEvent.mouseUp(window)
  })

  it('keeps panning after the view is zoomed', () => {
    renderDiagram()
    const svg = document.querySelector('svg') as SVGSVGElement

    fireEvent.click(screen.getByLabelText('Zoom in'))
    fireEvent.mouseDown(svg, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 130, clientY: 120 })
    expect(svg.style.transform).toBe('translate(30px, 20px)')

    fireEvent.mouseUp(window)
  })

  it('keeps the selection when a pan ends, but clears it on a plain click', () => {
    const onSelectNode = vi.fn()
    const onSelectEdge = vi.fn()
    renderDiagram({ onSelectNode, onSelectEdge })
    const svg = document.querySelector('svg') as SVGSVGElement

    fireEvent.mouseDown(svg, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.mouseMove(window, { clientX: 60, clientY: 40 })
    fireEvent.mouseUp(window)
    fireEvent.click(svg, { button: 0 })
    expect(onSelectNode).not.toHaveBeenCalled()
    expect(onSelectEdge).not.toHaveBeenCalled()

    fireEvent.mouseDown(svg, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.mouseUp(window)
    fireEvent.click(svg, { button: 0 })
    expect(onSelectNode).toHaveBeenCalledWith(null)
    expect(onSelectEdge).toHaveBeenCalledWith(null)
  })

  it('does not pan when a zoom toolbar button is pressed', () => {
    const { container } = renderDiagram()
    const svg = document.querySelector('svg') as SVGSVGElement
    const zoomIn = screen.getByLabelText('Zoom in')

    fireEvent.mouseDown(zoomIn, { button: 0, clientX: 5, clientY: 5 })
    fireEvent.mouseMove(window, { clientX: 80, clientY: 80 })
    expect(svg.style.transform).toBe('translate(0px, 0px)')

    fireEvent.mouseUp(window)
    expect(container.firstElementChild).toBeTruthy()
  })

  it('resets pan when the zoom percentage is clicked', () => {
    const { container } = renderDiagram()
    const wrapper = container.firstElementChild as HTMLElement
    const svg = document.querySelector('svg') as SVGSVGElement

    fireEvent.mouseDown(wrapper, { button: 1, clientX: 0, clientY: 0 })
    fireEvent.mouseMove(window, { clientX: 40, clientY: 20 })
    fireEvent.mouseUp(window)
    expect(svg.style.transform).toBe('translate(40px, 20px)')

    fireEvent.click(zoomLabel())
    expect(svg.style.transform).toBe('translate(0px, 0px)')
  })
})

describe('FlowDiagram card positions', () => {
  afterEach(cleanup)

  it('reports the new position after dragging a card', () => {
    const onMoveStep = vi.fn()
    renderDiagram({ onMoveStep })

    const svg = document.querySelector('svg') as SVGSVGElement
    mockSvgGeometry(svg)

    const card = screen.getByText('Implement').closest('g') as SVGGElement
    fireEvent.mouseDown(card, { button: 0, clientX: 300, clientY: 183 })
    fireEvent.mouseMove(window, { clientX: 340, clientY: 213 })
    fireEvent.mouseUp(window)

    expect(onMoveStep).toHaveBeenCalled()
    const [id, position] = onMoveStep.mock.calls.at(-1)!
    expect(id).toBe('s1')
    expect(position.x).toBe(340)
    expect(position.y).toBeGreaterThan(200)
  })

  it('does not report a position when the card is simply clicked', () => {
    const onMoveStep = vi.fn()
    renderDiagram({ onMoveStep })
    const card = screen.getByText('Implement').closest('g') as SVGGElement
    fireEvent.mouseDown(card, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseUp(window)
    expect(onMoveStep).not.toHaveBeenCalled()
  })

  it('renders saved positions instead of the automatic column layout', () => {
    const saved: WorkflowStep[] = [{ ...steps[0]!, position: { x: 400, y: 500 } }]
    renderDiagram({ steps: saved })
    const label = screen.getByText('Implement')
    expect(Number(label.getAttribute('x'))).toBe(400)
    expect(Number(label.getAttribute('y'))).toBeGreaterThan(400)
  })

  it('does not select the card when the drag ends', () => {
    const onSelectNode = vi.fn()
    renderDiagram({ onSelectNode, onMoveStep: vi.fn() })
    const card = screen.getByText('Implement').closest('g') as SVGGElement
    fireEvent.mouseDown(card, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 150, clientY: 150 })
    fireEvent.mouseUp(window)
    fireEvent.click(card)
    expect(onSelectNode).not.toHaveBeenCalled()
  })

  it('shows the auto-layout button only when a card was moved', () => {
    const { unmount } = renderDiagram({ onResetPositions: vi.fn() })
    expect(screen.queryByLabelText('Auto layout')).toBeNull()
    unmount()

    const moved: WorkflowStep[] = [{ ...steps[0]!, position: { x: 300, y: 300 } }]
    renderDiagram({ steps: moved, onResetPositions: vi.fn() })
    expect(screen.getByLabelText('Auto layout')).toBeInTheDocument()
  })

  it('calls onResetPositions when the auto-layout button is clicked', () => {
    const onResetPositions = vi.fn()
    const moved: WorkflowStep[] = [{ ...steps[0]!, position: { x: 300, y: 300 } }]
    renderDiagram({ steps: moved, onResetPositions })
    fireEvent.click(screen.getByLabelText('Auto layout'))
    expect(onResetPositions).toHaveBeenCalledTimes(1)
  })

  it('lets a card be dragged past the left edge without hitting a wall', () => {
    const onMoveStep = vi.fn()
    renderDiagram({ onMoveStep })

    const svg = document.querySelector('svg') as SVGSVGElement
    mockSvgGeometry(svg)

    const card = screen.getByText('Implement').closest('g') as SVGGElement
    fireEvent.mouseDown(card, { button: 0, clientX: 300, clientY: 183 })
    fireEvent.mouseMove(window, { clientX: -500, clientY: 183 })
    fireEvent.mouseUp(window)

    const [id, position] = onMoveStep.mock.calls.at(-1)!
    expect(id).toBe('s1')
    expect(position.x).toBeLessThan(0)
  })

  it('shrinks the viewBox origin so a card dragged left stays visible', () => {
    const moved: WorkflowStep[] = [{ ...steps[0]!, position: { x: -400, y: 200 } }]
    renderDiagram({ steps: moved })
    const svg = document.querySelector('svg') as SVGSVGElement
    const [minX] = svg.getAttribute('viewBox')!.split(' ')
    expect(Number(minX)).toBeLessThan(0)
  })

  it('keeps a card where it was dropped when the canvas extends leftwards', () => {
    const onMoveStep = vi.fn()
    const { rerender } = renderDiagram({ onMoveStep })

    const svg = document.querySelector('svg') as SVGSVGElement
    mockSvgGeometry(svg)

    const card = screen.getByText('Implement').closest('g') as SVGGElement
    fireEvent.mouseDown(card, { button: 0, clientX: 300, clientY: 183 })
    fireEvent.mouseMove(window, { clientX: -200, clientY: 183 })
    fireEvent.mouseUp(window)

    const [, position] = onMoveStep.mock.calls.at(-1)!
    expect(position.x).toBeLessThan(0)

    // Committing the position must not move the card again.
    rerender(
      (() => {
        const moved: WorkflowStep[] = [{ ...steps[0]!, position }]
        return (
          <FlowDiagram
            steps={moved}
            entryStep="s1"
            selectedNodeId={null}
            selectedEdgeKey={null}
            startConditionLabel="start"
            agentTypes={agentTypes}
            isReadOnly={false}
            onSelectNode={vi.fn()}
            onSelectEdge={vi.fn()}
            onRemoveStep={vi.fn()}
            onCreateTransition={vi.fn()}
            onReconnectTo={vi.fn()}
            onReconnectFrom={vi.fn()}
            onDeleteTransition={vi.fn()}
            onMoveStep={onMoveStep}
          />
        )
      })(),
    )

    const label = screen.getByText('Implement')
    expect(Number(label.getAttribute('x'))).toBe(position.x)
  })

  it('makes connected edges follow the card while it is being dragged', () => {
    renderDiagram({ onMoveStep: vi.fn() })

    const svg = document.querySelector('svg') as SVGSVGElement
    mockSvgGeometry(svg)

    const edgePath = () => (document.querySelectorAll('svg path')[1] as SVGPathElement).getAttribute('d')

    const before = edgePath()
    const card = screen.getByText('Implement').closest('g') as SVGGElement
    fireEvent.mouseDown(card, { button: 0, clientX: 300, clientY: 183 })
    fireEvent.mouseMove(window, { clientX: 380, clientY: 183 })

    // Still dragging: no mouseup yet, the edge must already have moved.
    expect(edgePath()).not.toBe(before)

    fireEvent.mouseUp(window)
  })

  it('snaps a dragged card onto a neighbour and shows alignment guides', () => {
    const second: WorkflowStep = {
      id: 's2',
      name: 'Verify',
      type: 'agent',
      phase: 'build',
      agentId: 'builder',
      transitions: [{ when: { type: 'always' }, goto: '$done' }],
    }
    const onMoveStep = vi.fn()
    renderDiagram({ steps: [steps[0]!, second], onMoveStep })

    const svg = document.querySelector('svg') as SVGSVGElement
    mockSvgGeometry(svg)

    const implement = screen.getByText('Implement')
    const verify = screen.getByText('Verify')
    const targetX = Number(verify.getAttribute('x'))
    const startX = Number(implement.getAttribute('x'))

    const card = implement.closest('g') as SVGGElement
    fireEvent.mouseDown(card, { button: 0, clientX: 300, clientY: 183 })
    // 4px short of the neighbour's center: within snapping distance.
    fireEvent.mouseMove(window, { clientX: 300 + (targetX - startX) - 4, clientY: 183 })

    const dashed = document.querySelectorAll('svg line[stroke-dasharray]')
    expect(dashed.length).toBeGreaterThan(0)
    const guideX = Number(dashed[0]!.getAttribute('x1'))
    expect(guideX).toBe(targetX)

    fireEvent.mouseUp(window)
    const [, position] = onMoveStep.mock.calls.at(-1)!
    expect(position.x).toBe(targetX)
  })

  it('moves several cards together when they are multi-selected with Cmd/Ctrl', () => {
    const second: WorkflowStep = {
      id: 's2',
      name: 'Verify',
      type: 'agent',
      phase: 'build',
      agentId: 'builder',
      transitions: [{ when: { type: 'always' }, goto: '$done' }],
    }
    const onMoveStep = vi.fn()
    renderDiagram({ steps: [steps[0]!, second], onMoveStep })

    const svg = document.querySelector('svg') as SVGSVGElement
    mockSvgGeometry(svg)

    const implement = screen.getByText('Implement').closest('g') as SVGGElement
    const verify = screen.getByText('Verify').closest('g') as SVGGElement
    const implementX = Number(screen.getByText('Implement').getAttribute('x'))
    const verifyX = Number(screen.getByText('Verify').getAttribute('x'))

    // Ctrl/Cmd+click both cards to build the selection.
    fireEvent.mouseDown(implement, { button: 0, metaKey: true, clientX: implementX, clientY: 183 })
    fireEvent.mouseUp(window)
    fireEvent.mouseDown(verify, { button: 0, metaKey: true, clientX: verifyX, clientY: 300 })
    fireEvent.mouseUp(window)

    // Dragging one selected card now moves the whole selection.
    fireEvent.mouseDown(verify, { button: 0, clientX: verifyX, clientY: 300 })
    fireEvent.mouseMove(window, { clientX: verifyX + 100, clientY: 300 })
    fireEvent.mouseUp(window)

    const moved = Object.fromEntries(onMoveStep.mock.calls.map(([id, pos]) => [id, pos]))
    expect(moved.s1.x).toBe(implementX + 100)
    expect(moved.s2.x).toBe(verifyX + 100)
  })

  it('accepts the macOS Ctrl+click secondary button for multi-selection', () => {
    const second: WorkflowStep = {
      id: 's2',
      name: 'Verify',
      type: 'agent',
      phase: 'build',
      agentId: 'builder',
      transitions: [{ when: { type: 'always' }, goto: '$done' }],
    }
    const onMoveStep = vi.fn()
    renderDiagram({ steps: [steps[0]!, second], onMoveStep })

    const svg = document.querySelector('svg') as SVGSVGElement
    mockSvgGeometry(svg)

    const implement = screen.getByText('Implement').closest('g') as SVGGElement
    const verify = screen.getByText('Verify').closest('g') as SVGGElement
    const implementX = Number(screen.getByText('Implement').getAttribute('x'))
    const verifyX = Number(screen.getByText('Verify').getAttribute('x'))

    // macOS reports Ctrl+left-click as button 2.
    fireEvent.mouseDown(implement, { button: 2, ctrlKey: true, clientX: implementX, clientY: 183 })
    fireEvent.mouseUp(window)
    fireEvent.mouseDown(verify, { button: 2, ctrlKey: true, clientX: verifyX, clientY: 300 })
    fireEvent.mouseUp(window)

    const multiSelected = () => document.querySelectorAll('svg g > circle[fill="#58a6ff"]').length
    expect(multiSelected()).toBe(2)

    fireEvent.mouseDown(verify, { button: 0, clientX: verifyX, clientY: 300 })
    fireEvent.mouseMove(window, { clientX: verifyX + 80, clientY: 300 })
    fireEvent.mouseUp(window)

    const moved = Object.fromEntries(onMoveStep.mock.calls.map(([id, pos]) => [id, pos]))
    expect(moved.s1.x).toBe(implementX + 80)
    expect(moved.s2.x).toBe(verifyX + 80)
  })

  it('toggles a card out of the selection on a second Cmd+click', () => {
    const second: WorkflowStep = {
      id: 's2',
      name: 'Verify',
      type: 'agent',
      phase: 'build',
      agentId: 'builder',
      transitions: [{ when: { type: 'always' }, goto: '$done' }],
    }
    const onMoveStep = vi.fn()
    renderDiagram({ steps: [steps[0]!, second], onMoveStep })

    const svg = document.querySelector('svg') as SVGSVGElement
    mockSvgGeometry(svg)

    const verifyG = screen.getByText('Verify').closest('g') as SVGGElement
    const verifyX = Number(screen.getByText('Verify').getAttribute('x'))

    fireEvent.mouseDown(verifyG, { button: 0, ctrlKey: true, clientX: verifyX, clientY: 300 })
    fireEvent.mouseUp(window)
    fireEvent.mouseDown(verifyG, { button: 0, ctrlKey: true, clientX: verifyX, clientY: 300 })
    fireEvent.mouseUp(window)

    fireEvent.mouseDown(verifyG, { button: 0, clientX: verifyX, clientY: 300 })
    fireEvent.mouseMove(window, { clientX: verifyX + 50, clientY: 300 })
    fireEvent.mouseUp(window)

    const lastCalls = onMoveStep.mock.calls.at(-1)
    expect(lastCalls?.[0]).toBe('s2')
    expect(onMoveStep.mock.calls.every(([id]) => id === 's2')).toBe(true)
  })

  it('drags the Start pill and reports its new position', () => {
    const onMoveTerminal = vi.fn()
    renderDiagram({ onMoveTerminal })

    const svg = document.querySelector('svg') as SVGSVGElement
    mockSvgGeometry(svg)

    const start = screen.getByText('Start').closest('g') as SVGGElement
    fireEvent.mouseDown(start, { button: 0, clientX: 100, clientY: 50 })
    fireEvent.mouseMove(window, { clientX: 140, clientY: 90 })
    fireEvent.mouseUp(window)

    expect(onMoveTerminal).toHaveBeenCalled()
    const [which, position] = onMoveTerminal.mock.calls.at(-1)!
    expect(which).toBe('start')
    expect(position.x).toBe(340)
    expect(position.y).toBeGreaterThan(90)
  })

  it('drags the Done pill and reports its new position', () => {
    const onMoveTerminal = vi.fn()
    renderDiagram({ onMoveTerminal })

    const svg = document.querySelector('svg') as SVGSVGElement
    mockSvgGeometry(svg)

    const done = screen.getByText('Done').closest('g') as SVGGElement
    fireEvent.mouseDown(done, { button: 0, clientX: 100, clientY: 50 })
    fireEvent.mouseMove(window, { clientX: 130, clientY: 70 })
    fireEvent.mouseUp(window)

    const [which] = onMoveTerminal.mock.calls.at(-1)!
    expect(which).toBe('done')
  })

  it('renders saved terminal positions', () => {
    renderDiagram({ terminalPositions: { start: { x: 40, y: 90 }, done: { x: 500, y: 700 } } })
    expect(Number(screen.getByText('Start').getAttribute('x'))).toBe(40)
    expect(Number(screen.getByText('Done').getAttribute('x'))).toBe(500)
  })

  it('does not drag when the diagram is read-only', () => {
    const onMoveStep = vi.fn()
    renderDiagram({ onMoveStep, isReadOnly: true })
    const card = screen.getByText('Implement').closest('g') as SVGGElement
    fireEvent.mouseDown(card, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 200, clientY: 200 })
    fireEvent.mouseUp(window)
    expect(onMoveStep).not.toHaveBeenCalled()
  })

  it('centers the diagram horizontally inside a wider scroll viewport', () => {
    renderDiagram()
    const svg = document.querySelector('svg') as SVGSVGElement
    expect(svg.style.marginLeft).toBe('auto')
    expect(svg.style.marginRight).toBe('auto')
  })
})

describe('FlowDiagram cards', () => {
  afterEach(cleanup)

  it('shows the step name as the title and the agent name underneath', () => {
    renderDiagram()
    const texts = Array.from(document.querySelectorAll('svg text')).map((el) => el.textContent)
    expect(texts).toContain('Implement')
    expect(texts).toContain('Builder')
    expect(texts).toContain('Write the feature')
  })

  it('renders a long title in full across several lines', () => {
    const longName: WorkflowStep[] = [{ ...steps[0]!, name: 'Setting up workspace for the current task' }]
    renderDiagram({ steps: longName })
    const texts = Array.from(document.querySelectorAll('svg text')).map((el) => el.textContent)
    expect(texts.join(' ')).toContain('Setting up workspace for the current task')
    expect(texts.filter((t) => t && 'Setting up workspace for the current task'.includes(t)).length).toBeGreaterThan(1)
  })

  it('renders a long description in full instead of ellipsizing it', () => {
    const long =
      'Implement the task and make sure you fulfil all the acceptance criteria before moving on to verification'
    renderDiagram({ steps: [{ ...steps[0]!, description: long }] })
    const texts = Array.from(document.querySelectorAll('svg text')).map((el) => el.textContent ?? '')
    expect(texts.some((t) => t.endsWith('…'))).toBe(false)
    expect(texts.join(' ')).toContain('moving on to verification')
  })

  it('hides the agent sub-label when it duplicates the title', () => {
    const unnamed: WorkflowStep[] = [{ ...steps[0]!, name: '', description: undefined }]
    renderDiagram({ steps: unnamed })
    const texts = Array.from(document.querySelectorAll('svg text')).map((el) => el.textContent)
    expect(texts.filter((t) => t === 'Builder')).toHaveLength(1)
  })
})
