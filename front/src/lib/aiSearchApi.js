import { APP_CONFIG } from './appConfig'
import { ensureChatCsrf, fetchCsrfTokenForOrigin, getChatCsrfToken } from './csrfClient'
import { ApiError, normalizeAppError, notifySessionExpired, refreshAuthSession } from './apiClient'

const CHAT_BASE = APP_CONFIG.chatApiBaseUrl
const AI_BASE_OVERRIDE = APP_CONFIG.aiSearchBaseUrl

export function getAiBaseUrl() {
  return AI_BASE_OVERRIDE || `${CHAT_BASE}/ai`
}

export function getAiSearchPostUrl() {
  return `${getAiBaseUrl()}/search`
}

export function getAiChatPostUrl() {
  return `${getAiBaseUrl()}/chat`
}

function isRelativeUrl(url) {
  return typeof url === 'string' && url.startsWith('/')
}

async function getAiCsrfToken(url) {
  if (isRelativeUrl(url)) {
    await ensureChatCsrf().catch(() => {})
    return getChatCsrfToken()
  }

  const origin = new URL(url).origin
  if (origin === window.location.origin) {
    await ensureChatCsrf().catch(() => {})
    return getChatCsrfToken()
  }

  return fetchCsrfTokenForOrigin(origin).catch(() => '')
}

async function postAiJson(url, body, retried = false) {
  const csrf = await getAiCsrfToken(url)
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  if (csrf) headers['X-CSRF-Token'] = csrf

  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(body),
  })

  let data = null
  try {
    data = await res.json()
  } catch {
    data = null
  }

  if (res.ok) return data

  if (res.status === 401 && !retried) {
    try {
      await refreshAuthSession()
    } catch (e) {
      throw notifySessionExpired(normalizeAppError(e, 'Your session expired. Sign in again.').message, e)
    }
    return postAiJson(url, body, true)
  }

  if (res.status === 401 && retried) {
    throw notifySessionExpired(
      data?.message || data?.error || 'Your session expired. Sign in again.',
    )
  }

  throw new ApiError({
    message: data?.message || data?.error || res.statusText || 'Request failed',
    code: data?.code || '',
    requestId: data?.requestId || res.headers.get('x-request-id') || '',
    status: res.status,
    details: data?.details ?? null,
  })
}

export async function postAiSearch({ query, top_k = 8 }) {
  return postAiJson(getAiSearchPostUrl(), { query, top_k })
}

export async function postAiChat({ message, session_id, history_limit, history }) {
  return postAiJson(getAiChatPostUrl(), { message, session_id, history_limit, history })
}
