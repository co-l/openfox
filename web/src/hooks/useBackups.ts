import { useResource } from './useResource'
import { backupsResource } from '../lib/resources'

/**
 * Backup list with implicit loadership via the backups resource cache — any
 * surface that needs backups gets them without remembering to fire a fetch.
 */
export function useBackups() {
  const { data, loading, refresh } = useResource(backupsResource)
  return {
    backups: data?.backups ?? [],
    loading,
    refresh,
  }
}
