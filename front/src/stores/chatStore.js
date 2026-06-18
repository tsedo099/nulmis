import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { io } from 'socket.io-client'
import {
  acceptGroupInvite,
  addChannelMembers,
  cancelGroupInvite,
  CHAT_API_BASE_URL,
  CHAT_SOCKET_BASE_URL,
  CHAT_SOCKET_PATH,
  createGroupChannel,
  createDmChannel,
  deleteChannelPermanently,
  deleteChannelMessage,
  getChannelDetails,
  getChannelMessages,
  getOlderChannelMessages,
  listGroupInvites,
  leaveChannel,
  listChannels,
  removeChannelMember,
  rejectGroupInvite,
  renameChannel,
  reactToChannelMessage,
  searchUsers,
  sendChannelMessage,
  sendChannelFileMessage,
  sendVoicemail,
  updateChannelMemberSendPermission,
} from '../lib/chatApi'
import { normalizeAppError, refreshAuthSession } from '../lib/apiClient'
import { getSocketToken } from '../lib/authApi'
import { playIncomingMessagePing } from '../lib/incomingCallRing'
import { parseSocketAck } from '../lib/socketAck'
import { buildCallChatPresentation, resolvePostCallNavTarget } from '../lib/callSessionUtils'
import { useAuthStore } from './authStore'
import { useLanguageStore } from './languageStore'

export const CHAT_REFRESH_FRIENDSHIPS_EVENT = 'chat:refresh-friendships'
export const CHAT_REFRESH_GROUP_INVITES_EVENT = 'chat:refresh-group-invites'
export const CHAT_NOTIFICATION_CREATED_EVENT = 'chat:notification-created'

function emitChatWindowEvent(name, detail = {}) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(name, { detail }))
}

function normalizeChannel(channel) {
  const currentUserId = useAuthStore.getState().user?.id
  const otherMember = Array.isArray(channel.members)
    ? channel.members.find((member) => member?.id && member.id !== currentUserId)
    : null
  const fallbackName =
    channel.type === 'group'
      ? 'Group chat'
      : channel.peer?.username ||
        otherMember?.username ||
        channel.peer?.email ||
        otherMember?.email ||
        'Direct message'

  return {
    id: channel.id,
    name: channel.name || fallbackName,
    type: channel.type,
    peer: channel.peer ?? null,
    members: (channel.members ?? []).map((member) => ({
      ...member,
      canSendMessages: member?.canSendMessages !== false,
    })),
    membersCount: channel.membersCount ?? channel.members?.length ?? 0,
    pendingInvites: channel.pendingInvites ?? [],
  }
}

export function getConversationId(a, b) {
  const [x, y] = [a, b].sort()
  return `dm:${x}:${y}`
}

function findDmChannelIdByPeer(channels, peerId) {
  const c = channels.find(
    (ch) =>
      ch.type === 'dm' &&
      (ch.peer?.id === peerId || (Array.isArray(ch.members) && ch.members.some((m) => m?.id === peerId))),
  )
  return c?.id ?? null
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const r = reader.result
      if (typeof r !== 'string') {
        reject(new Error('READ_FAILED'))
        return
      }
      const i = r.indexOf(',')
      resolve(i >= 0 ? r.slice(i + 1) : r)
    }
    reader.onerror = () => reject(new Error('READ_FAILED'))
    reader.readAsDataURL(blob)
  })
}

function buildLocalVoicemailMessage({ channelId, row, fromUser }) {
  return {
    id: `vm-${row.id}`,
    channelId,
    userId: fromUser.id,
    userName: fromUser.username || fromUser.email || 'User',
    content: '',
    createdAt: row.createdAt,
    updatedAt: row.createdAt,
    user: {
      id: fromUser.id,
      username: fromUser.username,
      email: fromUser.email,
      profileImageUrl: fromUser.profileImageUrl ?? null,
    },
    reactions: {},
    voicemail: {
      id: row.id,
      audioUrl: row.audioUrl,
      durationSeconds: row.durationSeconds ?? null,
    },
  }
}

