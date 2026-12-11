import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import express from 'express'
import Database from 'better-sqlite3'
import { createBackupRoutes } from './backups.js'

describe('Backup Routes', () => {
  let app: express.Express
  let server: ReturnType<typeof app.listen>
  let baseUrl: string
  let testDir: string
  let configPath: string
  let dbPath: string

  beforeEach(async () => {
    testDir = await mkdtemp(join(tmpdir(), 'openfox-backups-route-test-'))
    configPath = join(testDir, 'config.json')
    dbPath = join(testDir, 'sessions.db')

    await writeFile(configPath, JSON.stringify({ version: '1.0.0', key: 'value' }))
    const db = new Database(dbPath)
    db.exec("CREATE TABLE test (id INTEGER PRIMARY KEY, msg TEXT); INSERT INTO test (msg) VALUES ('init');")
    db.close()

    app = express()
    app.use(express.json())
    app.use(
      '/api/backups',
      createBackupRoutes({
        mode: 'test',
        configPath,
        databasePath: dbPath,
      }),
    )

    return new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://localhost:${(server.address() as any).port}`
        resolve()
      })
    })
  })

  afterEach(async () => {
    server?.close()
    await rm(testDir, { recursive: true, force: true })
  })

  it('lists backups (starts empty)', async () => {
    const res = await fetch(`${baseUrl}/api/backups`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { backups: unknown[] }
    expect(Array.isArray(body.backups)).toBe(true)
  })

  it('creates, restores, and deletes a backup', async () => {
    const createRes = await fetch(`${baseUrl}/api/backups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'route-test', channel: 'pre-release' }),
    })
    expect(createRes.status).toBe(201)
    const createBody = (await createRes.json()) as {
      success: boolean
      backup: { id: string; reason: string; channel: string }
    }
    expect(createBody.success).toBe(true)
    expect(createBody.backup.reason).toBe('route-test')
    expect(createBody.backup.channel).toBe('pre-release')

    const backupId = createBody.backup.id

    const listRes = await fetch(`${baseUrl}/api/backups`)
    const listBody = (await listRes.json()) as { backups: { id: string }[] }
    expect(listBody.backups.some((b) => b.id === backupId)).toBe(true)

    await writeFile(configPath, JSON.stringify({ version: '2.0.0', key: 'tampered' }))

    const restoreRes = await fetch(`${baseUrl}/api/backups/${backupId}/restore`, {
      method: 'POST',
    })
    expect(restoreRes.status).toBe(200)
    const restoreBody = (await restoreRes.json()) as { success: boolean; backupId: string }
    expect(restoreBody.success).toBe(true)
    expect(restoreBody.backupId).toBe(backupId)

    const deleteRes = await fetch(`${baseUrl}/api/backups/${backupId}`, {
      method: 'DELETE',
    })
    expect(deleteRes.status).toBe(200)
  })
})
