import { create } from 'zustand'
import { appUrl } from '../lib/basePath'

type UpdateStatus = 'idle' | 'checking' | 'upToDate' | 'available' | 'error'

interface UpdateState {
  status: UpdateStatus
  current: string | null
  latest: string | null
  check: (force?: boolean, channel?: string) => Promise<void>
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: 'idle',
  current: null,
  latest: null,

  check: async (force?: boolean, channel?: string) => {
    if (!force && get().status === 'checking') return
    set({ status: 'checking' })
    try {
      const params = new URLSearchParams()
      if (force) params.set('force', 'true')
      if (channel) params.set('channel', channel)
      const query = params.toString() ? `?${params.toString()}` : ''
      const res = await fetch(appUrl(`/api/auto-update/check${query}`))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as { isUpdateAvailable: boolean; current: string; latest: string }
      set({
        status: data.isUpdateAvailable ? 'available' : 'upToDate',
        current: data.current,
        latest: data.latest,
      })
    } catch {
      set({ status: 'error' })
    }
  },
}))
