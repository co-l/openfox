import { useLayoutEffect, useRef } from 'react'
import type { TextareaHTMLAttributes } from 'react'

interface AutoTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Minimum number of visible rows (default 3). */
  rows?: number
}

/**
 * Textarea that always grows to fit its content, so the whole text is visible
 * without scrolling when the panel opens.
 */
export function AutoTextarea({ value, rows = 3, className = '', ...props }: AutoTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null)

  const resize = () => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    // scrollHeight is 0 before layout (and in jsdom/happy-dom): keep the rows
    // fallback instead of collapsing the field.
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`
  }

  useLayoutEffect(resize, [value])

  return (
    <textarea
      ref={ref}
      value={value}
      rows={rows}
      onInput={resize}
      className={`${className} overflow-hidden`}
      {...props}
    />
  )
}
