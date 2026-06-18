import { APP_CONFIG, getRequiredConfigValue } from './appConfig'
import { createApiClient } from './apiClient'
import { ensureChatCsrf, getChatCsrfToken } from './csrfClient'

const CHAT_API_BASE_URL = getRequiredConfigValue(APP_CONFIG.chatApiBaseUrl, 'Chat API base URL')

const request = createApiClient({
  baseUrl: CHAT_API_BASE_URL,
  targetLabel: 'Location API',
  ensureCsrf: ensureChatCsrf,
  getCsrfToken: getChatCsrfToken,
  refreshOn401: true,
})

export function saveLocation(lat, lng) {
  return request('/locations', {
    method: 'POST',
    body: JSON.stringify({ lat, lng }),
  })
}

export function listMyLocations(limit = 20) {
  return request(`/locations/me?limit=${encodeURIComponent(limit)}`)
}

export function updateLiveLocation(lat, lng, inviteId = '') {
  return request('/locations/live', {
    method: 'POST',
    body: JSON.stringify({
      lat,
      lng,
      ...(inviteId ? { inviteId } : {}),
    }),
  })
}

export function getLiveLocationState() {
  return request('/locations/live/state')
}

export function inviteLiveLocationShare(targetUserId) {
  return request('/locations/share-invites', {
    method: 'POST',
    body: JSON.stringify({ targetUserId }),
  })
}
