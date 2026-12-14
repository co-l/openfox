import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { InfoIcon } from './icons'

interface InfoHintProps {
  /** Text revealed when the "i" is activated. */
  hint: string
  /** Accessible label of the trigger, e.g. "About Choice". */
  label: string
}

const POPOVER_WIDTH = 384
const GAP = 8
const MARGIN = 8

/**
 * A small "i" affordance revealing an explanation in a popover.
 *
 * Used next to plugin-contributed options so a user can read an example of what
 * an option does before selecting it. The popover is portalled to the body and
 * positioned against the trigger so it never overflows the viewport (the agent
 * editor is a tall modal, so a plain absolute child would be clipped).
 * Closes on outside click and on Escape.
 */
export function InfoHint({ hint, label }: InfoHintProps) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ top: number; left: number; maxHeight: number } | undefined>(undefined)
  const containerRef = useRef<HTMLSpanElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open) {
      setPosition(undefined)
      return
    }
    const trigger = containerRef.current?.getBoundingClientRect()
    if (!trigger) return
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight
    const width = Math.min(POPOVER_WIDTH, viewportWidth - MARGIN * 2)

    // Prefer the right of the trigger; flip left when it would overflow.
    const spaceRight = viewportWidth - trigger.right - GAP - MARGIN
    const left = spaceRight >= width ? trigger.right + GAP : Math.max(MARGIN, trigger.left - GAP - width)

    const top = Math.max(MARGIN, Math.min(trigger.top, viewportHeight - MARGIN - 200))
    const maxHeight = viewportHeight - top - MARGIN

    setPosition({ top, left, maxHeight })
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (containerRef.current?.contains(target) || popoverRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const onReflow = () => setOpen(false)
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onReflow)
    window.addEventListener('scroll', onReflow, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onReflow)
      window.removeEventListener('scroll', onReflow, true)
    }
  }, [open])

  return (
    <span ref={containerRef} className="relative inline-flex align-middle">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation()
          setOpen((value) => !value)
        }}
        className="inline-flex items-center justify-center w-5 h-5 rounded-full border border-accent-primary/40 bg-accent-primary/10 text-accent-primary hover:bg-accent-primary/25 hover:border-accent-primary transition-colors shrink-0"
      >
        <InfoIcon className="w-3.5 h-3.5" />
      </button>
      {open &&
        position &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={label}
            style={{
              position: 'fixed',
              top: `${position.top}px`,
              left: `${position.left}px`,
              width: `${Math.min(POPOVER_WIDTH, window.innerWidth - MARGIN * 2)}px`,
              maxHeight: `${position.maxHeight}px`,
            }}
            className="z-[100] overflow-auto rounded-lg border border-accent-primary/30 bg-bg-secondary p-3 shadow-xl text-left"
          >
            <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-text-primary">
              {hint}
            </pre>
          </div>,
          document.body,
        )}
    </span>
  )
}
