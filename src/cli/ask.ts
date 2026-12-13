/**
 * `openfox ask` — ask the human a question from a script.
 *
 * Used by scripts spawned by the server (which injects `OPENFOX_SERVER_URL`,
 * `OPENFOX_SESSION_ID` and, when a password is set, `OPENFOX_SESSION_TOKEN`).
 * The question lands in the very same pending-question registry the `ask_user`
 * tool uses, so the human answers it in the regular chat card.
 *
 * Output contract (what scripts parse):
 *   - answered  → the answer on stdout, exit code 0
 *   - skipped   → nothing on stdout, exit code 2
 *   - failure   → error on stderr, exit code 1
 */

import { cliT } from './i18n.js'

export interface AskOptions {
  question: string
  type?: 'text' | 'confirm' | 'choice'
  options?: string[]
  /** Overrides for the environment-injected connection settings. */
  serverUrl?: string
  sessionId?: string
  token?: string
  timeoutMs?: number
}

export interface AskResult {
  exitCode: number
  stdout: string
  stderr: string
}

function printAskHelp(): void {
  console.log(
    cliT({
      en: `
Usage: openfox ask --question "<text>" [options]

Ask the human a question from a script. Blocks until answered.

Options:
  -q, --question <text>   The question to ask (required)
  -t, --type <type>       text | confirm | choice (default: text)
  -o, --option <label>    One choice option; repeat for several (choice only)
      --url <url>         Server URL (default: $OPENFOX_SERVER_URL)
      --session <id>      Session to ask in (default: $OPENFOX_SESSION_ID)
      --timeout <sec>     Give up after this long (default: 1800)

Exit codes: 0 answered (answer on stdout), 2 skipped, 1 error.
`,
      fr: `
Utilisation : openfox ask --question "<texte>" [options]

Poser une question à l'humain depuis un script. Bloque jusqu'à la réponse.

Options :
  -q, --question <texte>  La question à poser (requis)
  -t, --type <type>       text | confirm | choice (défaut : text)
  -o, --option <label>    Une option de choix ; répéter pour plusieurs (choice)
      --url <url>         URL du serveur (défaut : $OPENFOX_SERVER_URL)
      --session <id>      Session où poser la question (défaut : $OPENFOX_SESSION_ID)
      --timeout <sec>     Abandonner après ce délai (défaut : 1800)

Codes de sortie : 0 répondu (réponse sur stdout), 2 passé, 1 erreur.
`,
    }),
  )
}

/** Ask the question over HTTP. Pure function so tests can call it directly. */
export async function askOverHttp(options: AskOptions): Promise<AskResult> {
  const serverUrl = options.serverUrl ?? process.env['OPENFOX_SERVER_URL']
  const sessionId = options.sessionId ?? process.env['OPENFOX_SESSION_ID']
  const token = options.token ?? process.env['OPENFOX_SESSION_TOKEN']

  if (!serverUrl || !sessionId) {
    return {
      exitCode: 1,
      stdout: '',
      stderr: cliT({
        en: 'openfox ask must run inside an OpenFox script (OPENFOX_SERVER_URL / OPENFOX_SESSION_ID are not set).',
        fr: 'openfox ask doit être lancé depuis un script OpenFox (OPENFOX_SERVER_URL / OPENFOX_SESSION_ID absents).',
      }),
    }
  }

  const type = options.type ?? 'text'
  if (type === 'choice' && (!options.options || options.options.length === 0)) {
    return {
      exitCode: 1,
      stdout: '',
      stderr: cliT({
        en: '--type choice requires at least one --option.',
        fr: '--type choice requiert au moins une --option.',
      }),
    }
  }

  const controller = new AbortController()
  const timeoutMs = options.timeoutMs ?? 30 * 60 * 1000
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(`${serverUrl.replace(/\/$/, '')}/api/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'x-session-token': token } : {}),
      },
      body: JSON.stringify({
        sessionId,
        question: options.question,
        type,
        ...(options.options ? { options: options.options } : {}),
      }),
      signal: controller.signal,
    })

    const body = (await response.json().catch(() => ({}))) as {
      answer?: string
      skipped?: boolean
      error?: string
    }

    if (response.status === 408) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: body.error ?? cliT({ en: 'The question timed out.', fr: 'La question a expiré.' }),
      }
    }
    if (!response.ok) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: body.error ?? `HTTP ${response.status}`,
      }
    }
    if (body.skipped) {
      return { exitCode: 2, stdout: '', stderr: '' }
    }
    return { exitCode: 0, stdout: body.answer ?? '', stderr: '' }
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError'
    return {
      exitCode: 1,
      stdout: '',
      stderr: aborted
        ? cliT({ en: 'The question timed out.', fr: 'La question a expiré.' })
        : cliT(
            { en: 'Could not reach the OpenFox server: {{error}}', fr: 'Serveur OpenFox injoignable : {{error}}' },
            { error: error instanceof Error ? error.message : String(error) },
          ),
    }
  } finally {
    clearTimeout(timer)
  }
}

/** CLI entry point: parse `argv`-style args and print the result. */
export async function runAskCommand(args: string[]): Promise<number> {
  let question = ''
  let type: 'text' | 'confirm' | 'choice' | undefined
  const options: string[] = []
  let serverUrl: string | undefined
  let sessionId: string | undefined
  let timeoutMs: number | undefined

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    const next = (): string => args[++i] ?? ''
    switch (arg) {
      case '-h':
      case '--help':
        printAskHelp()
        return 0
      case '-q':
      case '--question':
        question = next()
        break
      case '-t':
      case '--type': {
        const value = next()
        if (value === 'text' || value === 'confirm' || value === 'choice') type = value
        break
      }
      case '-o':
      case '--option':
        options.push(next())
        break
      case '--url':
        serverUrl = next()
        break
      case '--session':
        sessionId = next()
        break
      case '--timeout': {
        const seconds = Number(next())
        if (Number.isFinite(seconds) && seconds > 0) timeoutMs = seconds * 1000
        break
      }
      default:
        break
    }
  }

  if (!question) {
    printAskHelp()
    return 1
  }

  const result = await askOverHttp({
    question,
    ...(type ? { type } : {}),
    ...(options.length > 0 ? { options } : {}),
    ...(serverUrl ? { serverUrl } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(timeoutMs ? { timeoutMs } : {}),
  })

  if (result.stderr) process.stderr.write(result.stderr + '\n')
  if (result.stdout) process.stdout.write(result.stdout + '\n')
  return result.exitCode
}
