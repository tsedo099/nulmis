function stripTrailingSlash(value) {
  return value.replace(/\/$/, '')
}

function getBrowserLocation() {
  if (typeof window === 'undefined' || !window.location) return null
  return window.location
}

function getDefaultServiceBaseUrl(port, path = '') {
  const location = getBrowserLocation()
  const protocol = location?.protocol === 'https:' ? 'https:' : 'http:'
  const hostname = location?.hostname || '127.0.0.1'
  return `${protocol}//${hostname}:${port}${path}`
}

function getBrowserOrigin() {
  const location = getBrowserLocation()
  if (location?.origin) return stripTrailingSlash(location.origin)
  return 'http://127.0.0.1:5173'
}

function normalizeRuntimeUrl(value) {
  if (!value) return ''

  const location = getBrowserLocation()
  const browserHost = location?.hostname
  if (!browserHost) {
    return stripTrailingSlash(value)
  }

  try {
    const parsed = new URL(value)
    const isBrowserLoopback = browserHost === 'localhost' || browserHost === '127.0.0.1'
    const isParsedLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'

    if (import.meta.env.PROD && isParsedLoopback && !isBrowserLoopback) {
      return ''
    }

    if (isParsedLoopback && isBrowserLoopback) {
      parsed.hostname = browserHost
      return stripTrailingSlash(parsed.toString())
    }

    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      parsed.hostname = browserHost
      return stripTrailingSlash(parsed.toString())
    }
  } catch {
    return stripTrailingSlash(value)
  }

  return stripTrailingSlash(value)
}

function readEnv(name) {
  const value = import.meta.env[name]
  return typeof value === 'string' && value.trim() ? value.trim() : ''
}

function readUrlEnv(name, devDefault = '') {
  const value = readEnv(name)
  if (value) return normalizeRuntimeUrl(value)
  if (import.meta.env.DEV && devDefault) return normalizeRuntimeUrl(devDefault)
  return ''
}

function inferSocketPath(socketBaseUrl) {
  const raw = String(socketBaseUrl || '').trim()
  if (!raw.startsWith('/')) return '/socket.io'
  const basePath = stripTrailingSlash(raw)
  return `${basePath || ''}/socket.io`
}

function normalizeConfiguredChatSocketBaseUrl(socketBaseUrl) {
  if (!socketBaseUrl) return ''
  if (import.meta.env.PROD && socketBaseUrl.startsWith('/')) return ''
  return socketBaseUrl
}

function normalizeConfiguredChatSocketPath(socketPath, socketBaseUrl) {
  if (!socketPath) return inferSocketPath(socketBaseUrl)
  if (import.meta.env.PROD && !socketBaseUrl.startsWith('/') && socketPath.startsWith('/chat-api/')) {
    return inferSocketPath(socketBaseUrl)
  }
  return socketPath
}

const authApiBaseUrl =
  readUrlEnv('VITE_AUTH_API_BASE_URL', getDefaultServiceBaseUrl(3001)) ||
  normalizeRuntimeUrl('/auth-api')
const chatApiBaseUrl =
  readUrlEnv('VITE_CHAT_API_BASE_URL', getDefaultServiceBaseUrl(3002)) ||
  normalizeRuntimeUrl('/chat-api')
const configuredChatSocketBaseUrl = normalizeConfiguredChatSocketBaseUrl(
  readUrlEnv('VITE_CHAT_SOCKET_URL', getDefaultServiceBaseUrl(3002)),
)
const chatSocketBaseUrl =
  configuredChatSocketBaseUrl ||
  (import.meta.env.PROD ? normalizeRuntimeUrl('https://chat-service-tiy5.onrender.com') : '') ||
  (chatApiBaseUrl.startsWith('/') ? getBrowserOrigin() : chatApiBaseUrl) ||
  getBrowserOrigin()
const aiSearchBaseUrl =
  readUrlEnv('VITE_AI_SEARCH_URL', getDefaultServiceBaseUrl(3002, '/ai')) ||
  normalizeRuntimeUrl('/chat-api/ai')

export const APP_CONFIG = {
  authApiBaseUrl,
  chatApiBaseUrl,
  chatSocketBaseUrl,
  chatSocketPath: normalizeConfiguredChatSocketPath(readEnv('VITE_CHAT_SOCKET_PATH'), chatSocketBaseUrl),
  aiSearchBaseUrl,
  livekitUrl: readEnv('VITE_LIVEKIT_URL'),
  enableAiMockFallback: readEnv('VITE_ENABLE_AI_MOCK_FALLBACK') === 'true',
  /** Хоосон бол feedback илгээхэд зөвхөн «Бүтэн тайлан хуулах» ашиглана. */
  supportFeedbackEmail: readEnv('VITE_SUPPORT_FEEDBACK_EMAIL'),
}

export function getRequiredConfigValue(value, label) {
  if (value) return value
  throw new Error(`${label} is not configured. Set the matching Vite env variable before deploy.`)
}

export function normalizeNetworkError(error, targetLabel) {
  if (error instanceof TypeError) {
    return `Unable to reach ${targetLabel}. Check base URL, CORS, and service availability.`
  }
  return error instanceof Error ? error.message : `${targetLabel} request failed`
}
