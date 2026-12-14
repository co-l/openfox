# OpenFox Codebase Guide

> Guidelines for AI coding agents operating in this repository.

## Project Overview

OpenFox is a local-LLM-first agentic coding assistant. It provides:

- **Core Functionality**: Autonomous coding agent that plans, implements, and verifies tasks using local LLMs
- **Dual Modes**: Planner (task breakdown) → Builder (implementation with verification loop)
- **Real-time Communication**: WebSocket-based protocol for streaming agent thoughts, tool calls, and results
- **Persistence**: SQLite database for sessions, projects, and message history
- **LSP Integration**: Language Server Protocol support for diagnostics across multiple languages

### Tech Stack

- **Backend**: TypeScript, Node.js 24+, Hono/Express, WebSocket, SQLite (better-sqlite3)
- **Frontend**: React 19, TailwindCSS, Zustand, Vite
- **LLM Integration**: OpenAI-compatible API (vLLM, sglang, ollama, llamacpp)
- **Testing**: Vitest (unit + e2e)

### Directory Structure

```
/                     # Root: server code lives here (NOT in ./server/)
  src/                # Server source (tools, agents, workflows, database, websocket)
  web/                # React frontend source
  e2e/                # Vitest e2e tests
  e2e-playwright/     # Playwright e2e tests
  dist/               # Build output
  docs/               # Documentation
```

## Build, Lint, Test Commands

### From Root

```bash
npm run build        # Build server (tsup) + web (vite)
npm run dev          # Start CLI dev server (tsx watch) on port 10469
npm run start        # Start production server
npm run test         # Run all tests (unit + e2e)
npm run test:unit    # Run unit tests only
npm run test:e2e     # Run e2e tests only
npm run typecheck    # TypeScript type checking
npm run lint         # ESLint server code
npm run lint:fix     # ESLint with auto-fix
npm run format       # Prettier check
npm run format:fix   # Prettier write
npm run check        # typecheck + duplicate detection
npm run duplicate    # Check for duplicate code (server + web)
```

### Dev server

The dev server can already be running. Do not kill it.

Default ports: **10469** (dev), **10369** (prod). The password is `password`.

If it is not running, use the dev_server tool to start it

### Single Test File

```bash
# Server tests
npx vitest run src/tools/read.test.ts
npx vitest run src/tools/read.test.ts -t "test name"  # Specific test

# Web tests
npx vitest run web/src/hooks/usePromptHistory.test.ts
npx vitest run web/src/components/shared/PromptHistory.test.tsx

# Multiple related test files
npx vitest run web/src/hooks/usePromptHistory.test.ts web/src/components/shared/PromptHistory.test.tsx

# Watch mode
npx vitest --watch src/tools/        # Watch server tests
npx vitest --watch web/src/          # Watch web tests
```

### E2E Tests

```bash
cd e2e
npx vitest run                    # Run all e2e tests
npx vitest run protocol.test.ts   # Run specific test

# Verbose mode (shows tool calls, agent thinking, phase transitions)
OPENFOX_TEST_VERBOSE=true npx vitest run
```

### Testing Workflow

- During development: `npm run test:unit` for quick feedback
- Before considering work done: `npm run test` (full suite must pass)

**Important:** Run both commands without piping to `tail` or `grep` — they're already token-efficient and return errors properly. Grepping hides failure context and leads to wasteful re-runs.

### Git Commands

Precommit hooks take >40s, so always use a 120s timeout when committing:

```bash
git commit -m "message"   # timeout: 120000ms
```

Never skip the hooks unless the user explicitly asks.

### Release

**When asked to publish, read [docs/RELEASE.md](RELEASE.md) and follow the playbook.** It's the single source of truth: changelog generation, version bump, publish, and the merge to `main` (all release work happens on `develop`; `main` only ever receives a successful release).

## Code Conventions

### TypeScript Configuration

Strict mode enabled with:

- `noUncheckedIndexedAccess` - Index access returns `T | undefined`
- `exactOptionalPropertyTypes` - `undefined` not allowed for optional props
- `verbatimModuleSyntax` - Enforces proper import/export syntax
- `noPropertyAccessFromIndexSignature` - Use bracket notation for index signatures

### SVG Icons

All SVG icons must be extracted into `web/src/components/shared/icons/` as reusable components. Each icon gets its own file named `{IconName}Icon.tsx`.

**Forbidden:** Inline `<svg>` elements in component files.

**Allowed exceptions:**

- Complex interactive canvases (e.g., workflow editor diagram)
- Generic pattern components that accept SVG paths as props (e.g., `IconButton`, `ToolIcon`)
- Data visualizations with dynamic content (e.g., `Sparkline`)

**Usage:**

```typescript
import { FolderIcon, CheckIcon, ChevronDownIcon } from './shared/icons'

<FolderIcon className="w-5 h-5 text-accent-primary" />
<CheckIcon />
<ChevronDownIcon rotate={isOpen ? 180 : 0} />
```

