---
name: scripts
description: 'Author and manage OpenFox scripts (.script.md): reusable LLM-free shell commands, storage locations, frontmatter fields, and how workflows reference them via scriptId.'
metadata:
  version: 1.0.0
  openfox:
    displayName: Scripts
---

# OpenFox Scripts — Authoring Reference

Authoritative reference for creating and editing OpenFox **scripts** (`{id}.script.md`).
A script is a **reusable shell command with no LLM involvement** — it costs zero tokens,
cannot hallucinate, and is deterministic. Registry implementation:
`src/server/scripts/registry.ts`, routes: `src/server/routes/scripts.ts`, execution:
`src/server/workflows/executor.ts` (`scriptId`) via `src/server/workflows/parallel.ts`.

When the user asks you to create or edit a script, follow this document.

**When to prefer a script over an `agent` step:** anything that is always the same
command — fetching a ticket, assigning an issue, running a linter, generating a changelog,
opening a PR, posting a review. If the agent would just retype the same shell command
every run, it belongs in a script.

---

## 1. Storage Locations & Precedence

Scripts are markdown files with YAML frontmatter and extension `.script.md` (never `.md`,
never `.json`). Two tiers, merged **by `metadata.id`** with later tiers overriding earlier:

| Tier        | Location                                       | Notes                                                    |
| ----------- | ---------------------------------------------- | -------------------------------------------------------- |
| **User**    | `{configDir}/scripts/{id}.script.md`           | Per-user, machine-local.                                 |
| **Project** | `{projectDir}/.openfox/scripts/{id}.script.md` | Committed to the repo. **Recommended for team scripts.** |

**Precedence (highest wins):** `project > user`. A project script with the same
`metadata.id` as a user script replaces it everywhere (launcher and workflows).

A bundled **defaults** tier also exists in the product (`src/server/scripts/defaults/`),
but it ships empty — do not author into it.

**Config dirs:** production `~/.config/openfox/` (macOS:
`~/Library/Application Support/openfox/`), development `~/.config/openfox-dev/` (macOS:
`~/Library/Application Support/openfox-dev/`).

The filename **must** be `{id}.script.md` where `id` matches the frontmatter `metadata.id`
convention below. A file whose frontmatter has no `id`, or whose body is empty, is
silently skipped by the loader.

---

## 2. File Shape

```markdown
---
id: jira-setup
name: Jira setup + assign
description: Fetches the US and assigns it to the current user.
timeout: 30000
---

./scripts/jira-setup.sh {{issue}}
```

- **Frontmatter** holds the metadata.
- **Body** is the shell command, verbatim. It is the `command` field the runtime executes.
- The body runs through the platform shell (`getPlatformShell()`) in the **session
  workdir**, exactly like a workflow `shell` step.

### 2.1 Frontmatter fields

| Field         | Required | Type   | Meaning                                                                                                                           |
| ------------- | -------- | ------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | **yes**  | string | Slug `[a-z0-9-]`. Doubles as the filename and as the `scriptId` in workflows.                                                     |
| `name`        | **yes**  | string | Human-readable label shown in the launcher and the workflow step picker.                                                          |
| `description` | no       | string | One line shown under the name. Use it to say _what it does_, not how.                                                             |
| `timeout`     | no       | number | Milliseconds. Defaults to `60000`. A timed-out run resolves as a failed run.                                                      |
| `inputs`      | no       | array  | Declared launch inputs (typed widgets). See §3. When omitted, the command's `{{placeholders}}` are asked as required text fields. |

There is no `successExitCodes` on a script: exit code `0` is success, anything else is
failure. A workflow step that references a script can still override
`successExitCodes` on the **step** itself.

---

## 3. How Scripts Are Launched

Two entry points, both LLM-free:

1. **Launcher** — chat composer → **More options** → **Scripts** tab. Clicking a script
   runs it in the current session workdir and shows the combined stdout/stderr.
   **Manage Scripts…** opens the CRUD modal (create / edit / duplicate / delete / run).
2. **Workflow `shell` step** — set `scriptId` instead of `command`. See §4.

**Inputs.** Two ways to declare them:

