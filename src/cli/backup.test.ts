import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import Database from 'better-sqlite3'
import { runBackupCommand } from './backup.js'

describe('CLI backup command', () => {
  let testDir: string
  let configPath: string
  let dbPath: string

  beforeEach(async () => {
    testDir = await mkdtemp(join(tmpdir(), 'openfox-cli-backup-test-'))
    configPath = join(testDir, 'config.json')
    dbPath = join(testDir, 'sessions.db')

    await writeFile(configPath, JSON.stringify({ version: '1.0.0' }))
    const db = new Database(dbPath)
    db.exec("CREATE TABLE test (id INTEGER PRIMARY KEY, value TEXT); INSERT INTO test (value) VALUES ('hello');")
    db.close()

    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(testDir, { recursive: true, force: true })
  })

  it('prints help when subcommand is missing or help', async () => {
    const code = await runBackupCommand('test', 'help')
    expect(code).toBe(0)
    expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain('openfox backup')
  })

  it('runs create, list, and restore', async () => {
    const createCode = await runBackupCommand('test', 'create', 'test-create')
    expect(createCode).toBe(0)

    const listCode = await runBackupCommand('test', 'list')
    expect(listCode).toBe(0)

    const listOutput = vi.mocked(console.log).mock.calls.flat().join('\n')
    expect(listOutput).toContain('backup-')

    const match = listOutput.match(/(backup-[a-zA-Z0-9_-]+)/)
    expect(match).toBeTruthy()
    const backupId = match![1]

    const restoreCode = await runBackupCommand('test', 'restore', backupId)
    expect(restoreCode).toBe(0)

    const deleteCode = await runBackupCommand('test', 'delete', backupId)
    expect(deleteCode).toBe(0)
  })

  it('returns 1 when restoring without an ID', async () => {
    const code = await runBackupCommand('test', 'restore')
    expect(code).toBe(1)
  })
})
