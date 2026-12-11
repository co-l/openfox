import type Database from 'better-sqlite3'
import type { Mode } from '../../cli/main.js'

/**
 * Options shared by every route module that reads or writes the persisted
 * database/config. Kept in one place so the shape cannot drift between the
 * auto-update and backup routers.
 */
export interface DatabaseRouteOptions {
  requireAuth?: ((req: import('express').Request) => Promise<boolean>) | undefined
  mode?: Mode | undefined
  databasePath?: string | undefined
  configPath?: string | undefined
  getDb?: (() => Database.Database | null) | undefined
}