### Error Handling

- Custom error classes extend `OpenFoxError`
- In tools, return result objects instead of throwing:

```typescript
return { success: false, error: error.message, durationMs, truncated: false }
```

### Functional Patterns

- Prefer pure functions, immutability, and composition
- Use Zod for runtime validation of config/external input
- Event sourcing pattern for session state (EventStore)

### Internationalization (en + fr)

All user-facing strings ship in English AND French — no fallback, a missing `fr` entry is a type error.

- Web UI strings go through `useT()`/`t({ en, fr })`; the `jsx-no-literals` lint gate enforces this — never bypass it with a disable.
- The gate flags JSX text, string literals (including `cond ? 'a' : 'b'` and `a && 'b'`) and `aria-label`/`placeholder`/`title`/`alt`. Language-neutral glyphs and acronyms (e.g. `MCP`, `99+`) go in the `allowedStrings` allowlist in `eslint.config.js`, not in `t()`.
- If the gate misses a string shape, extend `eslint/jsx-no-literals.mjs` and add a case to `eslint/jsx-no-literals.test.ts` first.
- Never call `useT()` after a conditional early return — keep hooks at the top of the component.
- Server/CLI use `serverT()`/`cliT()`; LLM-facing, external tool output, and dev-facing strings stay English. Full reference: `docs/I18N.md`.

## Design Principles

### Dumb Client, Smart Server

The web client must be as simple as possible - it renders what the server sends without complex data transformations, joins, or lookups. The server is the single source of truth and normalizes data before sending.

**Rationale:** Other UIs (CLI, mobile, VS Code extension) will be built around the server. Business logic and data shaping belong in the server, not duplicated across clients.

### Streaming/Fetch Parity

Data streamed during real-time operations must be identical in shape to data fetched later (e.g., on page reload). The frontend should use the same rendering code regardless of how data arrived.

**Rationale:** If streaming attaches `toolCall.result` inline, then `session.state` must also have `toolCall.result` attached. No conditional frontend logic to reconcile different data shapes.

### Event Sourcing

Session state is derived from EventStore, not persisted directly:

- All state changes go through events
- EventStore replays events to reconstruct state
- Enables time-travel debugging and audit trails

### Resource Cache (Data Loading)

REST/WS-driven data belongs to the data layer, never a component. Define a
`xxxResource` in `web/src/lib/resources.ts` via the `resource()` factory
(keyed, single-flight, freshness-aware) and consume it through
`useResource`/`useResourceWhen` in `web/src/hooks/`. Mounting the hook loads +
retains the cache entry; unmounting releases it — implicit loadership, no
component `useEffect` fetch.

**Do:**

- Create one resource per data domain (keyed by its scope args) + a thin
  `useXxx(scope)` hook; consumers just subscribe, whoever mounts first loads.
- Write WS payloads and POST/PUT responses through `resource.write(data, ...)`
  so every subscriber converges without refetching (see `mcpServersResource`,
  `boardResource`).
- Keep append-only, unbounded streams (e.g. dev-server logs) in a store with
  rAF batching and a cap — replace-on-fetch resources don't fit streaming.

**Don't:**

- Don't fire fetches from a component `useEffect` — it makes the first consumer
  responsible for loading. Real bug this caused: the compact sidebar showed
  "Aucune config" until the dev-server popover mounted and fetched, because the
  fetch lived in `DevServerFooter`. If a fetch is needed on mount, it belongs in
  the data hook or the resource itself.

### `.openfox/` Directory Contract

Every file in `.openfox/` must be **committable** and **meaningful in the project context** — it describes how OpenFox interacts with _this repository_ for any contributor.

**Belongs in `.openfox/`:** `dev.json`, `workspace.json`, `commands/*`, `skills/*`, `workflows/*`, `agents/*`, `scripts/*` — anything that shapes the project's tooling, automation, or agent behavior.

**Does NOT belong:** Personal preferences (model, theme, keybindings, API keys). Those go in the **database** — globally or project-scoped per user.

**Rationale:** Clean repo, no leaked personal config, reliable source of truth for CI and collaborators.

**Workflows:** When asked to create or edit a workflow, load the built-in `workflows` skill via `load_skill("workflows")` — it is the authoritative reference for workflow file format, storage locations (project `.openfox/workflows/` vs global `{configDir}/workflows/`), the full JSON schema, step types, transition conditions, and template variables ([docs/WORKFLOWS.md](docs/WORKFLOWS.md) is a pointer to it). Project workflows belong in `.openfox/workflows/` and are committable.

