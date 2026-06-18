import { APP_CONFIG, normalizeNetworkError } from './appConfig'
import {
  clearCsrfTokens,
  ensureAuthCsrf,
  getAuthCsrfToken,
  setAuthCsrfToken,
} from './csrfClient'

export class ApiError extends Error {
  constructor({ message, code = '', requestId = '', status = 0, details = null, cause = null }) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.requestId = requestId
    this.status = status
    this.details = details
    this.cause = cause
  }
}

/** Refresh амжилтгүй эсвэл 401 давталтын дараа — UI-д дахин нэвтрэх урсгалд ашиглана. */
export class SessionExpiredError extends Error {
  constructor(message = 'Your session expired. Sign in again.', { cause = null, code = 'UNAUTHORIZED', requestId = '' } = {}) {
    super(message, cause ? { cause } : undefined)
    this.name = 'SessionExpiredError'
    this.code = code
    this.requestId = requestId
    this.status = 401
    this.details = null
  }
}

const friendlyErrorMessages = {
  UNAUTHORIZED: 'Your session expired. Sign in again to continue.',
  FORBIDDEN: 'You do not have permission to perform this action.',
  FRIENDSHIP_REQUIRED: 'Invite the user first and wait until they accept before messaging.',
  CORS_NOT_ALLOWED: 'This app origin is not allowed by the API.',
  VALIDATION_ERROR: 'Some of the submitted values are invalid.',
  DATABASE_UNAVAILABLE: 'The service is temporarily unavailable. Please retry in a moment.',
  NOT_FOUND: 'The requested item was not found.',
}

let refreshPromise = null
let authFailureHandler = null

/**
 * Cookie/CSRF цэвэрлэж, authFailureHandler (ихэвчлэн authStore.endSessionNeedReauth) дуудна.
 * @returns {SessionExpiredError}
 */
export function notifySessionExpired(message, cause = null) {
  clearCsrfTokens()
  const msg =
    typeof message === 'string' && message.trim().length > 0
      ? message.trim()
      : mapFriendlyMessage('UNAUTHORIZED', 'Your session expired. Sign in again.')
  const err = new SessionExpiredError(msg, { cause })
  authFailureHandler?.(normalizeAppError(err, msg))
  return err
}

/** Chat/LiveKit гэх мэт fetch-үүдэд нэг удаагийн refresh (createApiClient-тай ижил түлхүүр). */
export async function refreshAuthSession() {
  return refreshSessionOnce()
}

function mapFriendlyMessage(code, fallback) {
  return friendlyErrorMessages[code] || fallback || 'Request failed'
}

async function parseResponsePayload(response) {
  try {
    return await response.json()
  } catch {
    return null
  }
}

function buildApiError(response, payload, fallbackMessage) {
  const message = mapFriendlyMessage(
    payload?.code,
    payload?.message || payload?.error || fallbackMessage || response.statusText || 'Request failed',
  )

  return new ApiError({
    message,
    code: payload?.code || '',
    requestId: payload?.requestId || response.headers.get('x-request-id') || '',
    status: response.status,
    details: payload?.details ?? null,
  })
}

async function refreshSessionOnce() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      await ensureAuthCsrf().catch(() => {})
      const headers = new Headers({ 'Content-Type': 'application/json' })
      const csrf = getAuthCsrfToken()
      if (csrf) headers.set('X-CSRF-Token', csrf)

      const response = await fetch(`${APP_CONFIG.authApiBaseUrl}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({}),
      })

      const payload = await parseResponsePayload(response)
      if (!response.ok) {
        throw buildApiError(response, payload, 'Session refresh failed')
      }

      if (payload?.csrfToken) setAuthCsrfToken(payload.csrfToken)
      return payload
    })().finally(() => {
      refreshPromise = null
    })
  }

  return refreshPromise
}

export function setAuthFailureHandler(handler) {
  authFailureHandler = typeof handler === 'function' ? handler : null
}

export function normalizeAppError(error, fallbackMessage = 'Request failed') {
  if (error instanceof ApiError) {
    return {
      message: error.message || fallbackMessage,
      code: error.code || '',
      requestId: error.requestId || '',
      status: error.status || 0,
      details: error.details ?? null,
    }
  }

  if (error instanceof SessionExpiredError) {
    return {
      message: error.message || fallbackMessage,
      code: error.code || 'UNAUTHORIZED',
      requestId: error.requestId || '',
      status: error.status || 401,
      details: error.details ?? null,
    }
  }

  return {
    message: error instanceof Error ? error.message : fallbackMessage,
    code: '',
    requestId: '',
    status: 0,
    details: null,
  }
}

export function createApiClient({
  baseUrl,
  targetLabel,
  ensureCsrf,
  getCsrfToken,
  refreshOn401 = false,
  skipRefreshPaths = [],
}) {
  return async function request(path, options = {}, context = {}) {
    const { headers: rawHeaders, ...restOptions } = options
    const headers = new Headers(rawHeaders ?? {})
    const method = (restOptions.method || 'GET').toUpperCase()
    const isFormData = typeof FormData !== 'undefined' && restOptions.body instanceof FormData
    const shouldRetry =
      refreshOn401 &&
      !context._retriedAfterRefresh &&
      !skipRefreshPaths.includes(path)
    const shouldRetryAfterCsrf =
      method !== 'GET' &&
      method !== 'HEAD' &&
      !context._retriedAfterCsrf

    if (
      !isFormData &&
      restOptions.body !== undefined &&
      !headers.has('Content-Type') &&
      method !== 'GET' &&
      method !== 'HEAD'
    ) {
      headers.set('Content-Type', 'application/json')
    }

    if (method !== 'GET' && method !== 'HEAD') {
      await ensureCsrf().catch(() => {})
      const csrf = getCsrfToken()
      if (csrf) headers.set('X-CSRF-Token', csrf)
    }

    let response
    try {
      response = await fetch(`${baseUrl}${path}`, {
        credentials: 'include',
        headers,
        ...restOptions,
      })
    } catch (error) {
      throw new ApiError({
        message: normalizeNetworkError(error, targetLabel),
        cause: error,
      })
    }

    const payload = await parseResponsePayload(response)
    if (response.ok) return payload

    if (response.status === 403 && payload?.code === 'CSRF_TOKEN_INVALID' && shouldRetryAfterCsrf) {
      try {
        clearCsrfTokens()
        await ensureCsrf()
        return await request(path, options, { ...context, _retriedAfterCsrf: true })
      } catch {
        // If CSRF refresh also fails, fall through to the original API error below.
      }
    }

    if (response.status === 401 && refreshOn401 && context._retriedAfterRefresh) {
      throw notifySessionExpired(
        mapFriendlyMessage(
          payload?.code,
          payload?.message || payload?.error || 'Your session expired. Sign in again.',
        ),
      )
    }

    if (response.status === 401 && shouldRetry) {
      try {
        await refreshSessionOnce()
        return await request(path, options, { ...context, _retriedAfterRefresh: true })
      } catch (refreshError) {
        throw notifySessionExpired(
          normalizeAppError(refreshError, 'Your session expired. Sign in again.').message,
          refreshError,
        )
      }
    }

    throw buildApiError(response, payload, `${targetLabel} request failed`)
  }
}
