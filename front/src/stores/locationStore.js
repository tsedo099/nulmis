import { create } from 'zustand'
import { getLiveLocationState, inviteLiveLocationShare, updateLiveLocation } from '../lib/locationApi'
import { normalizeAppError } from '../lib/apiClient'

const defaultCenter = [47.918, 106.917]
const shareIntentStorageKey = 'nulmis:live-location-share-intent'
const syncIntervalMs = 10_000

let geolocationWatchId = null
let syncIntervalId = null
let latestCoords = null
let pendingInviteId = ''
let syncInFlight = null

function readShareIntent() {
  if (typeof window === 'undefined') return false
  return window.localStorage.getItem(shareIntentStorageKey) === '1'
}

function writeShareIntent(enabled) {
  if (typeof window === 'undefined') return
  if (enabled) window.localStorage.setItem(shareIntentStorageKey, '1')
  else window.localStorage.removeItem(shareIntentStorageKey)
}

function clearSharingRuntime() {
  if (typeof navigator !== 'undefined' && geolocationWatchId != null && navigator.geolocation) {
    navigator.geolocation.clearWatch(geolocationWatchId)
  }
  if (typeof window !== 'undefined' && syncIntervalId != null) {
    window.clearInterval(syncIntervalId)
  }
  geolocationWatchId = null
  syncIntervalId = null
  latestCoords = null
  pendingInviteId = ''
  syncInFlight = null
}

function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported in this browser.'))
      return
    }

    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      maximumAge: 5_000,
      timeout: 15_000,
    })
  })
}

function mapPositionToSelf(position) {
  return {
    id: 'me',
    label: 'You',
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    updatedAt: new Date().toISOString(),
  }
}

function applyLiveState(set, get, payload) {
  const me = payload?.me || {}
  const peers = payload?.peers || []
  const incomingInvites = payload?.incomingInvites || []
  const outgoingInvites = payload?.outgoingInvites || []
  const currentSelf = get().self

  const nextSelf = me.liveLocation
    ? {
        id: 'me',
        label: 'You',
        lat: me.liveLocation.lat,
        lng: me.liveLocation.lng,
        updatedAt: me.liveLocation.updatedAt,
      }
    : currentSelf

  const nextCenter = nextSelf
    ? [nextSelf.lat, nextSelf.lng]
    : peers.find((item) => item.liveLocation)?.liveLocation
      ? [peers.find((item) => item.liveLocation).liveLocation.lat, peers.find((item) => item.liveLocation).liveLocation.lng]
      : defaultCenter

  set({
    self: nextSelf || null,
    center: nextCenter,
    peers,
    incomingInvites,
    outgoingInvites,
    isSharing: Boolean(me.sharingActive) || Boolean(syncIntervalId != null),
    sharingEnabled: get().sharingEnabled || Boolean(me.sharingActive),
    lastSelfSeenAt: me.lastSeenAt || currentSelf?.updatedAt || '',
  })
}

async function syncLivePosition(set, get, coords) {
  latestCoords = coords
  if (syncInFlight) return syncInFlight

  syncInFlight = (async () => {
    const payload = await updateLiveLocation(coords.lat, coords.lng, pendingInviteId)
    if (payload?.acceptedShareId && payload.acceptedShareId === pendingInviteId) {
      pendingInviteId = ''
    }

    const liveLocation = payload?.liveLocation
    if (liveLocation) {
      set({
        self: {
          id: 'me',
          label: 'You',
          lat: liveLocation.lat,
          lng: liveLocation.lng,
          updatedAt: liveLocation.updatedAt,
        },
        center: [liveLocation.lat, liveLocation.lng],
        isSharing: true,
        sharingEnabled: true,
        lastSelfSeenAt: liveLocation.updatedAt,
      })
    }

    const statePayload = await getLiveLocationState()
    applyLiveState(set, get, statePayload)
    return payload
  })()
    .catch((err) => {
      const normalized = normalizeAppError(err, 'Could not update your live location.')
      set({ error: normalized.message })
      throw err
    })
    .finally(() => {
      syncInFlight = null
    })

  return syncInFlight
}

