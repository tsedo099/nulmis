import { AnimatePresence, motion, useMotionValue, useSpring, useTransform } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { clsx } from 'clsx'
import { RequestStateCard } from '../feedback/RequestStateCard'
import { normalizeAppError } from '../../lib/apiClient'
import { acceptFriendInvite, getUserPresence, listFriends, removeFriendship, requestFriendInvite, searchUsers } from '../../lib/chatApi'
import { useAuthStore } from '../../stores/authStore'
import { friendlyErrorMessage, useTranslation } from '../../lib/i18n'
import { CHAT_REFRESH_FRIENDSHIPS_EVENT, getConversationId, useChatStore } from '../../stores/chatStore'
import { getPreviewAnchorRect, useUserPreviewStore } from '../../stores/userPreviewStore'
import { ChatInputBar } from './ChatInputBar'
import { MessageBubble } from './MessageBubble'

const MotionDiv = motion.div
const MotionLayerDiv = motion.div
const MESSAGE_REQUEST_PROMOTED_EVENT = 'chat:message-request-promoted'

function BackgroundLayer() {
  const mouseX = useMotionValue(0)
  const mouseY = useMotionValue(0)
  const x = useSpring(useTransform(mouseX, [-0.5, 0.5], [-14, 14]), {
    stiffness: 70,
    damping: 18,
  })
  const y = useSpring(useTransform(mouseY, [-0.5, 0.5], [-12, 12]), {
    stiffness: 70,
    damping: 18,
  })

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      onMouseMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        mouseX.set((event.clientX - rect.left) / rect.width - 0.5)
        mouseY.set((event.clientY - rect.top) / rect.height - 0.5)
      }}
      onMouseLeave={() => {
        mouseX.set(0)
        mouseY.set(0)
      }}
    >
      <MotionLayerDiv
        className="absolute inset-[-8%] opacity-65"
        style={{
          x,
          y,
          background:
            'radial-gradient(circle at 20% 20%, rgba(255,255,255,0.08), transparent 28%), radial-gradient(circle at 80% 18%, rgba(255,255,255,0.05), transparent 22%), linear-gradient(180deg, rgba(255,255,255,0.02), transparent 36%, rgba(0,0,0,0.08) 100%)',
        }}
      />
      <div className="message-stars absolute inset-0 opacity-75" />
      <div className="hud-scanlines absolute inset-0 opacity-35" />
      <MotionLayerDiv
        className="absolute left-1/2 top-[54%] h-[24rem] w-[24rem] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-55 blur-[1px]"
        animate={{ rotate: 360 }}
        transition={{ duration: 90, ease: 'linear', repeat: Infinity }}
        style={{
          background:
            'radial-gradient(circle at 35% 35%, rgba(255,255,255,0.12), rgba(255,255,255,0.06) 34%, rgba(18,18,18,0.08) 62%, rgba(13,11,18,0) 73%)',
          boxShadow: '0 0 120px -40px rgb(var(--app-accent-rgb) / 0.14)',
        }}
      />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.05),transparent_26%),linear-gradient(180deg,rgba(8,12,24,0.08),rgba(8,12,24,0.22)_45%,rgba(6,9,18,0.4)_100%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-[22%] h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.22),rgba(255,255,255,0.08),transparent)]" />
    </div>
  )
}

function shouldStackMessage(previousMessage, message) {
  if (!previousMessage || !message) return false
  if (previousMessage.channelId !== message.channelId) return false
  if (previousMessage.userId !== message.userId) return false
  if (previousMessage.voicemail || message.voicemail || previousMessage.callLog || message.callLog) return false

  const previousCreatedAt = new Date(previousMessage.createdAt).getTime()
  const createdAt = new Date(message.createdAt).getTime()
  if (!Number.isFinite(previousCreatedAt) || !Number.isFinite(createdAt)) return true

  return createdAt - previousCreatedAt <= 5 * 60 * 1000
}

function getReplyPreviewText(message) {
  if (!message) return 'Message'
  if (message.content?.trim()) return message.content.trim()
  if (message.attachment?.contentType?.startsWith('image/')) return 'Photo'
  if (message.attachment?.contentType?.startsWith('video/')) return 'Video'
  if (message.attachment?.name) return message.attachment.name
  if (message.voicemail) return 'Voice message'
  if (message.callLog) return message.callLog.typeLabel || 'Call'
  return 'Message'
}

function TypingWaveHeader() {
  return (
    <div className="flex items-center gap-2 text-[0.68rem] text-[color:var(--app-online)]/78">
      <span>User is typing</span>
      <span className="typing-wave">
        <span />
        <span />
        <span />
        <span />
      </span>
    </div>
  )
}

function EmptyInboxAvatar({ user, className = 'h-11 w-11', onClick }) {
  const label = user?.username || user?.email || 'U'
  const initial = label.trim().slice(0, 1).toUpperCase() || 'U'
  const sharedClassName = `${className} rounded-full object-cover transition-transform hover:scale-[1.04]`

  if (user?.profileImageUrl) {
    return onClick ? (
      <button type="button" onClick={onClick} className="block overflow-hidden rounded-full">
        <img src={user.profileImageUrl} alt="" className={sharedClassName} />
      </button>
    ) : (
      <img src={user.profileImageUrl} alt="" className={`${className} rounded-full object-cover`} />
    )
  }

  const fallback = (
    <div
      className={`${className} flex items-center justify-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] text-sm font-semibold text-[color:var(--app-text)] transition-transform hover:scale-[1.04]`}
    >
      {initial}
    </div>
  )

  if (!onClick) return fallback

  return (
    <button type="button" onClick={onClick} className="block rounded-full">
      {fallback}
    </button>
  )
}

