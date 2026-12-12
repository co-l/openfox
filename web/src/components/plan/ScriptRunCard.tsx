import { useT } from '../../hooks/useT'
import type { Message } from '@shared/types.js'

/** Colour used for script messages in the chat feed (mirrors the server). */
const SCRIPT_COLOR = '#22c55e'

interface ScriptRunCardProps {
  message: Message
  /** `command` renders the invocation, `output` renders the result. */
  variant: 'command' | 'output'
}

/** Split a message body into free text and its first ``` fenced block. */
function splitFence(content: string): { text: string; code: string | null } {
  const match = content.match(/```[^\n]*\n([\s\S]*?)\n?```/)
  if (!match) return { text: content.trim(), code: null }
  const code = match[1] ?? ''
  const text = content.replace(match[0], '').trim()
  return { text, code }
}

/**
 * Renders a script run in the conversation: the resolved command (green) and
 * its output with the exit code (yellow), matching how workflow shell steps
 * appear. The fenced code block is extracted so it renders as code instead of
 * literal backticks.
 */
export function ScriptRunCard({ message, variant }: ScriptRunCardProps) {
  const t = useT()
  const { text, code } = splitFence(message.content)
  const isOutput = variant === 'output'

  return (
    <div className="feed-item">
      <div className="rounded p-2 bg-bg-tertiary/50 border-l-[3px]" style={{ borderLeftColor: SCRIPT_COLOR }}>
        <span className="text-[10px] block mb-1 font-mono" style={{ color: SCRIPT_COLOR }}>
          {isOutput ? t({ en: 'script output', fr: 'sortie du script' }) : t({ en: 'script', fr: 'script' })}
        </span>
        {text && <div className="text-xs text-text-secondary mb-1 font-mono">{text}</div>}
        {code !== null && (
          <pre className="whitespace-pre-wrap break-words font-mono text-xs text-text-primary bg-bg-primary/60 rounded p-2 overflow-x-auto">
            {code}
          </pre>
        )}
      </div>
    </div>
  )
}
