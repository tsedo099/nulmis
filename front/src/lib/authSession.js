const AUTH_STORAGE_KEY = 'connect-auth'
const AUTH_SYNC_EVENT = 'connect-auth-sync'

function parseStoredValue(raw) {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function readStoredAuthEnvelope() {
  if (typeof window === 'undefined') return null
  return parseStoredValue(window.localStorage.getItem(AUTH_STORAGE_KEY))
}

export function readStoredAuthState() {
  return readStoredAuthEnvelope()?.state ?? null
}

export function writeStoredAuthState(partialState) {
  if (typeof window === 'undefined') return null

  const current = readStoredAuthEnvelope() ?? { state: {}, version: 0 }
  const next = {
    ...current,
    state: {
      ...current.state,
      ...partialState,
    },
  }

  window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(next))
  window.dispatchEvent(new CustomEvent(AUTH_SYNC_EVENT, { detail: next.state }))
  return next.state
}

export function clearStoredAuthState() {
  return writeStoredAuthState({
    accessToken: null,
    refreshToken: null,
    user: null,
  })
}

export function subscribeToStoredAuthState(listener) {
  if (typeof window === 'undefined') return () => {}

  function handleEvent(event) {
    listener(event.detail ?? readStoredAuthState())
  }

  function handleStorage(event) {
    if (event.key !== AUTH_STORAGE_KEY) return
    listener(readStoredAuthState())
  }

  window.addEventListener(AUTH_SYNC_EVENT, handleEvent)
  window.addEventListener('storage', handleStorage)

  return () => {
    window.removeEventListener(AUTH_SYNC_EVENT, handleEvent)
    window.removeEventListener('storage', handleStorage)
  }
}