1. **Implicit** — any `{{placeholder}}` in the body that is not a runtime variable
   becomes a **required text** input. `echo hi {{who}}` asks for `who`.
2. **Declared** (`inputs` in the frontmatter) — explicit, typed, with defaults and
   options. A declared list **wins entirely** over the inferred placeholders.

```yaml
---
id: deploy
name: Deploy
inputs:
  - id: env
    label: Environment
    type: select # text | textarea | number | boolean | select
    options: [dev, prod]
    defaultValue: prod
    required: true
    position: 0
  - id: dry
    label: Dry run
    type: boolean
    defaultValue: 'true'
    position: 1
  - id: note
    label: Release note
    type: textarea
    position: 2
---
deploy {{env}} --dry={{dry}} --note "{{note}}"
```

- Supported `type`s: `text` (default), `textarea`, `number`, `boolean`, `select`.
- `select` needs `options`; the default falls back to the first option.
- `boolean` renders a toggle and resolves to the literal `true` / `false` string.
- `required` blocks _Run_ until filled — a select or boolean default satisfies it.
- The launch modal blocks _Run_ until every input is filled, then trims the values.
- Runtime variables never asked for: `{{workdir}}`, `{{reason}}`, and any dotted key
  (`{{stepOutput.stdout}}`).
- Placeholders left unresolved stay literal, so guard for them in the body (§5).

**The run shows up in the conversation.** When a script is launched from a session, two
system messages are appended to the chat feed — the resolved command (with its parameters)
and its output with the exit code — so the user can see and audit what ran without any LLM
turn. Launches without a session just return the result.

HTTP surface (never needed unless the user asks you to script against OpenFox itself):

| Method | Path                   | Purpose                                                            |
| ------ | ---------------------- | ------------------------------------------------------------------ |
| GET    | `/api/scripts`         | List (defaults / userItems / projectItems, each with `paramNames`) |
| GET    | `/api/scripts/:id`     | Read one                                                           |
| POST   | `/api/scripts`         | Create (`destination: 'user' \| 'project'`)                        |
| PUT    | `/api/scripts/:id`     | Update                                                             |
| DELETE | `/api/scripts/:id`     | Delete                                                             |
| POST   | `/api/scripts/:id/run` | **Execute** it in `?workdir=`, body `{ "params": { … } }`          |

---

## 4. Using a Script from a Workflow

A `shell` step (top-level, or a `shell` child of a `parallel` step) accepts `scriptId`:

```json
{
  "id": "jira_setup",
  "name": "Jira setup + assign",
  "type": "shell",
  "phase": "build",
  "scriptId": "jira-setup",
  "command": "",
  "transitions": [
    { "when": { "type": "step_result", "result": "success" }, "goto": "plan" },
    { "when": { "type": "always" }, "goto": "$blocked" }
  ]
}
```

Rules:

- **`scriptId` wins over `command`.** When it is set, `command` is ignored entirely — you
  may leave `command` empty or omit it.
- **Unknown `scriptId`** ⇒ the step resolves with `result: "error"` (the workflow is not
  crashed; branch on it if it matters).
- `stepOutput` is unchanged: `stdout`, `stderr`, `exitCode` (string).
- The step's own `timeout` / `successExitCodes` still apply and override the script's
  `timeout` for that step.
- Template variables in the **script body** are resolved before execution, so
  `{{workdir}}`, `{{issue}}`, `{{stepOutput.stdout}}` etc. work exactly as in an inline
  `command` (see the `workflows` skill §6).

---

## 5. Template Variables in Scripts

The body supports the same variables as a workflow `shell` command. The most useful:

| Variable                  | Value                                        |
| ------------------------- | -------------------------------------------- |
| `{{workdir}}`             | Session effective working directory          |
| `{{<param>}}`             | Workflow launch parameter (e.g. `{{issue}}`) |
| `{{stepOutput.stdout}}`   | Previous shell step stdout                   |
| `{{stepOutput.stderr}}`   | Previous shell step stderr                   |
| `{{stepOutput.exitCode}}` | Previous shell step exit code                |
| `{{reason}}`              | Human-readable workflow reason               |

