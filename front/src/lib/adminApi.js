import { ensureAuthCsrf, getAuthCsrfToken } from './csrfClient'
import { AUTH_API_BASE_URL } from './authApi'

async function request(path, options = {}) {
  const { headers: rawHeaders, ...restOptions } = options
  const headers = new Headers(rawHeaders ?? {})
  const method = (restOptions.method || 'GET').toUpperCase()

  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  if (method !== 'GET' && method !== 'HEAD') {
    await ensureAuthCsrf()
    const csrf = getAuthCsrfToken()
    if (csrf) headers.set('X-CSRF-Token', csrf)
  }

  const response = await fetch(`${AUTH_API_BASE_URL}${path}`, {
    credentials: 'include',
    headers,
    ...restOptions,
  })

  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (!response.ok) {
    const message = payload?.message || payload?.error || 'Request failed'
    throw new Error(message)
  }

  return payload
}

export function getAdminAuditLogs({ limit, cursor, action, actorUserId, subject, subjectId } = {}) {
  const url = new URL(`${AUTH_API_BASE_URL}/admin/audit-logs`)
  if (limit != null) url.searchParams.set('limit', String(limit))
  if (cursor) url.searchParams.set('cursor', String(cursor))
  if (action) url.searchParams.set('action', String(action))
  if (actorUserId) url.searchParams.set('actorUserId', String(actorUserId))
  if (subject) url.searchParams.set('subject', String(subject))
  if (subjectId) url.searchParams.set('subjectId', String(subjectId))

  return request(url.pathname + url.search)
}

export function getAdminAuditLogById(id) {
  return request(`/admin/audit-logs/${encodeURIComponent(id)}`)
}

export function getAdminDashboardMetrics({ action, actorUserId, subject, subjectId, q } = {}) {
  const url = new URL(`${AUTH_API_BASE_URL}/admin/dashboard-metrics`)
  if (action) url.searchParams.set('action', String(action))
  if (actorUserId) url.searchParams.set('actorUserId', String(actorUserId))
  if (subject) url.searchParams.set('subject', String(subject))
  if (subjectId) url.searchParams.set('subjectId', String(subjectId))
  if (q) url.searchParams.set('q', String(q))
  return request(url.pathname + url.search)
}

export function cleanupPasswordResetTokens() {
  return request('/admin/password-reset-tokens/cleanup', { method: 'POST', body: JSON.stringify({}) })
}

export function getSubscriptionUsers({ limit, page, q } = {}) {
  const url = new URL(`${AUTH_API_BASE_URL}/admin/subscriptions/users`)
  if (limit != null) url.searchParams.set('limit', String(limit))
  if (page != null) url.searchParams.set('page', String(page))
  if (q) url.searchParams.set('q', String(q))
  return request(url.pathname + url.search)
}

export function setUserSubscription({ userId, status, expiresAt }) {
  return request('/admin/subscriptions/set', {
    method: 'POST',
    body: JSON.stringify({ userId, status, expiresAt: expiresAt ?? null }),
  })
}

