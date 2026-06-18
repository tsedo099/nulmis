import { APP_CONFIG, getRequiredConfigValue } from './appConfig'
import { ensureChatCsrf, getChatCsrfToken } from './csrfClient'
import { createApiClient } from './apiClient'

const CHAT_API_BASE_URL = getRequiredConfigValue(APP_CONFIG.chatApiBaseUrl, 'Chat API base URL')
const CHAT_SOCKET_BASE_URL = getRequiredConfigValue(
  APP_CONFIG.chatSocketBaseUrl || APP_CONFIG.chatApiBaseUrl,
  'Chat Socket base URL',
)
const CHAT_SOCKET_PATH = APP_CONFIG.chatSocketPath || '/socket.io'
const request = createApiClient({
  baseUrl: CHAT_API_BASE_URL,
  targetLabel: 'Chat API',
  ensureCsrf: ensureChatCsrf,
  getCsrfToken: getChatCsrfToken,
  refreshOn401: true,
})

/** Load every page; default /channels limit would hide older DMs from the sidebar. */
export async function listChannels() {
  const all = []
  let cursor = null
  const maxPages = 100
  for (let page = 0; page < maxPages; page += 1) {
    const qs = new URLSearchParams({ limit: '50' })
    if (cursor) qs.set('cursor', cursor)
    const payload = await request(`/channels?${qs}`)
    const batch = payload.channels || []
    all.push(...batch)
    const next = payload.nextCursor
    if (!next || batch.length === 0) break
    cursor = next
  }
  return { channels: all }
}

export function getChannelMessages(channelId) {
  return request(`/channels/${channelId}/messages`)
}

export function getOlderChannelMessages(channelId, cursor) {
  return request(`/channels/${channelId}/messages?cursor=${encodeURIComponent(cursor)}`)
}

export function createDmChannel(withUsername) {
  return request('/channels/dm', {
    method: 'POST',
    body: JSON.stringify({ withUsername }),
  })
}

export function createGroupChannel({ name, memberUsernames = [] }) {
  return request('/channels/group', {
    method: 'POST',
    body: JSON.stringify({ name, memberUsernames }),
  })
}

export function getChannelDetails(channelId) {
  return request(`/channels/${channelId}`)
}

export function renameChannel(channelId, name) {
  return request(`/channels/${channelId}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  })
}

export function addChannelMembers(channelId, userIds) {
  return request(`/channels/${channelId}/members`, {
    method: 'POST',
    body: JSON.stringify({ userIds }),
  })
}

export function listGroupInvites() {
  return request('/group-invites')
}

export function acceptGroupInvite(inviteId) {
  return request(`/group-invites/${inviteId}/accept`, {
    method: 'POST',
  })
}

export function rejectGroupInvite(inviteId) {
  return request(`/group-invites/${inviteId}/reject`, {
    method: 'POST',
  })
}

export function cancelGroupInvite(inviteId) {
  return request(`/group-invites/${inviteId}/cancel`, {
    method: 'POST',
  })
}

export function leaveChannel(channelId) {
  return request(`/channels/${channelId}/members/me`, {
    method: 'DELETE',
  })
}

export function removeChannelMember(channelId, targetUserId) {
  return request(`/channels/${channelId}/members/${targetUserId}`, {
    method: 'DELETE',
  })
}

export function updateChannelMemberSendPermission(channelId, targetUserId, canSendMessages) {
  return request(`/channels/${channelId}/members/${targetUserId}`, {
    method: 'PATCH',
    body: JSON.stringify({ canSendMessages }),
  })
}

export function searchUsers(query) {
  return request(`/users/search?q=${encodeURIComponent(query)}&limit=10`)
}

export function getUserProfile(userId) {
  return request(`/users/${encodeURIComponent(userId)}/profile`)
}

export function sendChannelMessage(channelId, content, replyToMessageId = null) {
  return request(`/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      content,
      ...(replyToMessageId ? { replyToMessageId } : {}),
    }),
  })
}

export function sendChannelFileMessage(channelId, { file, content = '', replyToMessageId = null }) {
  const formData = new FormData()
  formData.set('file', file)
  formData.set('content', content)
  if (replyToMessageId) {
    formData.set('replyToMessageId', replyToMessageId)
  }

  return request(`/channels/${channelId}/messages/file`, {
    method: 'POST',
    body: formData,
  })
}

export function deleteChannelMessage(channelId, messageId) {
  return request(`/channels/${channelId}/messages/${messageId}`, {
    method: 'DELETE',
  })
}

export function reactToChannelMessage(channelId, messageId, emoji) {
  return request(`/channels/${channelId}/reactions`, {
    method: 'POST',
    body: JSON.stringify({ messageId, emoji }),
  })
}

export function deleteChannelPermanently(channelId) {
  return request(`/channels/${channelId}`, {
    method: 'DELETE',
  })
}

export function requestFriendInvite(targetUserId) {
  return request('/friends/request', {
    method: 'POST',
    body: JSON.stringify({ targetUserId }),
  })
}

export function listFriends() {
  return request('/friends')
}

export function acceptFriendInvite(friendshipId) {
  return request(`/friends/${friendshipId}/accept`, {
    method: 'POST',
  })
}

export function removeFriendship(friendshipId) {
  return request(`/friends/${friendshipId}`, {
    method: 'DELETE',
  })
}

export function blockFriendship(friendshipId) {
  return request(`/friends/${friendshipId}/block`, {
    method: 'POST',
  })
}

export function blockUser(targetUserId) {
  return request('/friends/block-user', {
    method: 'POST',
    body: JSON.stringify({ targetUserId }),
  })
}

export function getUserPresence(userId) {
  return request(`/presence/${userId}`)
}

export function getMyPresenceSettings() {
  return request('/presence/me')
}

export function setMyPresenceAppearOffline(appearOffline) {
  return request('/presence/me/visibility', {
    method: 'POST',
    body: JSON.stringify({ appearOffline }),
  })
}

export function sendVoicemail({ toUserId, file, durationSeconds }) {
  const formData = new FormData()
  formData.set('toUserId', toUserId)
  if (typeof durationSeconds === 'number' && Number.isFinite(durationSeconds)) {
    formData.set('durationSeconds', String(Math.max(0, Math.trunc(durationSeconds))))
  }
  formData.set('file', file)

  return request('/voicemail', {
    method: 'POST',
    body: formData,
  })
}

export function getNotificationsPushConfig() {
  return request('/notifications/push/config')
}

export function subscribePushNotification(body) {
  return request('/notifications/push/subscribe', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function unsubscribePushNotification(body) {
  return request('/notifications/push/unsubscribe', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function listNotifications(limit = 40) {
  return request(`/notifications?limit=${encodeURIComponent(limit)}`)
}

export function markNotificationsRead({ ids = [], all = false } = {}) {
  return request('/notifications/mark-read', {
    method: 'POST',
    body: JSON.stringify(
      all
        ? { all: true }
        : {
            ids,
          },
    ),
  })
}

export { CHAT_API_BASE_URL, CHAT_SOCKET_BASE_URL, CHAT_SOCKET_PATH }