A placeholder with no supplied value is left **literal** (`{{issue}}` stays `{{issue}}`).
Guard for that in the script if it matters:

```sh
issue="${1:-{{issue}}}"
[ "$issue" = "{{issue}}" ] && { echo "issue required" >&2; exit 2; }
```

---

## 6. Authoring Checklist (do this every time)

1. **Pick scope.** Team/repo tooling → `.openfox/scripts/` (committable). Personal →
   `{configDir}/scripts/`.
2. **Slug the ID** — lowercase `[a-z0-9-]`, filename `{id}.script.md`.
3. **Fill `name`** with a human label; add `description` (one line) when the name is not
   self-explanatory.
4. **Add `timeout`** for anything that can hang (network calls, package installs).
5. **Write the body as the real command** — not a description of it. It is executed
   verbatim through the platform shell in the session workdir.
6. **Quote paths** and use `set -euo pipefail` for multi-line scripts.
7. **Never hardcode secrets.** Read them from the environment
   (`${JIRA_TOKEN:?}`), never inline them in the file — scripts are committed.
8. **Make failures loud.** Exit non-zero with a message on `stderr`; the workflow step
   branches on success/failure, so a silent `exit 0` defeats it.
9. **Declare inputs.** Either inline as `{{placeholders}}` (plain required text) or
   explicitly in `inputs` when you want a `select` / `boolean` / `textarea` / `number`
   widget, a default, or an option list. A placeholder with no value runs literally.
10. **Wire it into a workflow** with `scriptId` (not `command`) when the point is
    determinism — that is the whole reason scripts exist.
11. **Verify:** run it from **More options → Scripts** and check the shown exit code and
    output before referencing it from a workflow.

---

## 7. Worked Examples

### 7.1 Single-line deterministic step

```markdown
---
id: git-status-short
name: Git status (short)
description: Compact working-tree status.
timeout: 10000
---

git status --short --branch
```

### 7.2 Parameterized ticket assignment

```markdown
---
id: jira-setup
name: Jira setup + assign
description: Fetch the US and assign it to the current user.
timeout: 30000
---

set -euo pipefail
issue="{{issue}}"
if [ "$issue" = "{{issue}}" ]; then
  echo "usage: /us-to-mr ABC-123" >&2
  exit 2
fi
jira issue assign "$issue" "$(jira me)"
jira issue view "$issue" --raw
```

Used by a workflow step:

```json
{
  "id": "jira_setup",
  "name": "Jira setup + assign",
  "type": "shell",
  "phase": "build",
  "scriptId": "jira-setup",
  "transitions": [
    { "when": { "type": "step_result", "result": "success" }, "goto": "plan" },
    { "when": { "type": "step_result", "result": "failure" }, "goto": "fix_ticket" },
    { "when": { "type": "always" }, "goto": "$blocked" }
  ]
}
```

### 7.3 Parallel-friendly diagnostic

```markdown
---
id: env-probe
name: Environment probe
description: Node / pnpm / git versions for bug reports.
---

printf 'node %s\npnpm %s\ngit %s\n' "$(node -v)" "$(pnpm -v 2>/dev/null || echo -)" "$(git --version | awk '{print $3}')"
```

Reference it as a `shell` **child** inside a `parallel` step to run it alongside a
sub-agent.

---

## 8. Troubleshooting

| Symptom                                            | Cause                                                                     | Fix                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------ |
| Script does not appear in the launcher             | File not named `{id}.script.md`, or frontmatter lacks `id`, or body empty | Rename the file, add `id`, put the command in the body |
| Workflow step resolves `error`                     | `scriptId` does not match any loaded script id                            | Check the id and the scope (project overrides user)    |
| Step runs the inline command instead of the script | `scriptId` was not written, or misspelled key                             | Use the exact key `scriptId`                           |
| Script times out                                   | No / too small `timeout`                                                  | Raise `timeout` on the script or on the workflow step  |
| `{{issue}}` arrives literally                      | No value for the placeholder was supplied                                 | Guard with the pattern in §5                           |
| Script "succeeds" but did nothing                  | Commands are executed verbatim — a typo exits `0` in some shells          | Use `set -euo pipefail` and echo what you did          |
