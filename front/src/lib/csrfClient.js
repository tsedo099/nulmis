import { APP_CONFIG } from './appConfig'

const AUTH_BASE = APP_CONFIG.authApiBaseUrl
const CHAT_BASE = APP_CONFIG.chatApiBaseUrl

/** Нийт 12 удаа (эхний оролдлого + 11 давтан). */
const CSRF_FETCH_MAX_ATTEMPTS = 12
const CSRF_BACKOFF_BASE_MS = 200
const CSRF_BACKOFF_CAP_MS = 10_000

const RETRY_HTTP_STATUSES = new Set([502, 503, 504])

let authTokenMem = null
let chatTokenMem = null
let authTokenPromise = null
let chatTokenPromise = null

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function backoffDelayMs(attemptIndex) {
  return Math.min(CSRF_BACKOFF_CAP_MS, CSRF_BACKOFF_BASE_MS * 2 ** attemptIndex)
}

/**
 * CSRF эсвэл түр зогссон прокси (502/503/504) үед давтан оролдоно.
 * - Сүлжээний алдаа (ECONNREFUSED, ETIMEDOUT, "Failed to fetch" гэх мэт): exponential backoff.
 * - 502, 503, 504: мөн ижил backoff.
 * - 404: сервер CSRF унтраасан гэж үзэж шууд буцаана (давтахгүй).
 */
export async function fetchCsrfResponse(url, init = {}) {
  const mergedInit = {
    ...init,
    credentials: init.credentials ?? 'include',
    headers: { Accept: 'application/json', ...(init.headers || {}) },
  }

  let lastError = null

  for (let attempt = 0; attempt < CSRF_FETCH_MAX_ATTEMPTS; attempt += 1) {
    try {
      const res = await fetch(url, mergedInit)

      if (res.status === 404) {
        return res
      }

      if (RETRY_HTTP_STATUSES.has(res.status) && attempt < CSRF_FETCH_MAX_ATTEMPTS - 1) {
        await sleep(backoffDelayMs(attempt))
        continue
      }

      return res
    } catch (err) {
      lastError = err
      if (attempt >= CSRF_FETCH_MAX_ATTEMPTS - 1) {
        break
      }
      await sleep(backoffDelayMs(attempt))
    }
  }

  if (lastError != null) {
    throw lastError
  }
  throw new Error('CSRF fetch failed')
}

export function setAuthCsrfToken(token) {
  authTokenMem = typeof token === 'string' && token.length >= 16 ? token : null
}

export function setChatCsrfToken(token) {
  chatTokenMem = typeof token === 'string' && token.length >= 16 ? token : null
}

export function clearCsrfTokens() {
  authTokenMem = null
  chatTokenMem = null
  authTokenPromise = null
  chatTokenPromise = null
}

export function getAuthCsrfToken() {
  return authTokenMem || ''
}

export function getChatCsrfToken() {
  return chatTokenMem || ''
}

/** 404 = серверт CSRF унтраалттай; token хоосон бол header битгий илгээнэ. */
export async function ensureAuthCsrf() {
  if (authTokenMem && authTokenMem.length >= 16) return authTokenMem
  if (!authTokenPromise) {
    authTokenPromise = (async () => {
      const res = await fetchCsrfResponse(`${AUTH_BASE}/auth/csrf`)
      if (res.status === 404) {
        authTokenMem = null
        return ''
      }
      if (!res.ok) {
        throw new Error('CSRF init failed')
      }
      const data = await res.json()
      authTokenMem = data.csrfToken || null
      return authTokenMem || ''
    })().finally(() => {
      authTokenPromise = null
    })
  }
  return authTokenPromise
}

export async function ensureChatCsrf() {
  if (chatTokenMem && chatTokenMem.length >= 16) return chatTokenMem
  if (!chatTokenPromise) {
    chatTokenPromise = (async () => {
      const res = await fetchCsrfResponse(`${CHAT_BASE}/csrf`)
      if (res.status === 404) {
        chatTokenMem = null
        return ''
      }
      if (!res.ok) {
        throw new Error('Chat CSRF init failed')
      }
      const data = await res.json()
      chatTokenMem = data.csrfToken || null
      return chatTokenMem || ''
    })().finally(() => {
      chatTokenPromise = null
    })
  }
  return chatTokenPromise
}

/** POST хийх `origin` (жишээ нь VITE_AI_SEARCH_URL-ийн host) нь CHAT_BASE-аас ялгаатай үед cookie тааруулахын тулд. */
export async function fetchCsrfTokenForOrigin(origin) {
  const o = String(origin || '').replace(/\/$/, '')
  if (!o) return ''
  const res = await fetchCsrfResponse(`${o}/csrf`)
  if (res.status === 404) return ''
  if (!res.ok) throw new Error('CSRF init failed')
  const data = await res.json()
  return data.csrfToken || ''
}