function EmptyInboxPanel({
  tab,
  setTab,
  friendships,
  presenceMap,
  loading,
  searching,
  query,
  setQuery,
  listQuery,
  setListQuery,
  results,
  busyId,
  feedback,
  errorMessage,
  currentUserId,
  onInvite,
  onAccept,
  onRemove,
  onOpenDm,
  onOpenProfilePreview,
}) {
  const friendItems = friendships.friends || []
  const incomingItems = (friendships.incoming || []).map((item) => ({ ...item, bucket: 'incoming' }))
  const outgoingItems = (friendships.outgoing || []).map((item) => ({ ...item, bucket: 'outgoing' }))
  const pendingItems = [...incomingItems, ...outgoingItems]
  const onlineItems = friendItems.filter((item) => presenceMap[item.otherUserId])
  const allItems = friendItems.map((item) => ({ ...item, bucket: 'friend' }))
  const isSearchTab = tab === 'add'
  const incomingByUserId = new Map(incomingItems.map((item) => [item.otherUserId, item]))
  const outgoingByUserId = new Map(outgoingItems.map((item) => [item.otherUserId, item]))
  const friendsByUserId = new Map(friendItems.map((item) => [item.otherUserId, item]))
  const searchResults = (results || []).filter((item) => item.id !== currentUserId)
  const listNeedle = listQuery.trim().toLowerCase()

  const matchesFriendship = (item) => {
    if (!listNeedle) return true
    const haystack = `${item.otherUser?.username || ''} ${item.otherUser?.email || ''}`.toLowerCase()
    return haystack.includes(listNeedle)
  }

  const filteredFriends = friendItems.filter(matchesFriendship)
  const filteredOnline = onlineItems.filter(matchesFriendship)
  const filteredIncoming = incomingItems.filter(matchesFriendship)
  const filteredPending = pendingItems.filter(matchesFriendship)
  const filteredAll = allItems.filter(matchesFriendship)

  const navItems = [
    { id: 'online', label: 'Online', count: filteredOnline.length },
    { id: 'all', label: 'All', count: filteredFriends.length },
    { id: 'pending', label: 'Pending', count: filteredPending.length },
    { id: 'requests', label: 'Friend Requests', count: filteredIncoming.length },
  ]

  const renderToolbarButton = (item) => (
    <button
      key={item.id}
      type="button"
      onClick={() => setTab(item.id)}
      className={
        tab === item.id
          ? 'rounded-lg bg-[color:var(--app-surface-2)] px-3 py-2 text-sm font-semibold text-[color:var(--app-text)]'
          : 'rounded-lg px-3 py-2 text-sm text-[color:var(--app-muted)] transition hover:bg-white/[0.03] hover:text-[color:var(--app-text)]'
      }
    >
      <span>{item.label}</span>
      {item.count > 0 ? (
        <span className="ml-2 rounded-full bg-[color:var(--app-surface-2)] px-2 py-0.5 text-[0.65rem] font-semibold text-[color:var(--app-text)]">
          {item.count}
        </span>
      ) : null}
    </button>
  )

  const renderRelationshipRow = (item) => {
    const label = item.otherUser?.username || item.otherUser?.email || 'Member'
    const isOnline = Boolean(presenceMap[item.otherUserId])
    const isPresenceStatus = item.bucket !== 'incoming' && item.bucket !== 'outgoing'
    const status =
      item.bucket === 'incoming'
        ? 'Incoming request'
        : item.bucket === 'outgoing'
          ? 'Pending request'
          : isOnline
            ? 'Online'
            : 'Offline'
    const secondary = item.otherUser?.email ? `${status} · ${item.otherUser.email}` : status

    return (
      <div
        key={`${item.bucket || 'friend'}-${item.id}`}
        className="group flex items-center gap-3 border-b border-[color:var(--app-border)]/70 px-5 py-4 transition hover:bg-white/[0.03]"
      >
        <div className="relative shrink-0">
          <EmptyInboxAvatar
            user={item.otherUser}
            onClick={(event) => onOpenProfilePreview?.(item.otherUser, item, event)}
          />
          <span
            className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-[color:var(--app-surface)] ${
              item.bucket === 'incoming'
                ? 'bg-[color:var(--app-text)]'
                : item.bucket === 'outgoing'
                  ? 'bg-[color:var(--app-muted)]'
                  : isOnline
                    ? 'bg-[color:var(--app-online)]'
                    : 'bg-[color:var(--app-status-inactive)]'
            }`}
          />
        </div>
        <button
          type="button"
          onClick={() => void onOpenDm(item.otherUser?.username || '')}
          className="min-w-0 flex-1 text-left"
        >
          <p className="truncate text-[0.95rem] font-semibold text-[color:var(--app-text)]">{label}</p>
          <p
            className={clsx(
              'mt-1 truncate text-sm',
              isPresenceStatus
                ? isOnline
                  ? 'text-[color:var(--app-online)]'
                  : 'text-[color:var(--app-status-inactive)]'
                : 'text-[color:var(--app-muted)]',
            )}
          >
            {secondary}
          </p>
        </button>
        <div className="flex items-center gap-2">
          {item.bucket === 'incoming' ? (
            <>
              <button
                type="button"
                onClick={() => void onAccept(item.id)}
                disabled={busyId === item.id}
                className="rounded-lg bg-[color:var(--app-text)] px-3 py-2 text-xs font-semibold text-[color:var(--app-bg)] disabled:opacity-60"
              >
                {busyId === item.id ? '...' : 'Accept'}
              </button>
              <button
                type="button"
                onClick={() => void onRemove(item.id)}
                disabled={busyId === item.id}
                className="rounded-lg border border-[color:var(--app-border)] px-3 py-2 text-xs font-semibold text-[color:var(--app-muted)] disabled:opacity-60"
              >
                Ignore
              </button>
            </>
          ) : item.bucket === 'outgoing' ? (
            <>
              <span className="rounded-lg bg-[color:var(--app-surface-2)] px-3 py-2 text-xs font-semibold text-[color:var(--app-muted)]">
                Pending
              </span>
              <button
                type="button"
                onClick={() => void onRemove(item.id)}
                disabled={busyId === item.id}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[color:var(--app-border)] text-[color:var(--app-muted)] disabled:opacity-60"
                title="Cancel request"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void onOpenDm(item.otherUser?.username || '')}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[color:var(--app-surface-2)] text-[color:var(--app-muted)] transition hover:text-[color:var(--app-text)]"
                title="Message"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M7 10h10" />
                  <path d="M7 14h6" />
                  <path d="M5 18.5V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-4 2.5Z" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => void onRemove(item.id)}
                disabled={busyId === item.id}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[color:var(--app-surface-2)] text-[color:var(--app-muted)] transition hover:text-[color:var(--app-text)] disabled:opacity-60"
                title="Remove friend"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="1" />
                  <circle cx="12" cy="5" r="1" />
                  <circle cx="12" cy="19" r="1" />
                </svg>
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  const renderSearchResultRow = (result) => {
    const incoming = incomingByUserId.get(result.id) || null
    const outgoing = outgoingByUserId.get(result.id) || null
    const friend = friendsByUserId.get(result.id) || null
    const inviteBusy = busyId === result.id
    const incomingBusy = incoming ? busyId === incoming.id : false
    const outgoingBusy = outgoing ? busyId === outgoing.id : false
    const statusLabel = incoming
      ? 'Incoming request'
      : outgoing
        ? 'Pending request'
        : friend
          ? 'Already friends'
          : 'Find and add new people'

    return (
      <div
        key={result.id}
        className="group flex items-center gap-3 border-b border-[color:var(--app-border)]/70 px-5 py-4 transition hover:bg-white/[0.03]"
      >
        <EmptyInboxAvatar user={result} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.95rem] font-semibold text-[color:var(--app-text)]">{result.username}</p>
          <p className="mt-1 truncate text-sm text-[color:var(--app-muted)]">
            {result.email ? `${statusLabel} · ${result.email}` : statusLabel}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {incoming ? (
            <>
              <button
                type="button"
                onClick={() => void onAccept(incoming.id)}
                disabled={incomingBusy}
                className="rounded-lg border border-[color:var(--app-accent)]/35 bg-[color:var(--app-accent)]/20 px-3 py-2 text-xs font-semibold text-[color:var(--app-text)] transition hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent)]/28 disabled:opacity-60"
              >
                {incomingBusy ? '...' : 'Accept'}
              </button>
              <button
                type="button"
                onClick={() => void onRemove(incoming.id)}
                disabled={incomingBusy}
                className="rounded-lg border border-[color:var(--app-border)] px-3 py-2 text-xs font-semibold text-[color:var(--app-muted)] disabled:opacity-60"
              >
                Ignore
              </button>
            </>
          ) : outgoing ? (
            <>
              <span className="rounded-lg bg-[color:var(--app-surface-2)] px-3 py-2 text-xs font-semibold text-[color:var(--app-muted)]">
                Sent
              </span>
              <button
                type="button"
                onClick={() => void onRemove(outgoing.id)}
                disabled={outgoingBusy}
                className="rounded-lg border border-[color:var(--app-border)] px-3 py-2 text-xs font-semibold text-[color:var(--app-muted)] disabled:opacity-60"
              >
                {outgoingBusy ? '...' : 'Cancel'}
              </button>
            </>
          ) : friend ? (
            <>
              <span className="rounded-lg bg-[color:var(--app-surface-2)] px-3 py-2 text-xs font-semibold text-[color:var(--app-muted)]">
                Friend
              </span>
              <button
                type="button"
                onClick={() => void onOpenDm(result.username || '')}
                className="rounded-lg border border-[color:var(--app-border)] px-3 py-2 text-xs font-semibold text-[color:var(--app-muted)]"
              >
                Message
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void onInvite(result.id)}
                disabled={inviteBusy}
                className="rounded-lg border border-[color:var(--app-accent)]/35 bg-[color:var(--app-accent)]/20 px-3 py-2 text-xs font-semibold text-[color:var(--app-text)] transition hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent)]/28 disabled:opacity-60"
              >
                {inviteBusy ? '...' : 'Add Friend'}
              </button>
              <button
                type="button"
                onClick={() => void onOpenDm(result.username || '')}
                className="rounded-lg border border-[color:var(--app-border)] px-3 py-2 text-xs font-semibold text-[color:var(--app-muted)]"
              >
                Message
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  const listTitle =
    tab === 'online'
      ? `Online - ${filteredOnline.length}`
      : tab === 'all'
        ? `All - ${filteredAll.length}`
        : tab === 'pending'
          ? `Pending - ${filteredPending.length}`
          : tab === 'requests'
            ? `Friend Requests - ${filteredIncoming.length}`
            : 'Add Friend'

  const renderListBody = () => {
    if (loading && !isSearchTab) {
      return (
        <div className="p-5">
          <RequestStateCard title="Loading contacts" message="Preparing your friends list." variant="loading" />
        </div>
      )
    }

    if (isSearchTab) {
      if (searching) {
        return (
          <div className="p-5">
            <RequestStateCard title="Searching users" message="Looking up matching usernames." variant="loading" />
          </div>
        )
      }
      if (query.trim().length < 2) {
        return (
          <div className="p-5">
            <RequestStateCard
              title="Add a friend"
              message="Type at least 2 letters to search usernames."
            />
          </div>
        )
      }
      const visibleResults = searchResults
      if (visibleResults.length === 0) {
        return (
          <div className="p-5">
            <RequestStateCard title="No users found" message="Try another username search." />
          </div>
        )
      }
      return <div>{visibleResults.map(renderSearchResultRow)}</div>
    }

    const items =
      tab === 'online'
        ? filteredOnline
        : tab === 'pending'
          ? filteredPending
          : tab === 'requests'
            ? filteredIncoming
            : filteredAll
    if (items.length === 0) {
      return (
        <div className="p-5">
          <RequestStateCard
            title={
              tab === 'online'
                ? 'Nobody online'
                : tab === 'pending'
                  ? 'No pending requests'
                  : tab === 'requests'
                    ? 'No incoming friend requests'
                    : 'No friends found'
            }
            message={
              tab === 'online'
                ? 'Friends who are online will show here.'
                : tab === 'pending'
                  ? 'Incoming and outgoing requests will appear here.'
                  : tab === 'requests'
                    ? 'New incoming requests will appear here for quick Accept/Ignore.'
                  : 'Try a different search or open Add Friend.'
            }
          />
        </div>
      )
    }

    return <div>{items.map(renderRelationshipRow)}</div>
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-[color:var(--app-surface)]">
      <div className="border-b border-[color:var(--app-border)] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-2 flex items-center gap-2 border-r border-[color:var(--app-border)] pr-4 text-[0.95rem] font-semibold text-[color:var(--app-text)]">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
            <span>Friends</span>
          </div>
          {navItems.map(renderToolbarButton)}
          <button
            type="button"
            onClick={() => setTab('add')}
            className={
              tab === 'add'
                ? 'ml-2 rounded-lg border border-[color:var(--app-accent)]/45 bg-[color:var(--app-accent)]/20 px-4 py-2 text-sm font-semibold text-[color:var(--app-text)] shadow-[0_10px_24px_-16px_rgb(var(--app-accent-rgb)/0.55)]'
                : 'ml-2 rounded-lg border border-[color:var(--app-accent)]/30 bg-[color:var(--app-accent-soft)] px-4 py-2 text-sm font-semibold text-[color:var(--app-text)] transition hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent)]/24'
            }
          >
            Add Friend
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
        <section className="flex min-h-0 flex-1 flex-col border-b border-[color:var(--app-border)] xl:border-b-0 xl:border-r">
          <div className="border-b border-[color:var(--app-border)] px-5 py-3">
            <label className="relative block">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[color:var(--app-muted)]">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="6.5" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
              </span>
              <input
                value={isSearchTab ? query : listQuery}
                onChange={(event) => {
                  if (isSearchTab) {
                    setQuery(event.target.value)
                  } else {
                    setListQuery(event.target.value)
                  }
                }}
                placeholder={isSearchTab ? 'Search by username' : 'Search friends'}
                className="w-full rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-bg)] px-11 py-3 text-sm text-[color:var(--app-text)] outline-none placeholder:text-[color:var(--app-muted)] focus:border-[color:var(--app-text)]/30"
              />
            </label>
          </div>

          {feedback ? (
            <div className="border-b border-[color:var(--app-border)] px-5 py-3 text-sm text-[color:var(--app-muted)]">{feedback}</div>
          ) : null}
          {errorMessage ? (
            <div className="border-b border-[color:var(--app-border)] p-4">
              <RequestStateCard title="Friend activity" message={errorMessage} variant="error" />
            </div>
          ) : null}

          <div className="border-b border-[color:var(--app-border)] px-5 py-3 text-sm font-semibold text-[color:var(--app-text)]">
            {listTitle}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">{renderListBody()}</div>
        </section>

      </div>
    </div>
  )
}

export function MessageThread() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const currentUser = useAuthStore((s) => s.user)
  const openPreview = useUserPreviewStore((s) => s.openPreview)
  const channels = useChatStore((s) => s.channels)
  const activeChannelId = useChatStore((s) => s.activeChannelId)
  const setActiveChannelId = useChatStore((s) => s.setActiveChannelId)
  const allMessages = useChatStore((s) => s.messages)
  const markChannelRead = useChatStore((s) => s.markChannelRead)
  const channelDetails = useChatStore((s) => s.channelDetails)
  const sendMessage = useChatStore((s) => s.sendMessage)
  const reactToMessage = useChatStore((s) => s.reactToMessage)
  const unsendMessageForYou = useChatStore((s) => s.unsendMessageForYou)
  const unsendMessageForEveryone = useChatStore((s) => s.unsendMessageForEveryone)
  const loadMessages = useChatStore((s) => s.loadMessages)
  const loadOlderMessages = useChatStore((s) => s.loadOlderMessages)
  const loadChannelDetails = useChatStore((s) => s.loadChannelDetails)
  const updateGroupName = useChatStore((s) => s.updateGroupName)
  const addGroupMembers = useChatStore((s) => s.addGroupMembers)
  const cancelGroupInvite = useChatStore((s) => s.cancelGroupInvite)
  const kickGroupMember = useChatStore((s) => s.kickGroupMember)
  const setGroupMemberSendPermission = useChatStore((s) => s.setGroupMemberSendPermission)
  const leaveGroup = useChatStore((s) => s.leaveGroup)
  const searchMembers = useChatStore((s) => s.searchMembers)
  const searchResults = useChatStore((s) => s.searchResults)
  const isSearching = useChatStore((s) => s.isSearching)
  const sendCallInvite = useChatStore((s) => s.sendCallInvite)
  const sendVoicemailViaSocket = useChatStore((s) => s.sendVoicemailViaSocket)
  const openDmByUsername = useChatStore((s) => s.openDmByUsername)
  const isSending = useChatStore((s) => s.isSending)
  const isVoicemailSending = useChatStore((s) => s.isVoicemailSending)
  const isLoadingOlderMessages = useChatStore((s) => s.isLoadingOlderMessages)
  const messageCursors = useChatStore((s) => s.messageCursors)
  const socketConnected = useChatStore((s) => s.socketConnected)
  const error = useChatStore((s) => s.error)
  const errorMeta = useChatStore((s) => s.errorMeta)
  const clearError = useChatStore((s) => s.clearError)
  const [draft, setDraft] = useState('')
  const [pendingFile, setPendingFile] = useState(null)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [replyTarget, setReplyTarget] = useState(null)
  const [hoveredMessageId, setHoveredMessageId] = useState(null)
  const [groupNameState, setGroupNameState] = useState({ channelId: null, value: '' })
  const [memberQuery, setMemberQuery] = useState('')
  const [groupMessage, setGroupMessage] = useState('')
  const [showJumpToLatest, setShowJumpToLatest] = useState(false)
  const [emptyTab, setEmptyTab] = useState('online')
  const [emptyFriendships, setEmptyFriendships] = useState({ friends: [], incoming: [], outgoing: [] })
  const [emptyPresenceMap, setEmptyPresenceMap] = useState({})
  const [emptyLoading, setEmptyLoading] = useState(false)
  const [emptyListQuery, setEmptyListQuery] = useState('')
  const [emptySearchQuery, setEmptySearchQuery] = useState('')
  const [emptySearching, setEmptySearching] = useState(false)
  const [emptySearchResults, setEmptySearchResults] = useState([])
  const [emptyBusyId, setEmptyBusyId] = useState('')
  const [emptyErrorMeta, setEmptyErrorMeta] = useState(null)
  const [emptyFeedback, setEmptyFeedback] = useState('')
  const [activePeerOnline, setActivePeerOnline] = useState(false)
  const scrollViewportRef = useRef(null)
  const previousActiveChannelRef = useRef(null)
  const previousMessageCountRef = useRef(0)
  const olderLoadSnapshotRef = useRef(null)

  const activeChannel = useMemo(
    () => channels.find((channel) => channel.id === activeChannelId) ?? null,
    [channels, activeChannelId],
  )

  const hasActiveChat = Boolean(activeChannel)

  const messages = activeChannelId ? allMessages[activeChannelId] || [] : []
  const activeChannelDetails = activeChannelId ? channelDetails[activeChannelId] || null : null
  const hasOlderMessages = Boolean(activeChannelId && messageCursors[activeChannelId])
  const currentUserRoles = Array.isArray(currentUser?.roles) ? currentUser.roles : []
  const canModerateGroupMembers = currentUserRoles.includes('admin') || currentUserRoles.includes('subadmin')
  const title =
    activeChannel?.type === 'dm'
      ? activeChannel.peer?.username || activeChannel.name || 'Direct message'
      : activeChannel?.name || ''

  const liveKitRoomId = useMemo(() => {
    if (!activeChannel) return ''
    if (activeChannel.type === 'dm' && activeChannel.peer?.id && currentUser?.id) {
      return getConversationId(currentUser.id, activeChannel.peer.id)
    }
    return activeChannel.id
  }, [activeChannel, currentUser])

  /** DM list-д `peer` зарим үед хоосон үлдэж болно — members-аас нөгөө талын id авна. */
  const voicemailPeerId = useMemo(() => {
    if (!activeChannel || activeChannel.type !== 'dm') return null
    if (activeChannel.peer?.id) return activeChannel.peer.id
    const members = activeChannel.members || activeChannelDetails?.members || []
    const other = members.find((m) => m.id !== currentUser?.id)
    return other?.id ?? null
  }, [activeChannel, activeChannelDetails?.members, currentUser?.id])

  const activeGroupMembers = activeChannelDetails?.members || activeChannel?.members || []
  const activeMembership = activeGroupMembers.find((member) => member.id === currentUser?.id) || null
  const canSendInActiveChannel = activeChannel?.type !== 'group' || activeMembership?.canSendMessages !== false
  const activeGroupMemberIds = useMemo(
    () => new Set(activeGroupMembers.map((member) => member.id).filter(Boolean)),
    [activeGroupMembers],
  )
  const activePendingInviteUserIds = useMemo(
    () =>
      new Set(
        (activeChannelDetails?.pendingInvites || [])
          .map((invite) => invite?.user?.id)
          .filter(Boolean),
      ),
    [activeChannelDetails?.pendingInvites],
  )
  const groupMemberSearchResults = useMemo(
    () =>
      (searchResults || []).filter(
        (result) =>
          result?.id &&
          result.id !== currentUser?.id &&
          !activeGroupMemberIds.has(result.id) &&
          !activePendingInviteUserIds.has(result.id),
      ),
    [activeGroupMemberIds, activePendingInviteUserIds, currentUser?.id, searchResults],
  )

  useEffect(() => {
    setReplyTarget(null)
    setPendingFile(null)
    setMemberQuery('')
    setGroupMessage('')
    setGroupNameState({ channelId: null, value: '' })
    void searchMembers('')
  }, [activeChannelId, searchMembers])

  useEffect(() => {
    if (activeChannel?.type !== 'dm' || !voicemailPeerId) {
      setActivePeerOnline(false)
      return undefined
    }

    let cancelled = false

    const hydrateActivePeerPresence = async () => {
      try {
        const payload = await getUserPresence(voicemailPeerId)
        if (!cancelled) {
          setActivePeerOnline(Boolean(payload?.online))
        }
      } catch {
        if (!cancelled) {
          setActivePeerOnline(false)
        }
      }
    }

    void hydrateActivePeerPresence()
    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      void hydrateActivePeerPresence()
    }, 15000)

    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [activeChannel?.type, voicemailPeerId])

  async function startCall(mode) {
    if (!activeChannelId || liveKitRoomId === '') {
      navigate('/calls')
      return
    }
    const params = new URLSearchParams()
    params.set('mode', mode)
    params.set('room', liveKitRoomId)
    params.set('join', '1')
    params.set('ch', activeChannelId)
    const inviteUrl = `${window.location.origin}/calls?${params.toString()}`

    try {
      await navigator.clipboard.writeText(inviteUrl)
    } catch {
      // Non-fatal: clipboard may be blocked by browser policy.
    }

    void sendCallInvite({ channelId: activeChannelId, roomName: liveKitRoomId, mode })
    navigate(`/calls?${params.toString()}`)
  }

  const subtitle =
    activeChannel
      ? activeChannel.type === 'dm'
        ? activePeerOnline
          ? 'Active now'
          : 'Offline'
        : 'Group chat'
      : ''
  const isActiveSubtitle = Boolean(activeChannel?.type === 'dm' && activePeerOnline)

  async function fetchEmptyStatePayload() {
    if (!currentUser?.id) {
      return { friendships: { friends: [], incoming: [], outgoing: [] }, presenceMap: {} }
    }

    const payload = await listFriends()
    const nextFriendships = {
      friends: payload.friends || [],
      incoming: payload.incoming || [],
      outgoing: payload.outgoing || [],
    }
    const ids = Array.from(
      new Set(
        [
          ...nextFriendships.friends.map((item) => item.otherUserId),
          ...nextFriendships.incoming.map((item) => item.otherUserId),
          ...nextFriendships.outgoing.map((item) => item.otherUserId),
        ].filter(Boolean),
      ),
    )

    if (ids.length === 0) {
      return { friendships: nextFriendships, presenceMap: {} }
    }

    const entries = await Promise.all(
      ids.map(async (userId) => {
        try {
          const presence = await getUserPresence(userId)
          return [userId, Boolean(presence.online)]
        } catch {
          return [userId, false]
        }
      }),
    )

    return { friendships: nextFriendships, presenceMap: Object.fromEntries(entries) }
  }

  useEffect(() => {
    if (!currentUser?.id) return undefined
    if (activeChannel?.type === 'group' && activeChannelId) {
      loadChannelDetails(activeChannelId)
    }
  }, [activeChannel?.type, activeChannelId, currentUser?.id, loadChannelDetails])

  useEffect(() => {
    if (!currentUser?.id) return undefined
    if (!activeChannelId) return undefined

    const syncReadState = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      markChannelRead(activeChannelId)
    }

    syncReadState()

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', syncReadState)
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', syncReadState)
    }

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', syncReadState)
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', syncReadState)
      }
    }
  }, [activeChannelId, currentUser?.id, markChannelRead])

  useEffect(() => {
    if (!currentUser?.id) return undefined
    if (!activeChannelId) return undefined

    const syncMessages = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      void loadMessages(activeChannelId)
    }

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return
      syncMessages()
    }

    window.addEventListener('focus', syncMessages)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    const intervalId = window.setInterval(() => {
      if (socketConnected) return
      syncMessages()
    }, 3000)

    return () => {
      window.removeEventListener('focus', syncMessages)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
      window.clearInterval(intervalId)
    }
  }, [activeChannelId, currentUser?.id, loadMessages, socketConnected])

  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport || !activeChannelId) return

    const prevChannelId = previousActiveChannelRef.current
    const prevCount = previousMessageCountRef.current
    const currentCount = messages.length

    if (prevChannelId !== activeChannelId) {
      viewport.scrollTop = viewport.scrollHeight
      previousActiveChannelRef.current = activeChannelId
      previousMessageCountRef.current = currentCount
      setShowJumpToLatest(false)
      return
    }

    if (olderLoadSnapshotRef.current && !isLoadingOlderMessages) {
      const snapshot = olderLoadSnapshotRef.current
      olderLoadSnapshotRef.current = null
      viewport.scrollTop = viewport.scrollHeight - snapshot.previousScrollHeight + snapshot.previousScrollTop
      previousMessageCountRef.current = currentCount
      return
    }

    if (currentCount > prevCount) {
      const distanceFromBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
      if (distanceFromBottom < 120) {
        viewport.scrollTop = viewport.scrollHeight
        setShowJumpToLatest(false)
      }
    }

    previousMessageCountRef.current = currentCount
  }, [activeChannelId, isLoadingOlderMessages, messages.length])

  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport || !activeChannelId) return

    const handleScroll = () => {
      const distanceFromBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
      setShowJumpToLatest(distanceFromBottom > 200)
    }

    viewport.addEventListener('scroll', handleScroll)
    handleScroll()
    return () => viewport.removeEventListener('scroll', handleScroll)
  }, [activeChannelId])

  useEffect(() => {
    const trimmed = memberQuery.trim()
    if (activeChannel?.type !== 'group' || trimmed.length < 2) {
      void searchMembers('')
      return undefined
    }

    const timeoutId = window.setTimeout(() => {
      void searchMembers(trimmed)
    }, 220)

    return () => window.clearTimeout(timeoutId)
  }, [activeChannel?.type, memberQuery, searchMembers])

  useEffect(() => {
    if (!currentUser?.id) {
      setEmptyFriendships({ friends: [], incoming: [], outgoing: [] })
      setEmptyPresenceMap({})
      setEmptyLoading(false)
      return undefined
    }
    if (hasActiveChat) return undefined

    let cancelled = false

    async function hydrateEmptyState() {
      setEmptyLoading(true)
      setEmptyErrorMeta(null)
      try {
        const payload = await fetchEmptyStatePayload()
        if (cancelled) return
        setEmptyFriendships(payload.friendships)
        setEmptyPresenceMap(payload.presenceMap)
      } catch (error) {
        if (!cancelled) {
          setEmptyErrorMeta(normalizeAppError(error, 'Could not load friendships'))
        }
      } finally {
        if (!cancelled) setEmptyLoading(false)
      }
    }

    void hydrateEmptyState()

    return () => {
      cancelled = true
    }
  }, [currentUser?.id, hasActiveChat])

  useEffect(() => {
    if (!currentUser?.id) return undefined
    if (hasActiveChat) return undefined

    const refresh = () => {
      void fetchEmptyStatePayload()
        .then((payload) => {
          setEmptyFriendships(payload.friendships)
          setEmptyPresenceMap(payload.presenceMap)
        })
        .catch((error) => {
          setEmptyErrorMeta(normalizeAppError(error, 'Could not load friendships'))
        })
    }

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return
      refresh()
    }

    window.addEventListener(CHAT_REFRESH_FRIENDSHIPS_EVENT, refresh)
    window.addEventListener('focus', refresh)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    const intervalId = window.setInterval(() => {
      if (socketConnected) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      refresh()
    }, 4000)

    return () => {
      window.removeEventListener(CHAT_REFRESH_FRIENDSHIPS_EVENT, refresh)
      window.removeEventListener('focus', refresh)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
      window.clearInterval(intervalId)
    }
  }, [currentUser?.id, hasActiveChat, socketConnected])

  useEffect(() => {
    if (hasActiveChat || emptyTab !== 'add') return undefined

    const trimmed = emptySearchQuery.trim()
    if (trimmed.length < 2) {
      setEmptySearchResults([])
      setEmptySearching(false)
      return undefined
    }

    const timeoutId = window.setTimeout(async () => {
      setEmptySearching(true)
      try {
        const payload = await searchUsers(trimmed)
        setEmptySearchResults(payload.users || [])
      } catch (error) {
        setEmptyErrorMeta(normalizeAppError(error, 'User search failed'))
        setEmptySearchResults([])
      } finally {
        setEmptySearching(false)
      }
    }, 220)

    return () => window.clearTimeout(timeoutId)
  }, [emptySearchQuery, emptyTab, hasActiveChat])

  async function handleEmptyInvite(userId) {
    setEmptyBusyId(userId)
    setEmptyFeedback('')
    setEmptyErrorMeta(null)
    try {
      await requestFriendInvite(userId)
      const payload = await fetchEmptyStatePayload()
      setEmptyFriendships(payload.friendships)
      setEmptyPresenceMap(payload.presenceMap)
      setEmptyFeedback('Friend request sent.')
    } catch (error) {
      setEmptyErrorMeta(normalizeAppError(error, 'Could not send friend request'))
    } finally {
      setEmptyBusyId('')
    }
  }

  async function handleEmptyAccept(friendshipId) {
    setEmptyBusyId(friendshipId)
    setEmptyFeedback('')
    setEmptyErrorMeta(null)
    try {
      await acceptFriendInvite(friendshipId)
      const payload = await fetchEmptyStatePayload()
      setEmptyFriendships(payload.friendships)
      setEmptyPresenceMap(payload.presenceMap)
      setEmptyFeedback('Friend request accepted.')
    } catch (error) {
      setEmptyErrorMeta(normalizeAppError(error, 'Could not accept friend request'))
    } finally {
      setEmptyBusyId('')
    }
  }

  async function handleEmptyRemove(friendshipId) {
    setEmptyBusyId(friendshipId)
    setEmptyFeedback('')
    setEmptyErrorMeta(null)
    try {
      await removeFriendship(friendshipId)
      const payload = await fetchEmptyStatePayload()
      setEmptyFriendships(payload.friendships)
      setEmptyPresenceMap(payload.presenceMap)
      setEmptyFeedback('Friend list updated.')
    } catch (error) {
      setEmptyErrorMeta(normalizeAppError(error, 'Could not update friendship'))
    } finally {
      setEmptyBusyId('')
    }
  }

  async function handleEmptyOpenDm(username) {
    if (!username) return
    const ok = await openDmByUsername(username)
    if (ok) navigate('/chat')
  }

  function handleOpenProfilePreview(user, item, trigger = null) {
    const userId = user?.id || item?.otherUserId
    if (!userId) return

    openPreview({
      userId,
      snapshot: {
        id: userId,
        username: user?.username || user?.email || 'Member',
        email: user?.email || '',
        profileImageUrl: user?.profileImageUrl || null,
        friendship: item?.id
          ? {
              id: item.id,
              status: item.status,
              direction: item.direction || (item.bucket === 'outgoing' ? 'outgoing' : 'incoming'),
            }
          : null,
      },
      anchorRect: getPreviewAnchorRect(trigger?.currentTarget || trigger),
    })
  }

  const groupNameDraft = groupNameState.channelId === activeChannelId ? groupNameState.value : ''
  const groupNameInputValue = groupNameDraft || activeChannel?.name || ''

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[color:var(--app-bg)]">
      {hasActiveChat ? <BackgroundLayer /> : null}
      {hasActiveChat ? <div className="hud-reticle pointer-events-none absolute inset-0 z-[1]" /> : null}
      {hasActiveChat ? <div className="hud-ambient-orbs pointer-events-none absolute inset-0 z-[1]" /> : null}

      {hasActiveChat ? (
        <header className="neon-surface-sweep hud-panel hud-frame relative z-10 border-b border-[color:var(--app-border)] bg-[color:var(--app-surface)]/92 px-3 py-3 backdrop-blur-xl sm:px-5 sm:py-4">
        <div className="pointer-events-none absolute inset-x-3 top-3 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.22),rgba(255,255,255,0.08),transparent)] sm:inset-x-5" />
        <div className="hud-scanlines pointer-events-none absolute inset-0 opacity-25" />
        <div className="flex items-start justify-between gap-3 sm:items-center sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => void setActiveChannelId(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.03))] text-[color:var(--app-text)] md:hidden"
                aria-label="Back to chats"
                title="Back to chats"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] text-sm font-bold text-[color:var(--app-text)] sm:h-10 sm:w-10">
                {title.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-extrabold uppercase tracking-[0.14em] text-[color:var(--app-text)] sm:text-sm sm:tracking-[0.16em]">
                  {title}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 sm:gap-3">
                  <span
                    className={clsx(
                      'h-2 w-2 rounded-full',
                      isActiveSubtitle
                        ? 'hud-status-node bg-[color:var(--app-online)] shadow-[0_0_14px_rgb(var(--app-online-rgb)/0.45)]'
                        : 'bg-white shadow-[0_0_14px_rgb(255_255_255/0.18)]',
                    )}
                  />
                  <span className={clsx('text-[0.7rem] sm:text-xs', isActiveSubtitle ? 'text-[color:var(--app-online)]' : 'text-white')}>
                    {subtitle}
                  </span>
                  {draft.trim() && <TypingWaveHeader />}
                </div>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void startCall('audio')}
              aria-label="Audio call"
              className="call-orbit holo-button flex h-9 w-9 items-center justify-center rounded-2xl border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.03))] text-[color:var(--app-text)] transition-colors hover:text-[color:var(--app-online)] sm:h-11 sm:w-11"
              title="Audio call"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.63 2.61a2 2 0 0 1-.45 2.11L8 9.91a16 16 0 0 0 6.09 6.09l1.47-1.29a2 2 0 0 1 2.11-.45c.83.3 1.71.51 2.61.63A2 2 0 0 1 22 16.92z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => void startCall('video')}
              aria-label="Video call"
              className="call-orbit holo-button flex h-9 w-9 items-center justify-center rounded-2xl border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.03))] text-[color:var(--app-text)] transition-colors hover:text-[color:var(--app-online)] sm:h-11 sm:w-11"
              title="Video call"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="6" width="14" height="12" rx="3" />
                <path d="m16 10 5-3v10l-5-3" />
              </svg>
            </button>
          </div>
        </div>
        <MotionDiv
          className="header-beam mt-4 h-[1px] w-full origin-left rounded-full bg-[linear-gradient(90deg,rgba(255,255,255,0.36),rgba(255,255,255,0.12),transparent)]"
          animate={{ scaleX: [0.74, 1, 0.84], opacity: [0.75, 1, 0.8] }}
          transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
        />
        {activeChannel?.type === 'group' && (
          <div className="mt-4 rounded-[1.4rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface)]/60 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={groupNameInputValue}
                onChange={(event) => setGroupNameState({ channelId: activeChannelId, value: event.target.value })}
                placeholder="Rename group"
                className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-[#10182b] px-4 py-3 text-sm text-[color:var(--app-text)] outline-none placeholder:text-slate-500 focus:border-[color:var(--app-accent)]/30 sm:min-w-[12rem]"
              />
              <button
                type="button"
                onClick={async () => {
                  const name = groupNameDraft.trim()
                  if (!name || !activeChannelId) return
                  const result = await updateGroupName(activeChannelId, name)
                  if (result.ok) {
                    setGroupNameState({ channelId: activeChannelId, value: name })
                  }
                  setGroupMessage(result.ok ? 'Group renamed.' : result.error || 'Rename failed')
                }}
                className="rounded-2xl border border-[color:var(--app-accent)]/18 bg-[color:var(--app-accent)]/10 px-4 py-3 text-[0.66rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-text)]"
              >
                Rename
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!activeChannelId) return
                  const result = await leaveGroup(activeChannelId)
                  setGroupMessage(result.ok ? 'You left the group.' : result.error || 'Leave failed')
                }}
                className="rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-4 py-3 text-[0.66rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]"
              >
                Leave
              </button>
            </div>
            <div className="relative mt-3">
              <input
                value={memberQuery}
                onChange={(event) => setMemberQuery(event.target.value)}
                placeholder="Search members to add"
                className="w-full rounded-2xl border border-white/10 bg-[#10182b] px-4 py-3 text-sm text-[color:var(--app-text)] outline-none placeholder:text-slate-500 focus:border-[color:var(--app-accent)]/30"
              />
              {memberQuery.trim().length >= 2 && groupMemberSearchResults.length > 0 && (
                <div className="absolute left-0 right-0 top-[calc(100%+0.45rem)] z-20 overflow-hidden rounded-3xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] shadow-[0_28px_64px_-28px_rgba(0,0,0,0.45)] backdrop-blur-2xl">
                  {groupMemberSearchResults.map((result) => (
                    <button
                      key={result.id}
                      type="button"
                      onClick={async () => {
                        if (!activeChannelId) return
                        const response = await addGroupMembers(activeChannelId, [result.id])
                        setGroupMessage(
                          response.ok ? `${result.username} invited.` : response.error || 'Invite member failed',
                        )
                        if (response.ok) setMemberQuery('')
                      }}
                      className="flex w-full items-center justify-between border-b border-[color:var(--app-border)] px-4 py-3 text-left last:border-b-0 hover:bg-[color:var(--app-surface-2)]"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-[color:var(--app-text)]">{result.username}</span>
                        <span className="block truncate text-[0.68rem] text-slate-500">{result.email}</span>
                      </span>
                      <span className="text-[0.6rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-accent)]">
                        Invite
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {activeGroupMembers.map((member) => (
                <div key={member.id} className="flex items-center gap-2 rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-3 py-1.5 text-[0.68rem] text-[color:var(--app-text)]">
                  <span>{member.username || member.email}</span>
                  {member.canSendMessages === false ? (
                    <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-[0.56rem] font-semibold uppercase tracking-[0.12em] text-amber-200">
                      Read only
                    </span>
                  ) : null}
                  {canModerateGroupMembers && member.id !== currentUser?.id ? (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!activeChannelId) return
                        const nextCanSend = member.canSendMessages === false
                        const result = await setGroupMemberSendPermission(activeChannelId, member.id, nextCanSend)
                        setGroupMessage(
                          result.ok
                            ? `${member.username || 'Member'} ${nextCanSend ? 'can chat again.' : 'is now read only.'}`
                            : result.error || 'Permission update failed',
                        )
                      }}
                      className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2 py-0.5 text-[0.56rem] font-semibold uppercase tracking-[0.12em] text-[color:var(--app-muted)] transition-colors hover:border-sky-400/35 hover:text-sky-200"
                    >
                      {member.canSendMessages === false ? 'Allow chat' : 'Read only'}
                    </button>
                  ) : null}
                  {member.id !== currentUser?.id && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!activeChannelId) return
                        const result = await kickGroupMember(activeChannelId, member.id)
                        setGroupMessage(result.ok ? `${member.username || 'Member'} removed.` : result.error || 'Remove failed')
                      }}
                      title="Remove member"
                      aria-label="Remove member"
                      className="flex h-5 w-5 items-center justify-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[0.82rem] font-semibold leading-none text-[color:var(--app-muted)] transition-colors hover:border-rose-400/35 hover:text-rose-300"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
            {activeChannelDetails?.pendingInvites?.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {activeChannelDetails.pendingInvites.map((invite) => (
                  <div
                    key={invite.id}
                    className="flex items-center gap-2 rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-3 py-1.5 text-[0.68rem] text-[color:var(--app-text)]"
                  >
                    <span>{invite.user?.username || invite.user?.email || 'Pending invite'}</span>
                    <span className="text-[0.58rem] uppercase tracking-[0.14em] text-[color:var(--app-muted)]">Pending</span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!activeChannelId) return
                        const result = await cancelGroupInvite(invite.id, activeChannelId)
                        setGroupMessage(
                          result.ok
                            ? `${invite.user?.username || 'Invite'} cancelled.`
                            : result.error || 'Cancel invite failed',
                        )
                      }}
                      className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2 py-0.5 text-[0.58rem] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            )}
            {(groupMessage || (memberQuery.trim().length >= 2 && isSearching)) && (
              <p className="mt-3 text-xs text-slate-300">
                {groupMessage || 'Searching members...'}
              </p>
            )}
          </div>
        )}
      </header>
      ) : null}

      <div
        ref={scrollViewportRef}
        className={
          hasActiveChat
            ? 'hidden-scrollbar relative z-10 min-h-0 flex-1 overflow-y-auto px-3 py-4'
            : 'relative z-10 min-h-0 flex-1 overflow-hidden'
        }
      >
        {hasActiveChat ? (
          <>
            <div className="pointer-events-none sticky top-0 z-10 mb-4 h-0" />
            {error && (
              <div className="mb-4">
                <RequestStateCard
                  title={t('errorFriendly.title')}
                  message={friendlyErrorMessage(t, errorMeta || { message: error })}
                  variant="error"
                  actionLabel={t('errorFriendly.retry')}
                  onAction={() => {
                    clearError()
                    if (activeChannelId) void loadChannelDetails(activeChannelId)
                  }}
                />
              </div>
            )}
            {activeChannel && hasOlderMessages && (
              <div className="mb-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    const viewport = scrollViewportRef.current
                    if (viewport) {
                      olderLoadSnapshotRef.current = {
                        previousScrollHeight: viewport.scrollHeight,
                        previousScrollTop: viewport.scrollTop,
                      }
                    }
                    loadOlderMessages(activeChannelId)
                  }}
                  disabled={isLoadingOlderMessages}
                  className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-4 py-2 text-[0.62rem] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)] hover:border-[color:var(--app-accent)]/18 disabled:opacity-60"
                >
                  {isLoadingOlderMessages ? 'Loading...' : 'Load older messages'}
                </button>
              </div>
            )}
            {activeChannel && messages.length === 0 && (
              <div className="mx-auto mt-10 max-w-md">
                <RequestStateCard
                  title="No messages yet"
                  message="Start the conversation. New messages will appear here in real time."
                />
              </div>
            )}
            <div className="space-y-0.5">
              <AnimatePresence initial={false}>
                {messages.map((message, index) => (
                  <MessageBubble
                    key={message.id}
                    message={message}
                    isOwn={message.userId === currentUser?.id}
                    stackedWithPrevious={shouldStackMessage(messages[index - 1], message)}
                    stackedWithNext={shouldStackMessage(message, messages[index + 1])}
                    hovered={hoveredMessageId === message.id}
                    onHoverStart={() => setHoveredMessageId(message.id)}
                    onHoverEnd={() => setHoveredMessageId((current) => (current === message.id ? null : current))}
                    currentUserId={currentUser?.id}
                    onReact={(emoji) => reactToMessage(message.channelId, message.id, emoji)}
                    onReply={() =>
                      setReplyTarget({
                        id: message.id,
                        userName: message.userName || message.user?.username || message.user?.email || 'Unknown',
                        preview: getReplyPreviewText(message),
                      })}
                    onUnsendForYou={() => unsendMessageForYou(message.channelId, message.id)}
                    onUnsendForEveryone={() => unsendMessageForEveryone(message.channelId, message.id)}
                  />
                ))}
              </AnimatePresence>
            </div>
            {showJumpToLatest && (
              <div className="sticky bottom-4 z-20 mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const viewport = scrollViewportRef.current
                    if (!viewport) return
                    viewport.scrollTo({ top: viewport.scrollHeight, behavior: 'smooth' })
                    setShowJumpToLatest(false)
                  }}
                  className="rounded-full border border-[color:var(--app-accent)]/24 bg-[color:var(--app-surface)] px-4 py-2 text-[0.64rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-text)] shadow-[0_18px_36px_-24px_rgba(0,0,0,0.4)]"
                >
                  Jump to latest
                </button>
              </div>
            )}
          </>
        ) : (
          <EmptyInboxPanel
            tab={emptyTab}
            setTab={setEmptyTab}
            friendships={emptyFriendships}
            presenceMap={emptyPresenceMap}
            loading={emptyLoading}
            searching={emptySearching}
            query={emptySearchQuery}
            setQuery={setEmptySearchQuery}
            listQuery={emptyListQuery}
            setListQuery={setEmptyListQuery}
            results={emptySearchResults}
            busyId={emptyBusyId}
            feedback={emptyFeedback}
            errorMessage={emptyErrorMeta ? friendlyErrorMessage(t, emptyErrorMeta) : ''}
            currentUserId={currentUser?.id}
            onInvite={handleEmptyInvite}
            onAccept={handleEmptyAccept}
            onRemove={handleEmptyRemove}
            onOpenDm={handleEmptyOpenDm}
            onOpenProfilePreview={handleOpenProfilePreview}
          />
        )}
      </div>

      {hasActiveChat ? (
        <ChatInputBar
        activeChannelId={activeChannelId}
        draft={draft}
        setDraft={setDraft}
        pendingFile={pendingFile}
        setPendingFile={setPendingFile}
        emojiOpen={emojiOpen}
        setEmojiOpen={setEmojiOpen}
        replyTarget={replyTarget}
        onClearReply={() => setReplyTarget(null)}
        isSending={isSending}
        isVoicemailSending={isVoicemailSending}
        error={error}
        sendLocked={!canSendInActiveChannel}
        canSendVoicemail={Boolean(activeChannel?.type === 'dm' && voicemailPeerId)}
        onSendVoicemail={async (blob, mimeType, durationSeconds) => {
          if (!activeChannelId || !voicemailPeerId) {
            return { ok: false, error: 'No active DM channel' }
          }
          return await sendVoicemailViaSocket({
            channelId: activeChannelId,
            toUserId: voicemailPeerId,
            blob,
            mimeType,
            durationSeconds,
          })
        }}
        onSubmit={async (event) => {
          event.preventDefault()
          if (!activeChannelId) return
          const ok = await sendMessage(activeChannelId, draft, pendingFile, replyTarget?.id || null)
          if (ok) {
            if (activeChannel?.type === 'dm') {
              window.dispatchEvent(
                new CustomEvent(MESSAGE_REQUEST_PROMOTED_EVENT, {
                  detail: { channelId: activeChannelId },
                }),
              )
            }
            setDraft('')
            setPendingFile(null)
            setEmojiOpen(false)
            setReplyTarget(null)
          }
        }}
        />
      ) : null}
    </div>
  )
}