function buildLocalCallLogMessage({ channelId, user, callSession }) {
  const lang = useLanguageStore.getState().language === 'en' ? 'en' : 'mn'
  const pres = buildCallChatPresentation({ ...callSession, lang })
  const id = `local-call-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  return {
    id,
    channelId,
    userId: user.id,
    userName: user.username || user.email || 'User',
    content: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      profileImageUrl: user.profileImageUrl ?? null,
    },
    reactions: {},
    localEphemeral: true,
    callLog: {
      mode: pres.mode,
      typeLabel: pres.typeLabel,
      statusLine: pres.statusLine,
      durationMs: callSession?.durationMs ?? 0,
      outcome: callSession?.outcome ?? null,
    },
  }
}

function normalizeMessage(message) {
  const reactions = Array.isArray(message.reactions) ? message.reactions : []
  const reactionMap = reactions.reduce((acc, reaction) => {
    const bucket = acc[reaction.emoji] ?? { count: 0, userIds: [] }
    if (!bucket.userIds.includes(reaction.userId)) {
      bucket.count += 1
      bucket.userIds.push(reaction.userId)
    }
    acc[reaction.emoji] = bucket
    return acc
  }, {})

  return {
    id: message.id,
    channelId: message.channelId,
    userId: message.userId,
    userName: message.user?.username || message.user?.email || 'Unknown',
    content: message.content,
    attachment: message.attachment || null,
    voicemail: message.voicemail || null,
    callLog: message.callLog || null,
    replyTo: message.replyTo || null,
    createdAt: message.createdAt,
    updatedAt: message.updatedAt,
    user: message.user ?? null,
    reactions: reactionMap,
  }
}

function syncUserSnapshot(snapshot, currentUser) {
  if (!snapshot?.id || !currentUser?.id || snapshot.id !== currentUser.id) return snapshot

  const nextUsername = currentUser.username ?? snapshot.username ?? ''
  const nextEmail = currentUser.email ?? snapshot.email ?? ''
  const nextProfileImageUrl = currentUser.profileImageUrl ?? null

  if (
    snapshot.username === nextUsername &&
    snapshot.email === nextEmail &&
    snapshot.profileImageUrl === nextProfileImageUrl
  ) {
    return snapshot
  }

  return {
    ...snapshot,
    username: nextUsername,
    email: nextEmail,
    profileImageUrl: nextProfileImageUrl,
  }
}

function syncMemberSnapshots(members, currentUser) {
  if (!Array.isArray(members) || members.length === 0 || !currentUser?.id) return members

  let changed = false
  const nextMembers = members.map((member) => {
    const nextMember = syncUserSnapshot(member, currentUser)
    if (nextMember !== member) changed = true
    return nextMember
  })

  return changed ? nextMembers : members
}

function syncChannelSnapshot(channel, currentUser) {
  if (!channel || !currentUser?.id) return channel

  const nextPeer = syncUserSnapshot(channel.peer, currentUser)
  const nextMembers = syncMemberSnapshots(channel.members, currentUser)

  if (nextPeer === channel.peer && nextMembers === channel.members) {
    return channel
  }

  return {
    ...channel,
    peer: nextPeer,
    members: nextMembers,
  }
}

function syncMessageSnapshot(message, currentUser) {
  if (!message || !currentUser?.id) return message

  const nextUser = syncUserSnapshot(message.user, currentUser)
  const nextUserName =
    message.userId === currentUser.id
      ? currentUser.username || currentUser.email || message.userName
      : message.userName

  if (nextUser === message.user && nextUserName === message.userName) {
    return message
  }

  return {
    ...message,
    user: nextUser,
    userName: nextUserName,
  }
}

function isActiveChatVisible(channelId, activeChannelId) {
  if (!channelId || activeChannelId !== channelId) return false
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/chat')) {
    return false
  }
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
    return false
  }
  return true
}

function shouldIncrementUnread(channelId, activeChannelId, messageUserId) {
  const currentUserId = useAuthStore.getState().user?.id
  if (!channelId) return false
  if (currentUserId && messageUserId === currentUserId) return false
  return !isActiveChatVisible(channelId, activeChannelId)
}

function clearUnreadCount(unreadCounts, channelId) {
  if (!channelId || !unreadCounts[channelId]) return unreadCounts
  const next = { ...unreadCounts }
  delete next[channelId]
  return next
}

function incrementUnreadCount(unreadCounts, channelId) {
  return {
    ...unreadCounts,
    [channelId]: (unreadCounts[channelId] || 0) + 1,
  }
}

function filterUnreadCounts(unreadCounts, channelIds) {
  const allowed = new Set(channelIds)
  return Object.fromEntries(
    Object.entries(unreadCounts).filter(([channelId, count]) => allowed.has(channelId) && Number(count) > 0),
  )
}

function maybeShowIncomingMessageNotification(message, activeChannelId) {
  if (!shouldIncrementUnread(message?.channelId, activeChannelId, message?.userId)) return

  playIncomingMessagePing()

  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return

  const title = message?.userName || message?.user?.username || 'New message'
  const body = typeof message?.content === 'string' && message.content.trim()
    ? message.content.trim().slice(0, 140)
    : 'Sent you a new message'
  const icon = message?.avatarUrl || message?.user?.profileImageUrl || '/favicon.svg'

  try {
    const notification = new Notification(title, {
      body,
      tag: `chat-message-${message.channelId}`,
      icon,
      badge: '/favicon.svg',
    })
    notification.onclick = () => {
      try {
        if (typeof window !== 'undefined') {
          window.focus()
          window.location.assign('/chat')
        }
      } catch {
        // ignore
      } finally {
        notification.close()
      }
    }
    window.setTimeout(() => notification.close(), 6000)
  } catch {
    // ignore notification failures
  }
}

let socket = null
let activeSocketUserId = null
let socketRecoveryPromise = null
let lastSocketRecoveryAt = 0
const SOCKET_RECOVERY_COOLDOWN_MS = 2000
const VOICEMAIL_SOCKET_ACK_TIMEOUT_MS = 8000
const CALL_INVITE_SOCKET_ACK_TIMEOUT_MS = 5000
const processedIncomingMessageIds = new Map()

function shouldAttemptSocketRecovery() {
  const now = Date.now()
  if (now - lastSocketRecoveryAt < SOCKET_RECOVERY_COOLDOWN_MS) return false
  lastSocketRecoveryAt = now
  return true
}

function markIncomingMessageProcessed(messageId) {
  if (!messageId) return
  processedIncomingMessageIds.set(messageId, Date.now())
  if (processedIncomingMessageIds.size <= 500) return
  const entries = [...processedIncomingMessageIds.entries()].sort((a, b) => b[1] - a[1])
  processedIncomingMessageIds.clear()
  for (const [id, ts] of entries.slice(0, 300)) {
    processedIncomingMessageIds.set(id, ts)
  }
}

function hasProcessedIncomingMessage(messageId) {
  return Boolean(messageId) && processedIncomingMessageIds.has(messageId)
}

async function ensureSocketConnected(get) {
  if (socket?.connected) return true

  await get().connectSocket()
  if (socket?.connected) return true

  return await new Promise((resolve) => {
    let attempts = 0
    const intervalId = window.setInterval(() => {
      attempts += 1
      if (socket?.connected) {
        window.clearInterval(intervalId)
        resolve(true)
        return
      }
      if (attempts >= 25) {
        window.clearInterval(intervalId)
        resolve(false)
      }
    }, 100)
  })
}

export const useChatStore = create(
  persist(
    (set, get) => ({
      channels: [],
      deletedChannels: [],
      messages: {},
      hiddenMessages: {},
      unreadCounts: {},
      activeChannelId: null,
      deletedPanelOpen: false,
      searchResults: [],
      messageCursors: {},
      channelDetails: {},
      groupInvites: [],
      isBootstrapping: false,
      isSearching: false,
      isSending: false,
      isVoicemailSending: false,
      isLoadingOlderMessages: false,
      isLoadingGroupInvites: false,
      socketConnected: false,
      error: '',
      errorMeta: null,
      incomingCall: null,
      activityNotice: null,
      pendingCallEndNavigation: null,
      callEndedBanner: null,
      liveKitPostCallSuppressedForRoom: null,

      clearError: () => set({ error: '', errorMeta: null }),
      clearActivityNotice: () => set({ activityNotice: null }),
      syncCurrentUserProfile: (user) =>
        set((state) => {
          if (!user?.id) return state

          let changed = false

          const nextChannels = state.channels.map((channel) => {
            const nextChannel = syncChannelSnapshot(channel, user)
            if (nextChannel !== channel) changed = true
            return nextChannel
          })

          const nextDeletedChannels = state.deletedChannels.map((channel) => {
            const nextChannel = syncChannelSnapshot(channel, user)
            if (nextChannel !== channel) changed = true
            return nextChannel
          })

          const nextChannelDetails = Object.fromEntries(
            Object.entries(state.channelDetails).map(([channelId, channel]) => {
              const nextChannel = syncChannelSnapshot(channel, user)
              if (nextChannel !== channel) changed = true
              return [channelId, nextChannel]
            }),
          )

          const nextMessages = Object.fromEntries(
            Object.entries(state.messages).map(([channelId, messages]) => {
              let channelChanged = false
              const nextChannelMessages = messages.map((message) => {
                const nextMessage = syncMessageSnapshot(message, user)
                if (nextMessage !== message) channelChanged = true
                return nextMessage
              })
              if (channelChanged) changed = true
              return [channelId, channelChanged ? nextChannelMessages : messages]
            }),
          )

          const nextSearchResults = Array.isArray(state.searchResults)
            ? state.searchResults.map((result) => {
                const nextResult = syncUserSnapshot(result, user)
                if (nextResult !== result) changed = true
                return nextResult
              })
            : state.searchResults

          if (!changed) return state

          return {
            channels: nextChannels,
            deletedChannels: nextDeletedChannels,
            channelDetails: nextChannelDetails,
            messages: nextMessages,
            searchResults: nextSearchResults,
          }
        }),
      clearChatState: () =>
        set({
          channels: [],
          deletedChannels: [],
          messages: {},
          hiddenMessages: {},
          unreadCounts: {},
          activeChannelId: null,
          deletedPanelOpen: false,
          searchResults: [],
          messageCursors: {},
          channelDetails: {},
          groupInvites: [],
          isBootstrapping: false,
          isSearching: false,
          isSending: false,
          isVoicemailSending: false,
          isLoadingOlderMessages: false,
          isLoadingGroupInvites: false,
          socketConnected: false,
          error: '',
          errorMeta: null,
          incomingCall: null,
          activityNotice: null,
          pendingCallEndNavigation: null,
          callEndedBanner: null,
          liveKitPostCallSuppressedForRoom: null,
        }),

      connectSocket: async () => {
        const userId = useAuthStore.getState().user?.id
        if (!userId) return
        if (socket && activeSocketUserId === userId) {
          if (!socket.connected) {
            try {
              socket.connect()
            } catch {
              // ignore reconnect failures; socket listeners handle recovery
            }
          }
          return
        }

        if (socket) {
          socket.disconnect()
          socket = null
        }

        const socketTokenPayload = await getSocketToken().catch(() => null)
        const socketToken =
          typeof socketTokenPayload?.token === 'string' && socketTokenPayload.token.length > 0
            ? socketTokenPayload.token
            : ''

        activeSocketUserId = userId
        socket = io(CHAT_SOCKET_BASE_URL, {
          path: CHAT_SOCKET_PATH,
          transports: ['websocket', 'polling'],
          withCredentials: true,
          auth: socketToken ? { token: socketToken } : {},
        })

        const currentSocket = socket
        const recoverSocketConnection = async () => {
          if (socket !== currentSocket || activeSocketUserId !== userId) return
          if (socketRecoveryPromise || !shouldAttemptSocketRecovery()) return socketRecoveryPromise

          const recovery = (async () => {
            try {
              await refreshAuthSession()
            } catch {
              // The socket may still reconnect if auth is not the issue.
            }

            if (socket !== currentSocket || activeSocketUserId !== userId || currentSocket.connected) return

            try {
              currentSocket.connect()
            } catch {
              // ignore reconnect failures
            }
          })()

          socketRecoveryPromise = recovery
          try {
            await recovery
          } finally {
            if (socketRecoveryPromise === recovery) {
              socketRecoveryPromise = null
            }
          }

          return recovery
        }

        socket.on('connect', () => {
          lastSocketRecoveryAt = 0
          socketRecoveryPromise = null
          set({ socketConnected: true })
          for (const channel of get().channels) {
            socket.emit('joinChannel', { channelId: channel.id })
          }
          const activeChannelId = get().activeChannelId
          if (activeChannelId) {
            void get().loadMessages(activeChannelId)
          }
          void get().loadGroupInvites()
        })

        socket.on('disconnect', (reason) => {
          // Temporary polling/ws drops should not clear incoming call UI.
          set({ socketConnected: false })
          if (reason === 'io server disconnect') {
            void recoverSocketConnection()
          }
        })

        socket.on('connect_error', () => {
          set({ socketConnected: false })
          void recoverSocketConnection()
        })

        socket.on('incomingCall', (payload) => {
          set({ incomingCall: payload ?? null })
        })

        socket.on('callDeclined', (payload) => {
          const declinedBy = payload?.declinedByUserId
          if (!declinedBy) return
          const selfId = useAuthStore.getState().user?.id
          const lang = useLanguageStore.getState().language === 'en' ? 'en' : 'mn'
          const fromRoom = resolvePostCallNavTarget(payload?.roomName, selfId)
          let peerUserId = fromRoom.peerUserId
          let channelId = fromRoom.channelId
          if (!peerUserId && !channelId && payload?.channelId) {
            channelId = payload.channelId
          }
          if (!peerUserId && !channelId) {
            peerUserId = declinedBy
          }
          const rn = typeof payload?.roomName === 'string' ? payload.roomName.trim() : ''
          const bannerMsg = lang === 'mn' ? 'Харилцагч дуудлагыг татгалзлаа — 0 сек' : 'Call declined — 0 sec'
          set({
            incomingCall: null,
            pendingCallEndNavigation: {
              peerUserId,
              channelId,
              targetChannelId: payload?.channelId ?? null,
              message: bannerMsg,
              message: '',
              callSession: {
                mode: payload?.mode === 'video' ? 'video' : 'audio',
                durationMs: 0,
                outcome: 'declined_peer',
              },
            },
            liveKitPostCallSuppressedForRoom: rn ? { roomName: rn, until: Date.now() + 15_000 } : null,
          })
        })

        socket.on('callCancelled', (payload) => {
          const cancelledBy = payload?.cancelledByUserId
          const roomName = typeof payload?.roomName === 'string' ? payload.roomName.trim() : ''
          if (!cancelledBy || !roomName) return
          const selfId = useAuthStore.getState().user?.id
          const lang = useLanguageStore.getState().language === 'en' ? 'en' : 'mn'
          const fromRoom = resolvePostCallNavTarget(payload?.roomName, selfId)
          let peerUserId = fromRoom.peerUserId
          let channelId = fromRoom.channelId
          if (!peerUserId && !channelId && payload?.channelId) {
            channelId = payload.channelId
          }
          if (!peerUserId && !channelId) {
            peerUserId = cancelledBy
          }

          // If an incoming overlay is open for this room, close it.
          const curIncoming = get().incomingCall
          if (curIncoming?.roomName && String(curIncoming.roomName).trim() === roomName) {
            set({ incomingCall: null })
          }

          const rn = typeof payload?.roomName === 'string' ? payload.roomName.trim() : ''
          set({
            pendingCallEndNavigation: {
              peerUserId,
              channelId,
              targetChannelId: payload?.channelId ?? null,
              message: lang === 'mn' ? 'Харилцагч дуудлагыг цуцаллаа — 0 сек' : 'Peer cancelled the call — 0 sec',
              callSession: {
                mode: payload?.mode === 'video' ? 'video' : 'audio',
                durationMs: 0,
                outcome: 'cancelled_peer',
              },
            },
            liveKitPostCallSuppressedForRoom: rn ? { roomName: rn, until: Date.now() + 15_000 } : null,
          })
        })

        socket.on('voicemailReceived', async (payload) => {
          const vm = payload?.voicemail
          if (!vm?.id || !vm.fromUserId) return

          const append = (channelId) => {
            const normalized = buildLocalVoicemailMessage({
              channelId,
              row: vm,
              fromUser: vm.fromUser || {
                id: vm.fromUserId,
                username: 'User',
                email: '',
                profileImageUrl: null,
              },
            })
            set((state) => ({
              messages: {
                ...state.messages,
                [channelId]: [
                  ...(state.messages[channelId] || []).filter((item) => item.id !== normalized.id),
                  normalized,
                ],
              },
              unreadCounts: shouldIncrementUnread(channelId, state.activeChannelId, vm.fromUserId)
                ? incrementUnreadCount(state.unreadCounts, channelId)
                : state.unreadCounts,
            }))
          }

          let channelId = findDmChannelIdByPeer(get().channels, vm.fromUserId)
          if (!channelId) {
            try {
              await get().bootstrap()
            } catch {
              // ignore
            }
            channelId = findDmChannelIdByPeer(get().channels, vm.fromUserId)
          }
          if (channelId) append(channelId)
        })

        socket.on('friendRequestReceived', ({ friendshipId, fromUsername, fromEmail, fromUserId }) => {
          const displayName = fromUsername || fromEmail || 'Someone'
          set({
            activityNotice: {
              id: friendshipId || `${Date.now()}`,
              type: 'friendRequest',
              message: `${displayName} sent you a friend request.`,
            },
          })
          emitChatWindowEvent(CHAT_REFRESH_FRIENDSHIPS_EVENT, {
            friendshipId,
            fromUserId,
            fromUsername,
            fromEmail,
          })
        })

        socket.on('friendInviteAccepted', ({ acceptedBy, friendshipId }) => {
          const displayName = acceptedBy?.username || acceptedBy?.email || 'Someone'
          set({
            activityNotice: {
              id: friendshipId || `${Date.now()}`,
              type: 'friendAccepted',
              message: `${displayName} accepted your friend invite.`,
            },
          })
          emitChatWindowEvent(CHAT_REFRESH_FRIENDSHIPS_EVENT, { friendshipId, acceptedBy })
        })

        socket.on('groupInviteAccepted', ({ acceptedBy, channel, inviteId }) => {
          const displayName = acceptedBy?.username || acceptedBy?.email || 'Someone'
          set({
            activityNotice: {
              id: inviteId || `${Date.now()}`,
              type: 'groupAccepted',
              message: `${displayName} joined ${channel?.name || 'your group'}.`,
            },
          })
          if (channel?.id) {
            void get().loadChannelDetails(channel.id)
          }
          emitChatWindowEvent(CHAT_REFRESH_GROUP_INVITES_EVENT, { inviteId, acceptedBy, channel })
        })

        socket.on('messageCreated', ({ message }) => {
          const normalized = normalizeMessage(message)
          const currentUserId = useAuthStore.getState().user?.id
          const alreadyProcessed = hasProcessedIncomingMessage(normalized.id)
          let shouldNotify = false
          let shouldMarkProcessed = false
          set((state) => {
            const currentMessages = state.messages[normalized.channelId] || []
            const exists = currentMessages.some((item) => item.id === normalized.id)
            shouldNotify =
              !exists &&
              !alreadyProcessed &&
              shouldIncrementUnread(normalized.channelId, state.activeChannelId, normalized.userId)
            shouldMarkProcessed =
              normalized.userId !== currentUserId &&
              !alreadyProcessed &&
              (shouldNotify || isActiveChatVisible(normalized.channelId, state.activeChannelId))
            return {
              messages: {
                ...state.messages,
                [normalized.channelId]: [
                  ...currentMessages.filter((item) => item.id !== normalized.id),
                  normalized,
                ],
              },
              unreadCounts:
                shouldNotify
                  ? incrementUnreadCount(state.unreadCounts, normalized.channelId)
                  : state.unreadCounts,
            }
          })
          if (shouldMarkProcessed) {
            markIncomingMessageProcessed(normalized.id)
          }
          if (shouldNotify) {
            maybeShowIncomingMessageNotification(normalized, get().activeChannelId)
          }
        })

        socket.on('channelCreated', async ({ channel, initiatedByUserId }) => {
          const normalizedChannel = normalizeChannel(channel)
          const deletedIds = new Set(get().deletedChannels.map((item) => item.id))
          const currentUserId = useAuthStore.getState().user?.id
          const hadMessages = Boolean((get().messages[normalizedChannel.id] || []).length)
          const hadUnread = Boolean(get().unreadCounts[normalizedChannel.id])

          if (deletedIds.has(normalizedChannel.id)) {
            set((state) => ({
              deletedChannels: state.deletedChannels.map((item) =>
                item.id === normalizedChannel.id ? { ...item, ...normalizedChannel } : item,
              ),
            }))
            return
          }

          set((state) => ({
            channels: state.channels.some((item) => item.id === normalizedChannel.id)
              ? state.channels.map((item) =>
                  item.id === normalizedChannel.id ? { ...item, ...normalizedChannel } : item,
                )
              : [normalizedChannel, ...state.channels],
          }))

          socket.emit('joinChannel', { channelId: normalizedChannel.id })
          await get().loadMessages(normalizedChannel.id)

          if (
            initiatedByUserId &&
            currentUserId &&
            initiatedByUserId !== currentUserId &&
            !hadMessages &&
            !hadUnread
          ) {
            const loadedMessages = get().messages[normalizedChannel.id] || []
            const latestIncoming = [...loadedMessages].reverse().find((message) => message?.userId !== currentUserId)
            if (latestIncoming && shouldIncrementUnread(normalizedChannel.id, get().activeChannelId, latestIncoming.userId)) {
              let shouldNotify = false
              set((state) => {
                if (state.unreadCounts[normalizedChannel.id]) {
                  return state
                }
                shouldNotify = true
                return {
                  unreadCounts: incrementUnreadCount(state.unreadCounts, normalizedChannel.id),
                }
              })
              if (shouldNotify) {
                maybeShowIncomingMessageNotification(latestIncoming, get().activeChannelId)
              }
            }
          }
        })

        socket.on('notificationCreated', (notification) => {
          emitChatWindowEvent(CHAT_NOTIFICATION_CREATED_EVENT, { notification })

          const type = notification?.type
          const meta = notification?.meta && typeof notification.meta === 'object' ? notification.meta : {}
          if (type === 'incoming_call' && meta.roomName) {
            set((state) => ({
              incomingCall: state.incomingCall?.roomName
                ? state.incomingCall
                : {
                    fromUserId: meta.fromUserId || null,
                    channelId: meta.channelId || null,
                    roomName: meta.roomName,
                    mode: meta.mode === 'audio' ? 'audio' : 'video',
                    fromUsername: meta.fromUsername || null,
                    fromEmail: meta.fromEmail || null,
                    fromProfileImageUrl: meta.fromProfileImageUrl || null,
                  },
            }))
            return
          }
          if (type !== 'channel_message') return

          const channelId = typeof meta.channelId === 'string' ? meta.channelId : ''
          const messageId = typeof meta.messageId === 'string' ? meta.messageId : notification?.id || ''
          if (!channelId || hasProcessedIncomingMessage(messageId)) return

          const activeChannelId = get().activeChannelId
          if (!shouldIncrementUnread(channelId, activeChannelId, '__incoming__')) {
            markIncomingMessageProcessed(messageId)
            return
          }

          let shouldNotify = false
          set((state) => {
            if (hasProcessedIncomingMessage(messageId)) {
              return state
            }
            shouldNotify = true
            markIncomingMessageProcessed(messageId)
            return {
              unreadCounts: incrementUnreadCount(state.unreadCounts, channelId),
            }
          })

          if (shouldNotify) {
            maybeShowIncomingMessageNotification(
              {
                id: messageId,
                channelId,
                userId: '__incoming__',
                userName: meta.authorName || 'New message',
                avatarUrl: meta.authorProfileImageUrl || null,
                content: meta.preview || 'Sent you a new message',
              },
              activeChannelId,
            )
          }
        })

        socket.on('reactionUpdated', ({ channelId, messageId, userId, emoji }) => {
          set((state) => ({
            messages: {
              ...state.messages,
              [channelId]: (state.messages[channelId] || []).map((message) => {
                if (message.id !== messageId) return message

                const nextReactions = Object.entries(message.reactions || {}).reduce((acc, [key, value]) => {
                  const filteredUserIds = (value.userIds || []).filter((id) => id !== userId)
                  if (filteredUserIds.length > 0) {
                    acc[key] = {
                      count: filteredUserIds.length,
                      userIds: filteredUserIds,
                    }
                  }
                  return acc
                }, {})

                const nextBucket = nextReactions[emoji] ?? { count: 0, userIds: [] }
                nextReactions[emoji] = {
                  count: nextBucket.count + 1,
                  userIds: [...nextBucket.userIds, userId],
                }

                return {
                  ...message,
                  reactions: nextReactions,
                }
              }),
            },
          }))
        })

        socket.on('messageDeleted', ({ channelId, messageId }) => {
          set((state) => ({
            messages: {
              ...state.messages,
              [channelId]: (state.messages[channelId] || []).filter((message) => message.id !== messageId),
            },
            hiddenMessages: {
              ...state.hiddenMessages,
              [channelId]: (state.hiddenMessages[channelId] || []).filter((id) => id !== messageId),
            },
          }))
        })
      },

      clearIncomingCall: () => set({ incomingCall: null }),

      clearPendingCallEndNavigation: () => set({ pendingCallEndNavigation: null }),

      markChannelRead: (channelId) =>
        set((state) => ({
          unreadCounts: clearUnreadCount(state.unreadCounts, channelId),
        })),

      consumeLiveKitPostCallSuppressionIfMatch: (roomName) => {
        const rn = (roomName || '').trim()
        if (!rn) return false
        const cur = get().liveKitPostCallSuppressedForRoom
        if (!cur || cur.roomName !== rn) return false
        if (Date.now() > cur.until) {
          set({ liveKitPostCallSuppressedForRoom: null })
          return false
        }
        set({ liveKitPostCallSuppressedForRoom: null })
        return true
      },

      setCallEndedBanner: (message) => set({ callEndedBanner: typeof message === 'string' ? message : null }),

      clearCallEndedBanner: () => set({ callEndedBanner: null }),

      enqueuePostCallNavigation: ({ roomName, message, callSession, targetChannelId }) => {
        const selfId = useAuthStore.getState().user?.id
        const { peerUserId, channelId } = resolvePostCallNavTarget(roomName, selfId)
        set({
          pendingCallEndNavigation: {
            peerUserId,
            channelId,
            targetChannelId: targetChannelId ?? null,
            message,
            callSession: callSession ?? null,
          },
        })
      },

      appendLocalCallLogToChannel: ({ channelId, callSession }) => {
        const user = useAuthStore.getState().user
        if (!channelId || !user?.id || !callSession) return
        const row = buildLocalCallLogMessage({ channelId, user, callSession })
        set((state) => ({
          messages: {
            ...state.messages,
            [channelId]: [...(state.messages[channelId] || []), row],
          },
        }))
      },

      emitCallDecline: ({ callerUserId, roomName, channelId, mode }) => {
        if (!socket?.connected || !callerUserId) return
        const m = mode === 'video' ? 'video' : 'audio'
        socket.emit('callDecline', { callerUserId, roomName, channelId, mode: m })
      },

      emitCallCancel: ({ channelId, roomName, mode }) => {
        if (!socket?.connected || !channelId || !roomName) return
        const m = mode === 'video' ? 'video' : 'audio'
        socket.emit('callCancel', { channelId, roomName, mode: m })
      },

      openDmWithPeerUserId: async (peerUserId) => {
        if (!peerUserId) return false
        let channelId = findDmChannelIdByPeer(get().channels, peerUserId)
        if (!channelId) {
          try {
            await get().bootstrap()
          } catch {
            // ignore
          }
          channelId = findDmChannelIdByPeer(get().channels, peerUserId)
        }
        if (!channelId) return false
        set((state) => ({
          activeChannelId: channelId,
          unreadCounts: clearUnreadCount(state.unreadCounts, channelId),
        }))
        await get().loadMessages(channelId)
        return true
      },

      activateChannelById: async (channelId) => {
        if (!channelId) return false
        let ch = get().channels.find((c) => c.id === channelId)
        if (!ch) {
          try {
            await get().bootstrap()
          } catch {
            // ignore
          }
          ch = get().channels.find((c) => c.id === channelId)
        }
        if (!ch) return false
        set((state) => ({
          activeChannelId: channelId,
          unreadCounts: clearUnreadCount(state.unreadCounts, channelId),
        }))
        await get().loadMessages(channelId)
        return true
      },

      sendCallInvite: async ({ channelId, roomName, mode }) => {
        const connected = await ensureSocketConnected(get)
        if (!connected || !socket?.connected) return { ok: false, error: 'Socket not connected' }
        return await new Promise((resolve) => {
          const timeoutId = window.setTimeout(() => {
            resolve({ ok: false, error: 'Call invite timed out' })
          }, CALL_INVITE_SOCKET_ACK_TIMEOUT_MS)

          socket.emit('callInvite', { channelId, roomName, mode }, (ack) => {
            window.clearTimeout(timeoutId)
            const parsed = parseSocketAck(ack, 'Call invite failed')
            if (parsed.ok) resolve({ ok: true })
            else resolve({ ok: false, error: parsed.message })
          })
        })
      },

      sendVoicemailViaSocket: async ({ channelId, toUserId, blob, mimeType, durationSeconds, filename }) => {
        if (!channelId || !toUserId || !blob) return { ok: false, error: 'Missing payload' }

        set({ isVoicemailSending: true, error: '', errorMeta: null })
        try {
          let result = null

          if (socket?.connected) {
            const audioBase64 = await blobToBase64(blob)
            result = await new Promise((resolve) => {
              const timeoutId = window.setTimeout(() => {
                resolve({ ok: false, error: 'SOCKET_ACK_TIMEOUT' })
              }, VOICEMAIL_SOCKET_ACK_TIMEOUT_MS)

              socket.emit(
                'sendVoicemail',
                {
                  channelId,
                  toUserId,
                  audioBase64,
                  mimeType: mimeType || blob.type || 'audio/webm',
                  durationSeconds,
                  filename: filename || 'voice.webm',
                },
                (ack) => {
                  window.clearTimeout(timeoutId)
                  resolve(ack)
                },
              )
            })
          }

          if (!socket?.connected || result?.error === 'SOCKET_ACK_TIMEOUT') {
            const restPayload = await sendVoicemail({
              toUserId,
              file: new File([blob], filename || 'voice.webm', {
                type: mimeType || blob.type || 'audio/webm',
              }),
              durationSeconds,
            })
            result = { ok: true, voicemail: restPayload.voicemail }
          }

          if (!result?.ok) {
            const msg =
              result?.error === 'UPLOAD_FAILED' && result?.details
                ? `Upload failed: ${result.details}`
                : result?.error || 'Voicemail send failed'
            set({ error: msg, errorMeta: null })
            return { ok: false, error: msg }
          }

          const me = useAuthStore.getState().user
          if (me?.id) {
            const synthetic = buildLocalVoicemailMessage({
              channelId,
              row: result.voicemail,
              fromUser: {
                id: me.id,
                username: me.username,
                email: me.email,
                profileImageUrl: me.profileImageUrl,
              },
            })
            set((state) => ({
              messages: {
                ...state.messages,
                [channelId]: [
                  ...(state.messages[channelId] || []).filter((item) => item.id !== synthetic.id),
                  synthetic,
                ],
              },
            }))
          }

          return { ok: true }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Voicemail send failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        } finally {
          set({ isVoicemailSending: false })
        }
      },

      disconnectSocket: () => {
        if (socket) socket.disconnect()
        socket = null
        activeSocketUserId = null
        socketRecoveryPromise = null
        lastSocketRecoveryAt = 0
        set({
          socketConnected: false,
          incomingCall: null,
          pendingCallEndNavigation: null,
          liveKitPostCallSuppressedForRoom: null,
        })
      },

      bootstrap: async () => {
        if (get().isBootstrapping) return
        const userId = useAuthStore.getState().user?.id
        if (!userId) {
          get().disconnectSocket()
          get().clearChatState()
          return
        }

        set({ isBootstrapping: true, error: '', errorMeta: null })
        try {
          const payload = await listChannels()
          const incomingChannels = (payload.channels || []).map(normalizeChannel)
          const deletedMap = new Map(get().deletedChannels.map((channel) => [channel.id, channel]))
          const channels = []
          const deletedChannels = []

          for (const channel of incomingChannels) {
            if (deletedMap.has(channel.id)) {
              deletedChannels.push({
                ...deletedMap.get(channel.id),
                ...channel,
              })
            } else {
              channels.push(channel)
            }
          }

          for (const deletedChannel of get().deletedChannels) {
            if (!incomingChannels.some((channel) => channel.id === deletedChannel.id)) {
              deletedChannels.push(deletedChannel)
            }
          }

          const nextActive =
            get().activeChannelId && channels.some((channel) => channel.id === get().activeChannelId)
              ? get().activeChannelId
              : null

          set({
            channels,
            deletedChannels,
            unreadCounts: filterUnreadCounts(get().unreadCounts, channels.map((channel) => channel.id)),
            activeChannelId: nextActive,
            error: '',
            errorMeta: null,
          })

          void get().loadGroupInvites()
          void get().connectSocket()
          if (socket) {
            for (const channel of channels) {
              socket.emit('joinChannel', { channelId: channel.id })
            }
          }
          if (nextActive) {
            await get().loadMessages(nextActive)
          }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Chat bootstrap failed')
          set({ error: normalized.message, errorMeta: normalized })
        } finally {
          set({ isBootstrapping: false })
        }
      },

      loadGroupInvites: async () => {
        set({ isLoadingGroupInvites: true })
        try {
          const payload = await listGroupInvites()
          set({ groupInvites: payload.invites || [] })
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not load group invites')
          set({ error: normalized.message, errorMeta: normalized })
        } finally {
          set({ isLoadingGroupInvites: false })
        }
      },

      acceptGroupInvite: async (inviteId) => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await acceptGroupInvite(inviteId)
          await get().loadGroupInvites()
          await get().bootstrap()
          return { ok: true, invite: payload.invite }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not accept group invite')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        }
      },

      rejectGroupInvite: async (inviteId) => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await rejectGroupInvite(inviteId)
          await get().loadGroupInvites()
          return { ok: true, invite: payload.invite }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not reject group invite')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        }
      },

      cancelGroupInvite: async (inviteId, channelId = '') => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await cancelGroupInvite(inviteId)
          if (channelId) {
            await get().loadChannelDetails(channelId)
          }
          await get().loadGroupInvites()
          return { ok: true, invite: payload.invite }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not cancel group invite')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        }
      },

      loadMessages: async (channelId) => {
        if (!channelId) return
        try {
          const payload = await getChannelMessages(channelId)
          const hiddenIds = new Set(get().hiddenMessages[channelId] || [])
          set((state) => ({
            messages: {
              ...state.messages,
              [channelId]: (payload.messages || [])
                .slice()
                .reverse()
                .map(normalizeMessage)
                .filter((message) => !hiddenIds.has(message.id)),
            },
            messageCursors: {
              ...state.messageCursors,
              [channelId]: payload.nextCursor ?? null,
            },
          }))
          if (socket) {
            socket.emit('joinChannel', { channelId })
          }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not load messages')
          set({ error: normalized.message, errorMeta: normalized })
        }
      },

      loadOlderMessages: async (channelId) => {
        const cursor = get().messageCursors[channelId]
        if (!channelId || !cursor || get().isLoadingOlderMessages) return

        set({ isLoadingOlderMessages: true, error: '', errorMeta: null })
        try {
          const payload = await getOlderChannelMessages(channelId, cursor)
          const hiddenIds = new Set(get().hiddenMessages[channelId] || [])
          set((state) => ({
            messages: {
              ...state.messages,
              [channelId]: [
                ...(payload.messages || [])
                  .slice()
                  .reverse()
                  .map(normalizeMessage)
                  .filter((message) => !hiddenIds.has(message.id)),
                ...(state.messages[channelId] || []),
              ].filter((message, index, arr) => arr.findIndex((item) => item.id === message.id) === index),
            },
            messageCursors: {
              ...state.messageCursors,
              [channelId]: payload.nextCursor ?? null,
            },
          }))
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not load older messages')
          set({ error: normalized.message, errorMeta: normalized })
        } finally {
          set({ isLoadingOlderMessages: false })
        }
      },

      setActiveChannelId: async (channelId) => {
        set((state) => ({
          activeChannelId: channelId,
          unreadCounts: clearUnreadCount(state.unreadCounts, channelId),
        }))
        if (!channelId) return
        if (!get().messages[channelId]) {
          await get().loadMessages(channelId)
        } else if (socket) {
          socket.emit('joinChannel', { channelId })
        }
      },

      setDeletedPanelOpen: (deletedPanelOpen) => set({ deletedPanelOpen }),
      toggleDeletedPanel: () => set((state) => ({ deletedPanelOpen: !state.deletedPanelOpen })),

      createGroup: async ({ name, memberUsernames }) => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await createGroupChannel({ name, memberUsernames })
          const channel = normalizeChannel(payload.channel)
          set((state) => ({
            channels: [channel, ...state.channels.filter((item) => item.id !== channel.id)],
            activeChannelId: channel.id,
          }))
          await get().loadChannelDetails(channel.id)
          return { ok: true, channel }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Group create failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        }
      },

      loadChannelDetails: async (channelId) => {
        if (!channelId) return null
        set({ error: '', errorMeta: null })
        try {
          const payload = await getChannelDetails(channelId)
          const normalized = normalizeChannel(payload.channel)
          set((state) => ({
            channelDetails: {
              ...state.channelDetails,
              [channelId]: normalized,
            },
            channels: state.channels.map((item) =>
              item.id === channelId ? { ...item, ...normalized } : item,
            ),
          }))
          return normalized
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not load channel details')
          set({ error: normalized.message, errorMeta: normalized })
          return null
        }
      },

      updateGroupName: async (channelId, name) => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await renameChannel(channelId, name)
          const normalized = normalizeChannel(payload.channel)
          set((state) => ({
            channels: state.channels.map((item) =>
              item.id === channelId ? { ...item, ...normalized } : item,
            ),
            channelDetails: {
              ...state.channelDetails,
              [channelId]: {
                ...(state.channelDetails[channelId] || {}),
                ...normalized,
              },
            },
          }))
          return { ok: true }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not rename group')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        }
      },

      addGroupMembers: async (channelId, userIds) => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await addChannelMembers(channelId, userIds)
          await get().loadChannelDetails(channelId)
          return { ok: true, invitedUserIds: payload.invitedUserIds || [] }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not add members')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        }
      },

      leaveGroup: async (channelId) => {
        set({ error: '', errorMeta: null })
        try {
          await leaveChannel(channelId)
          set((state) => {
            const nextChannels = state.channels.filter((item) => item.id !== channelId)
            const nextDetails = { ...state.channelDetails }
            delete nextDetails[channelId]
            return {
              channels: nextChannels,
              activeChannelId:
                state.activeChannelId === channelId ? nextChannels[0]?.id || null : state.activeChannelId,
              channelDetails: nextDetails,
            }
          })
          return { ok: true }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not leave group')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        }
      },

      kickGroupMember: async (channelId, targetUserId) => {
        set({ error: '', errorMeta: null })
        try {
          await removeChannelMember(channelId, targetUserId)
          await get().loadChannelDetails(channelId)
          return { ok: true }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not remove member')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        }
      },

      setGroupMemberSendPermission: async (channelId, targetUserId, canSendMessages) => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await updateChannelMemberSendPermission(channelId, targetUserId, canSendMessages)
          set((state) => {
            const updateMemberList = (members = []) =>
              members.map((member) =>
                member.id === targetUserId
                  ? { ...member, canSendMessages: payload?.member?.canSendMessages !== false }
                  : member,
              )

            const nextChannels = state.channels.map((channel) =>
              channel.id === channelId ? { ...channel, members: updateMemberList(channel.members) } : channel,
            )

            const currentDetails = state.channelDetails[channelId]
            return {
              channels: nextChannels,
              channelDetails: currentDetails
                ? {
                    ...state.channelDetails,
                    [channelId]: { ...currentDetails, members: updateMemberList(currentDetails.members) },
                  }
                : state.channelDetails,
            }
          })
          return { ok: true, member: payload?.member ?? null }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not update member chat access')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        }
      },

      openDmByUsername: async (username) => {
        const trimmed = username.trim()
        if (trimmed.length < 3) {
          set({ error: 'Username must be at least 3 characters.', errorMeta: null })
          return null
        }

        set({ isSearching: true, error: '', errorMeta: null })
        try {
          const payload = await createDmChannel(trimmed)
          const channel = normalizeChannel(payload.channel)

          set((state) => {
            const channels = state.channels.some((item) => item.id === channel.id)
              ? state.channels.map((item) => (item.id === channel.id ? { ...item, ...channel } : item))
              : [channel, ...state.channels]

            return {
              channels,
              deletedChannels: state.deletedChannels.filter((item) => item.id !== channel.id),
              unreadCounts: clearUnreadCount(state.unreadCounts, channel.id),
              activeChannelId: channel.id,
              searchResults: [],
            }
          })

          if (socket) {
            socket.emit('joinChannel', { channelId: channel.id })
          }
          await get().loadMessages(channel.id)
          return channel
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not open direct message')
          set({ error: normalized.message, errorMeta: normalized })
          return null
        } finally {
          set({ isSearching: false })
        }
      },

      searchMembers: async (query) => {
        const trimmed = query.trim()
        if (trimmed.length < 2) {
          set({ searchResults: [] })
          return []
        }

        set({ isSearching: true, error: '', errorMeta: null })
        try {
          const payload = await searchUsers(trimmed)
          const users = payload.users || []
          set({ searchResults: users })
          return users
        } catch (err) {
          const normalized = normalizeAppError(err, 'User search failed')
          set({
            error: normalized.message,
            errorMeta: normalized,
            searchResults: [],
          })
          return []
        } finally {
          set({ isSearching: false })
        }
      },

      sendMessage: async (channelId, content, attachmentFile = null, replyToMessageId = null) => {
        const trimmed = content.trim()
        if (!channelId || (!trimmed && !attachmentFile)) return false

        set({ isSending: true, error: '', errorMeta: null })
        try {
          if (attachmentFile) {
            await sendChannelFileMessage(channelId, {
              file: attachmentFile,
              content: trimmed,
              replyToMessageId,
            })
          } else if (socket?.connected) {
            await new Promise((resolve, reject) => {
              socket.emit('sendMessage', { channelId, content: trimmed, replyToMessageId }, (ack) => {
                const parsed = parseSocketAck(ack, 'Socket send failed')
                if (parsed.ok) resolve(true)
                else reject(new Error(parsed.message))
              })
            })
          } else {
            const payload = await sendChannelMessage(channelId, trimmed, replyToMessageId)
            const normalized = normalizeMessage(payload.message)
            set((state) => ({
              messages: {
                ...state.messages,
                [channelId]: [...(state.messages[channelId] || []), normalized],
              },
            }))
          }
          return true
        } catch (err) {
          const normalized = normalizeAppError(err, 'Message send failed')
          set({ error: normalized.message, errorMeta: normalized })
          return false
        } finally {
          set({ isSending: false })
        }
      },

      reactToMessage: async (channelId, messageId, emoji) => {
        if (!channelId || !messageId || !emoji) return false

        set({ error: '', errorMeta: null })
        try {
          await reactToChannelMessage(channelId, messageId, emoji)
          return true
        } catch (err) {
          const normalized = normalizeAppError(err, 'Reaction failed')
          set({ error: normalized.message, errorMeta: normalized })
          return false
        }
      },

      deleteChannel: (channelId) => {
        set((state) => {
          const channel = state.channels.find((item) => item.id === channelId)
          if (!channel) return state

          const remainingChannels = state.channels.filter((item) => item.id !== channelId)
          const deletedChannels = [
            { ...channel, deletedAt: Date.now() },
            ...state.deletedChannels.filter((item) => item.id !== channelId),
          ]

          return {
            channels: remainingChannels,
            deletedChannels,
            unreadCounts: clearUnreadCount(state.unreadCounts, channelId),
            activeChannelId:
              state.activeChannelId === channelId
                ? remainingChannels[0]?.id || null
                : state.activeChannelId,
          }
        })
      },

      restoreDeletedChannel: async (channelId) => {
        const target = get().deletedChannels.find((item) => item.id === channelId)
        if (!target) return

        set((state) => ({
          channels: [target, ...state.channels.filter((item) => item.id !== channelId)],
          deletedChannels: state.deletedChannels.filter((item) => item.id !== channelId),
          unreadCounts: clearUnreadCount(state.unreadCounts, channelId),
          activeChannelId: channelId,
        }))

        if (!get().messages[channelId]) {
          await get().loadMessages(channelId)
        } else if (socket) {
          socket.emit('joinChannel', { channelId })
        }
      },

      permanentlyDeleteChannel: async (channelId) => {
        if (!channelId) return false

        set({ error: '', errorMeta: null })
        try {
          await deleteChannelPermanently(channelId)
        } catch (err) {
          const normalized = normalizeAppError(err, 'Could not permanently delete chat')
          if (normalized.code !== 'NOT_FOUND' && normalized.message !== 'NOT_FOUND') {
            set({ error: normalized.message, errorMeta: normalized })
            return false
          }
        }

        set((state) => {
          const nextMessages = { ...state.messages }
          const nextCursors = { ...state.messageCursors }
          const nextUnreadCounts = clearUnreadCount(state.unreadCounts, channelId)
          delete nextMessages[channelId]
          delete nextCursors[channelId]

          return {
            channels: state.channels.filter((item) => item.id !== channelId),
            deletedChannels: state.deletedChannels.filter((item) => item.id !== channelId),
            messages: nextMessages,
            messageCursors: nextCursors,
            unreadCounts: nextUnreadCounts,
            activeChannelId:
              state.activeChannelId === channelId ? state.channels[0]?.id || null : state.activeChannelId,
          }
        })

        return true
      },

      unsendMessageForYou: (channelId, messageId) => {
        if (!channelId || !messageId) return

        set((state) => ({
          messages: {
            ...state.messages,
            [channelId]: (state.messages[channelId] || []).filter((message) => message.id !== messageId),
          },
          hiddenMessages: {
            ...state.hiddenMessages,
            [channelId]: Array.from(new Set([...(state.hiddenMessages[channelId] || []), messageId])),
          },
        }))
      },

      unsendMessageForEveryone: async (channelId, messageId) => {
        if (!channelId || !messageId) return false

        set({ error: '', errorMeta: null })
        try {
          await deleteChannelMessage(channelId, messageId)
          set((state) => ({
            messages: {
              ...state.messages,
              [channelId]: (state.messages[channelId] || []).filter((message) => message.id !== messageId),
            },
            hiddenMessages: {
              ...state.hiddenMessages,
              [channelId]: (state.hiddenMessages[channelId] || []).filter((id) => id !== messageId),
            },
          }))
          return true
        } catch (err) {
          const normalized = normalizeAppError(err, 'Message delete failed')
          set({ error: normalized.message, errorMeta: normalized })
          return false
        }
      },
    }),
    {
      name: 'connect-chat-session',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        channels: state.channels,
        deletedChannels: state.deletedChannels,
        messages: state.messages,
        hiddenMessages: state.hiddenMessages,
        unreadCounts: state.unreadCounts,
        activeChannelId: state.activeChannelId,
        deletedPanelOpen: state.deletedPanelOpen,
        messageCursors: state.messageCursors,
        channelDetails: state.channelDetails,
        groupInvites: state.groupInvites,
      }),
    },
  ),
)

export const useStoryStore = create((set) => ({
  stories: [],
  syncFromChannels: (channels) =>
    set({
      stories: channels
        .filter((channel) => channel.type === 'dm' && channel.peer)
        .map((channel, index) => ({
          id: channel.id,
          userId: channel.peer.id,
          userName: channel.peer.username,
          seen: false,
          hue: (index * 47 + 220) % 360,
        })),
    }),
  markSeen: (storyId) =>
    set((state) => ({
      stories: state.stories.map((story) =>
        story.id === storyId ? { ...story, seen: true } : story,
      ),
    })),
}))

useAuthStore.subscribe((state, previousState) => {
  const user = state.user
  const previousUser = previousState.user

  if (
    user?.id === previousUser?.id &&
    user?.username === previousUser?.username &&
    user?.email === previousUser?.email &&
    user?.profileImageUrl === previousUser?.profileImageUrl
  ) {
    return
  }

  useChatStore.getState().syncCurrentUserProfile(user)
})
