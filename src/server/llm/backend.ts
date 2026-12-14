/**
 * LLM Backend capabilities and display names.
 * Supports vLLM, SGLang, Ollama, and llama.cpp inference engines.
 */

export type Backend =
  | 'vllm'
  | 'sglang'
  | 'ollama'
  | 'llamacpp'
  | 'lmstudio'
  | 'unsloth'
  | 'opencode-go'
  | 'openai'
  | 'anthropic'
  | 'laya'
  | 'unknown'

export interface BackendCapabilities {
  /** Whether chat_template_kwargs with enable_thinking works (vLLM/SGLang) */
  supportsChatTemplateKwargs: boolean
  /** Whether top_k parameter is supported in OpenAI-compatible mode */
  supportsTopK: boolean
  /** Whether the client uses Ollama's native /api/chat (consumes num_ctx) */
  supportsNumCtx: boolean
  /**
   * Whether reasoning effort must be routed through chat_template_kwargs
   * (llama.cpp only populates Jinja template variables from kwargs; a
   * top-level reasoning_effort body field is silently ignored).
   */
  routesEffortViaChatTemplateKwargs: boolean
  /**
   * Whether the backend expects max_completion_tokens instead of max_tokens
   * (OpenAI's newer models reject max_tokens outright).
   */
  usesMaxCompletionTokens: boolean
}

const BACKEND_CAPABILITIES: Record<Backend, BackendCapabilities> = {
  vllm: {
    supportsChatTemplateKwargs: true,
    supportsTopK: true,
    supportsNumCtx: false,
    routesEffortViaChatTemplateKwargs: false,
    usesMaxCompletionTokens: false,
  },
  sglang: {
    supportsChatTemplateKwargs: true,
    supportsTopK: true,
    supportsNumCtx: false,
    routesEffortViaChatTemplateKwargs: false,
    usesMaxCompletionTokens: false,
  },
  openai: {
    supportsChatTemplateKwargs: false,
    supportsTopK: false,
    supportsNumCtx: false,
    routesEffortViaChatTemplateKwargs: false,
    usesMaxCompletionTokens: true,
  },
  anthropic: {
    supportsChatTemplateKwargs: false,
    supportsTopK: false,
    supportsNumCtx: false,
    routesEffortViaChatTemplateKwargs: false,
    usesMaxCompletionTokens: false,
  },
  ollama: {
    supportsChatTemplateKwargs: false,
    supportsTopK: false,
    supportsNumCtx: true,
    routesEffortViaChatTemplateKwargs: false,
    usesMaxCompletionTokens: false,
  },
  llamacpp: {
    supportsChatTemplateKwargs: false,
    supportsTopK: true,
    supportsNumCtx: false,
    routesEffortViaChatTemplateKwargs: true,
    usesMaxCompletionTokens: false,
  },
  lmstudio: {
    supportsChatTemplateKwargs: false,
    supportsTopK: true,
    supportsNumCtx: false,
    routesEffortViaChatTemplateKwargs: false,
    usesMaxCompletionTokens: false,
  },
  // Unsloth Studio serves an OpenAI-compatible API on a local port.
  unsloth: {
    supportsChatTemplateKwargs: false,
    supportsTopK: true,
    supportsNumCtx: false,
    routesEffortViaChatTemplateKwargs: false,
    usesMaxCompletionTokens: false,
  },
  'opencode-go': {
    supportsChatTemplateKwargs: false,
    supportsTopK: true,
    supportsNumCtx: false,
    routesEffortViaChatTemplateKwargs: false,
    usesMaxCompletionTokens: false,
  },
  // The Laya decision engine speaks a transport-only protocol: it takes text
  // and returns one typed answer, so none of the sampling knobs apply.
  laya: {
    supportsChatTemplateKwargs: false,
    supportsTopK: false,
    supportsNumCtx: false,
    routesEffortViaChatTemplateKwargs: false,
    usesMaxCompletionTokens: false,
  },
  unknown: {
    supportsChatTemplateKwargs: true,
    supportsTopK: true,
    supportsNumCtx: false,
    routesEffortViaChatTemplateKwargs: false,
    usesMaxCompletionTokens: false,
  },
}

export function getBackendCapabilities(backend: Backend): BackendCapabilities {
  // A plugin-contributed backend reaches this map before the host knows it.
  // Falling back to `unknown` keeps every caller's `.supportsX` read safe
  // instead of handing them `undefined` (which crashed a chat turn).
  return BACKEND_CAPABILITIES[backend] ?? BACKEND_CAPABILITIES.unknown
}

/**
 * Well-known hosted API hosts and the backend they speak. Used to rescue
 * providers saved with an "unknown" backend (e.g. a preset that did not set
 * one) so the correct capabilities apply at request time.
 */
const HOST_BACKEND_MAP: Record<string, Backend> = {
  'api.openai.com': 'openai',
  'api.anthropic.com': 'anthropic',
}

/**
 * Detect the backend from a provider URL host, or undefined when the host is
 * not a known hosted API.
 */
export function detectBackendFromUrl(url: string): Backend | undefined {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return HOST_BACKEND_MAP[host]
  } catch {
    return undefined
  }
}

/** Provider behavior defaults derived from the URL host (same rescue pattern as the backend map). */
export interface UrlProviderDefaults {
  /** Field the provider reads chain-of-thought from in assistant history. */
  thinkingField?: string
  /** Whether to echo chain-of-thought back on assistant history messages. */
  sendReasoningInMessages?: boolean
}

const HOST_PROVIDER_DEFAULTS: Record<string, UrlProviderDefaults> = {
  // DeepSeek's official API requires reasoning echoed under `reasoning_content`
  // (its own output field) — anything else is ignored or 400s on tool calls.
  'api.deepseek.com': { thinkingField: 'reasoning_content' },
  // OpenCode Go's gateway forwards requests raw to upstreams whose strict
  // schemas reject reasoning echoes on assistant history (e.g. GLM 400s with
  // "Extra inputs are not permitted, field: messages[N].reasoning"). This
  // overrides a persisted true so existing configs are rescued too.
  'opencode.ai': { sendReasoningInMessages: false },
}

/**
 * Provider defaults derived from a provider URL host, or undefined when the
 * host is not a known hosted API. Used to fix existing configs that predate a
 * provider behavior (e.g. missing thinkingField) without re-running auto-config.
 */
export function detectProviderDefaultsFromUrl(url: string): UrlProviderDefaults | undefined {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return HOST_PROVIDER_DEFAULTS[host]
  } catch {
    return undefined
  }
}

/** Display name for each backend */
export function getBackendDisplayName(backend: Backend): string {
  switch (backend) {
    case 'vllm':
      return 'vLLM'
    case 'sglang':
      return 'SGLang'
    case 'ollama':
      return 'Ollama'
    case 'llamacpp':
      return 'llama.cpp'
    case 'lmstudio':
      return 'LM Studio'
    case 'unsloth':
      return 'Unsloth Studio'
    case 'opencode-go':
      return 'OpenCode Go'
    case 'openai':
      return 'OpenAI'
    case 'anthropic':
      return 'Anthropic'
    case 'laya':
      return 'Laya'
    case 'unknown':
      return 'Other'
  }
}