function ensureBackgroundLoop(set, get) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return

  if (geolocationWatchId == null) {
    geolocationWatchId = navigator.geolocation.watchPosition(
      (position) => {
        latestCoords = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        }
        set({
          self: {
            id: 'me',
            label: 'You',
            lat: latestCoords.lat,
            lng: latestCoords.lng,
            updatedAt: new Date().toISOString(),
          },
          center: [latestCoords.lat, latestCoords.lng],
        })
      },
      () => {},
      {
        enableHighAccuracy: true,
        maximumAge: 5_000,
        timeout: 20_000,
      },
    )
  }

  if (syncIntervalId == null && typeof window !== 'undefined') {
    syncIntervalId = window.setInterval(() => {
      const coords = latestCoords
      if (coords) {
        void syncLivePosition(set, get, coords).catch(() => {})
        return
      }

      void getCurrentPosition()
        .then((position) => {
          const nextCoords = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          }
          latestCoords = nextCoords
          return syncLivePosition(set, get, nextCoords)
        })
        .catch(() => {})
    }, syncIntervalMs)
  }
}

export const useLocationStore = create((set, get) => ({
  center: defaultCenter,
  self: null,
  peers: [],
  incomingInvites: [],
  outgoingInvites: [],
  sharingEnabled: readShareIntent(),
  isSharing: false,
  isHydrating: false,
  isStarting: false,
  inviteBusyId: '',
  error: '',
  lastSelfSeenAt: '',

  hydrateLiveState: async () => {
    set({ isHydrating: true, error: '' })
    try {
      const payload = await getLiveLocationState()
      applyLiveState(set, get, payload)
      return { ok: true, payload }
    } catch (err) {
      const normalized = normalizeAppError(err, 'Could not load live location state.')
      set({ error: normalized.message })
      return { ok: false, error: normalized }
    } finally {
      set({ isHydrating: false })
    }
  },

  startLiveSharing: async ({ inviteId = '' } = {}) => {
    if (inviteId) pendingInviteId = inviteId

    set({
      isStarting: true,
      sharingEnabled: true,
      error: '',
    })
    writeShareIntent(true)

    try {
      const position = await getCurrentPosition()
      const self = mapPositionToSelf(position)
      latestCoords = { lat: self.lat, lng: self.lng }

      set({
        self,
        center: [self.lat, self.lng],
      })

      await syncLivePosition(set, get, latestCoords)
      ensureBackgroundLoop(set, get)

      set({
        isSharing: true,
        sharingEnabled: true,
      })

      return { ok: true }
    } catch (err) {
      clearSharingRuntime()
      writeShareIntent(false)
      const normalized = normalizeAppError(err, 'Could not start live sharing.')
      set({
        sharingEnabled: false,
        isSharing: false,
        error: normalized.message,
      })
      return { ok: false, error: normalized }
    } finally {
      set({ isStarting: false })
    }
  },

  stopLiveSharing: () => {
    clearSharingRuntime()
    writeShareIntent(false)
    set({
      sharingEnabled: false,
      isSharing: false,
      error: '',
    })
  },

  resumeLiveSharing: async () => {
    if (!readShareIntent()) return
    if (syncIntervalId != null || geolocationWatchId != null) return
    await get().startLiveSharing()
  },

  inviteFriendToLiveShare: async (targetUserId) => {
    set({ inviteBusyId: targetUserId, error: '' })
    try {
      const payload = await inviteLiveLocationShare(targetUserId)
      await get().hydrateLiveState()
      return { ok: true, share: payload?.share || null }
    } catch (err) {
      const normalized = normalizeAppError(err, 'Could not send the live location invite.')
      set({ error: normalized.message })
      return { ok: false, error: normalized }
    } finally {
      set({ inviteBusyId: '' })
    }
  },
}))