**Scripts:** Reusable LLM-free shell commands live as `{id}.script.md` in global `{configDir}/scripts/` or project `.openfox/scripts/` (committable). They are managed from **More options → Scripts** and referenced from a workflow `shell` step via `scriptId`. Prefer a script over an `agent` step for deterministic work — no tokens, no hallucination. A script can ask the human a question mid-run with the same mechanism as `ask_user`: call `openfox ask --question "…" [--type choice --option A --option B]` — the server injects `OPENFOX_SERVER_URL`/`OPENFOX_SESSION_ID`, the question is registered in the shared pending-question registry and rendered above the composer (`ScriptQuestionBanner`), and the answer is printed on stdout (exit 0 answered, 2 skipped, 1 error).

**Plugins:** When asked to create or edit a plugin, read [docs/PLUGINS.md](docs/PLUGINS.md) — the authoritative reference for the `openfox/plugin` contract (manifest, registry API, UI slots, settings, hooks, RPC, transitions, versioning, trust model). For host internals (lifecycle, install pipeline, wiring) see [docs/PLUGIN-ARCHITECTURE.md](docs/PLUGIN-ARCHITECTURE.md). The reference implementation lives in [examples/hello-plugin](examples/hello-plugin). Plugins run in-process with full trust; never load project-local plugin code from a cloned repo.
**Plugin seams beyond the basics:** a plugin can contribute a workflow step type
(`registry.registerWorkflowStepType` → steps stored as `type: 'plugin'`, executed by
`src/server/workflows/executor.ts` via `src/server/plugins/workflow-step-types.ts`), gate a
tool at runtime with `available()` (hides it from the model when false), and return
`metadata.pluginMetadata` from a tool for a declarative chat card. The web renders plugin
step parameters and metadata from those declarative schemas — never add plugin-specific code
to the core or the web.

## TDD Workflow

When fixing or refactoring: write/update the failing test FIRST, then make it pass.

## Debugging

Need to trace through a session, understand why the agent did something, or find that pesky bug? Check out [docs/SESSION-DEBUGGING.md](SESSION-DEBUGGING.md) — it has everything you need to query the database directly, including DB locations, table schemas, event types, and ready-to-use queries.

**Event handling in nested components:** When a child button is inside a parent with `onClick`, both fire even with `stopPropagation`. Use `e.nativeEvent.stopImmediatePropagation()` to prevent parent handlers.

## Database & Config Locations

|                | Production                           | Development                              |
| -------------- | ------------------------------------ | ---------------------------------------- |
| **Config dir** | `~/.config/openfox/`                 | `~/.config/openfox-dev/`                 |
| **Database**   | `~/.local/share/openfox/sessions.db` | `~/.local/share/openfox-dev/sessions.db` |

**Port-based distinction:** Port **10369** is always production. Dev servers start at **10370** and increment (10371, 10372, ...) depending on project startup order (prod proxifies the dev server on its own port + N).

## Production Config

NEVER modify production configuration files (e.g., `~/.config/openfox/`). These are user-specific and should only be changed by the user.

## Cross-Project Dependencies

**Consumes**: OpenFox plugins (in `openfox-plugins/`), Agent Office (via `openfox-plugins/openfox-agent-office`).

**Consumed by**: all OpenFox plugins (via `openfox/provider` or `openfox/plugin`), `openfox-plugins/openfox-agent-office` (runs Agent Office as a managed sub-process), `agent-office-plugins/agentoffice-openfox` (reverse bridge).

**Touchpoints**:

- Plugins: `src/plugin/index.ts` (registry), `src/provider/index.ts` (LLM providers)
- Agent Office: `src/server/routes/` (HTTP API), `src/server/ws/` (WebSocket)

## Known Gotchas

- `dist/` is the entry point loaded by plugins, not `src/`. Always build after modifying.
- `e2e-playwright/` is heavy, read only for e2e tests.
- Dev server may already be running. Do not kill it.
- `.test.ts` files are co-located in `src/`, not in a separate `tests/` directory.
- `credentials.json` and `credentials.key` in provider plugins must never be committed.

## Do Not Read / Do Not Touch

- `node_modules/`, `dist/`, `build/`, `.git/`
- `e2e-playwright/` (except for e2e tests)
- `~/.config/openfox/`, `~/.local/share/openfox/` (production config)

## Further Reading

- [docs/PROJECT.md](docs/PROJECT.md) — detailed description, internal architecture, primary flows
- [docs/PLUGINS.md](docs/PLUGINS.md) — plugin architecture
- [docs/PLUGIN-ARCHITECTURE.md](docs/PLUGIN-ARCHITECTURE.md) — detailed plugin API
- [docs/WORKFLOWS.md](docs/WORKFLOWS.md) — workflow format
- [docs/I18N.md](docs/I18N.md) — internationalization
- [docs/SESSION-DEBUGGING.md](docs/SESSION-DEBUGGING.md) — session debugging
- [docs/RELEASE.md](docs/RELEASE.md) — release procedure

---

> After any change affecting structure, a command, a convention, an inter-project contract, or a primary flow, update this file and/or `docs/PROJECT.md` in the same commit. If any information here is inaccurate, fix it.
