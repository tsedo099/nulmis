import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RequestStateCard } from '../components/feedback/RequestStateCard'
import {
  acceptFriendInvite,
  blockFriendship,
  getUserPresence,
  listFriends,
  removeFriendship,
  requestFriendInvite,
  searchUsers,
  sendVoicemail,
} from '../lib/chatApi'
import { normalizeAppError } from '../lib/apiClient'
import { friendlyErrorMessage, useTranslation } from '../lib/i18n'
import { useAuthStore } from '../stores/authStore'
import { CHAT_REFRESH_FRIENDSHIPS_EVENT, useChatStore } from '../stores/chatStore'

function FriendCard({ title, subtitle, subtitleClassName = 'text-slate-400', actions, children, avatarUrl = null }) {
  const initial = (title || '?').trim().slice(0, 1).toUpperCase()

  return (
    <div className="rounded-[1.4rem] border border-white/10 bg-white/[0.04] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/10 bg-white/[0.06] text-sm font-semibold uppercase text-[color:var(--app-text)]">
            {avatarUrl ? (
              <img src={avatarUrl} alt={title} className="h-full w-full object-cover" />
            ) : (
              initial
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[color:var(--app-text)]">{title}</p>
            {subtitle && <p className={`mt-1 truncate text-xs ${subtitleClassName}`}>{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  )
}

function getFriendDisplayName(item) {
  return item.otherUser?.username || 'Unknown'
}

function getFriendSubtitle(item, fallback) {
  return item.otherUser?.email || fallback
}

export function FriendsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const openDmByUsername = useChatStore((s) => s.openDmByUsername)
  const socketConnected = useChatStore((s) => s.socketConnected)
  const hasPermission = useAuthStore((s) => s.hasPermission)
  const isLoadingPermissions = useAuthStore((s) => s.isLoadingPermissions)
  const [friendships, setFriendships] = useState({ friends: [], incoming: [], outgoing: [] })
  const [presenceMap, setPresenceMap] = useState({})
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(true)
  const [searching, setSearching] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [errorMeta, setErrorMeta] = useState(null)
  const [message, setMessage] = useState('')
  const [voicemailBusyId, setVoicemailBusyId] = useState('')

  const relationshipByUserId = useMemo(
    () => ({
      friends: new Map(friendships.friends.map((item) => [item.otherUserId, item])),
      incoming: new Map(friendships.incoming.map((item) => [item.otherUserId, item])),
      outgoing: new Map(friendships.outgoing.map((item) => [item.otherUserId, item])),
    }),
    [friendships.friends, friendships.incoming, friendships.outgoing],
  )
  const canSendVoicemail = hasPermission('create', 'Voicemail') || hasPermission('send', 'Voicemail')

  async function hydrate() {
    if (!user?.id) {
      setFriendships({ friends: [], incoming: [], outgoing: [] })
      setPresenceMap({})
      setLoading(false)
      return
    }

    setLoading(true)
    setErrorMeta(null)
    try {
      const payload = await listFriends()
      setFriendships({
        friends: payload.friends || [],
        incoming: payload.incoming || [],
        outgoing: payload.outgoing || [],
      })
    } catch (error) {
      setErrorMeta(normalizeAppError(error, 'Could not load friendships'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!user?.id) return undefined
    void hydrate()
  }, [user?.id])

  useEffect(() => {
    if (!user?.id) return undefined

    const refresh = () => {
      void hydrate()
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
  }, [socketConnected, user?.id])

  useEffect(() => {
    const allUserIds = Array.from(
      new Set([
        ...friendships.friends.map((item) => item.otherUserId),
        ...friendships.incoming.map((item) => item.otherUserId),
        ...friendships.outgoing.map((item) => item.otherUserId),
      ].filter(Boolean)),
    )

    if (allUserIds.length === 0) {
      setPresenceMap({})
      return
    }

    let cancelled = false
    void Promise.all(
      allUserIds.map(async (userId) => {
        try {
          const payload = await getUserPresence(userId)
          return [userId, Boolean(payload.online)]
        } catch {
          return [userId, false]
        }
      }),
    ).then((entries) => {
      if (!cancelled) setPresenceMap(Object.fromEntries(entries))
    })

    return () => {
      cancelled = true
    }
  }, [friendships])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setResults([])
      return
    }

    const timeoutId = window.setTimeout(async () => {
      setSearching(true)
      try {
        const payload = await searchUsers(trimmed)
        setResults(payload.users || [])
      } catch (error) {
        setErrorMeta(normalizeAppError(error, 'User search failed'))
        setResults([])
      } finally {
        setSearching(false)
      }
    }, 250)

    return () => window.clearTimeout(timeoutId)
  }, [query])

  async function handleOpenDm(username) {
    const channel = await openDmByUsername(username)
    if (channel) navigate('/chat')
  }

  async function handleInvite(userId) {
    setBusyId(userId)
    setErrorMeta(null)
    try {
      await requestFriendInvite(userId)
      setMessage('Friend request sent.')
      await hydrate()
    } catch (error) {
      setErrorMeta(normalizeAppError(error, 'Could not send friend request'))
    } finally {
      setBusyId('')
    }
  }

  async function handleAccept(friendshipId) {
    setBusyId(friendshipId)
    setErrorMeta(null)
    try {
      await acceptFriendInvite(friendshipId)
      setMessage('Friend request accepted.')
      await hydrate()
    } catch (error) {
      setErrorMeta(normalizeAppError(error, 'Could not accept friend request'))
    } finally {
      setBusyId('')
    }
  }

  async function handleRemove(friendshipId) {
    setBusyId(friendshipId)
    setErrorMeta(null)
    try {
      await removeFriendship(friendshipId)
      setMessage('Friend removed.')
      await hydrate()
    } catch (error) {
      setErrorMeta(normalizeAppError(error, 'Could not remove friendship'))
    } finally {
      setBusyId('')
    }
  }

  async function handleBlock(friendshipId) {
    setBusyId(friendshipId)
    setErrorMeta(null)
    try {
      await blockFriendship(friendshipId)
      setMessage('Friend blocked.')
      await hydrate()
    } catch (error) {
      setErrorMeta(normalizeAppError(error, 'Could not block friendship'))
    } finally {
      setBusyId('')
    }
  }

  async function handleVoicemail(targetUserId, file) {
    if (!file) return
    setVoicemailBusyId(targetUserId)
    setErrorMeta(null)
    try {
      await sendVoicemail({ toUserId: targetUserId, file })
      setMessage('Voicemail sent.')
    } catch (error) {
      setErrorMeta(normalizeAppError(error, 'Voicemail upload failed'))
    } finally {
      setVoicemailBusyId('')
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
      <div className="rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-4">
        <h1 className="text-lg font-semibold">Friends</h1>
        <p className="mt-1 text-sm text-[color:var(--app-muted)]">
          Dedicated friend management UI for invite, accept, remove, block, open DM, and voicemail send.
        </p>
      </div>

      {errorMeta && (
        <RequestStateCard
          title={t('errorFriendly.title')}
          message={friendlyErrorMessage(t, errorMeta)}
          variant="error"
          actionLabel={t('errorFriendly.retry')}
          onAction={() => void hydrate()}
        />
      )}
      {message && <RequestStateCard title="Update" message={message} />}
      {isLoadingPermissions && <RequestStateCard title="Loading permissions" variant="loading" />}

      <div className="rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-4">
        <label className="block text-xs font-medium text-[color:var(--app-muted)]">
          Search users
          <input
            value={query}
            onChange={(event) => {
              setMessage('')
              setQuery(event.target.value)
            }}
            placeholder="Search by username"
            className="mt-2 w-full rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-bg)] px-4 py-3 text-sm outline-none focus:border-[color:var(--app-accent)]"
          />
        </label>
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {searching && <RequestStateCard title="Searching users" message="Looking up matching accounts." variant="loading" />}
          {!searching &&
            results.map((result) => {
              const incoming = relationshipByUserId.incoming.get(result.id) || null
              const outgoing = relationshipByUserId.outgoing.get(result.id) || null
              const friend = relationshipByUserId.friends.get(result.id) || null
              const inviteBusy = busyId === result.id
              const incomingBusy = incoming ? busyId === incoming.id : false
              const outgoingBusy = outgoing ? busyId === outgoing.id : false

              return (
                <FriendCard
                  key={result.id}
                  title={result.username}
                  avatarUrl={result.profileImageUrl || null}
                  subtitle={
                    result.email ||
                    (incoming
                      ? 'Incoming request'
                      : outgoing
                        ? 'Pending request'
                        : friend
                          ? 'Already friend'
                          : 'Discover and connect')
                  }
                  actions={
                    incoming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAccept(incoming.id)}
                          disabled={incomingBusy}
                          className="rounded-full border border-[color:var(--app-accent)]/18 bg-[color:var(--app-accent)]/10 px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-text)] disabled:opacity-60"
                        >
                          {incomingBusy ? '...' : 'Accept'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemove(incoming.id)}
                          disabled={incomingBusy}
                          className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)] disabled:opacity-60"
                        >
                          Ignore
                        </button>
                      </>
                    ) : outgoing ? (
                      <>
                        <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-slate-500">
                          Sent
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemove(outgoing.id)}
                          disabled={outgoingBusy}
                          className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)] disabled:opacity-60"
                        >
                          {outgoingBusy ? '...' : 'Cancel'}
                        </button>
                      </>
                    ) : friend ? (
                      <>
                        <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-slate-500">
                          Friend
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleOpenDm(result.username || '')}
                          className="rounded-full border border-[color:var(--app-accent)]/18 bg-[color:var(--app-accent)]/10 px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-text)]"
                        >
                          Message
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleInvite(result.id)}
                        disabled={inviteBusy}
                        className="rounded-full border border-[color:var(--app-accent)]/18 bg-[color:var(--app-accent)]/10 px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-text)] disabled:opacity-60"
                      >
                        {inviteBusy ? '...' : 'Invite'}
                      </button>
                    )
                  }
                />
              )
            })}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-3">
        <section className="rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-4">
          <h2 className="text-sm font-semibold">Incoming</h2>
          <div className="mt-3 space-y-3">
            {loading && <RequestStateCard title="Loading incoming requests" variant="loading" />}
            {!loading && friendships.incoming.length === 0 && <RequestStateCard title="No incoming requests" />}
            {friendships.incoming.map((item) => (
              <FriendCard
                key={item.id}
                title={getFriendDisplayName(item)}
                avatarUrl={item.otherUser?.profileImageUrl || null}
                subtitle={getFriendSubtitle(item, 'Incoming request')}
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => handleAccept(item.id)}
                      disabled={busyId === item.id}
                      className="rounded-full border border-[color:var(--app-accent)]/18 bg-[color:var(--app-accent)]/10 px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-text)] disabled:opacity-60"
                    >
                      {busyId === item.id ? '...' : 'Accept'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBlock(item.id)}
                      disabled={busyId === item.id}
                      className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)] disabled:opacity-60"
                    >
                      Block
                    </button>
                  </>
                }
              />
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-4">
          <h2 className="text-sm font-semibold">Outgoing</h2>
          <div className="mt-3 space-y-3">
            {loading && <RequestStateCard title="Loading outgoing requests" variant="loading" />}
            {!loading && friendships.outgoing.length === 0 && <RequestStateCard title="No outgoing requests" />}
            {friendships.outgoing.map((item) => (
              <FriendCard
                key={item.id}
                title={getFriendDisplayName(item)}
                avatarUrl={item.otherUser?.profileImageUrl || null}
                subtitle={getFriendSubtitle(item, 'Pending request')}
                actions={
                  <button
                    type="button"
                    onClick={() => handleRemove(item.id)}
                    disabled={busyId === item.id}
                    className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-slate-200 disabled:opacity-60"
                  >
                    {busyId === item.id ? '...' : 'Cancel'}
                  </button>
                }
              />
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-4">
          <h2 className="text-sm font-semibold">Friends</h2>
          <div className="mt-3 space-y-3">
            {loading && <RequestStateCard title="Loading friends" variant="loading" />}
            {!loading && friendships.friends.length === 0 && <RequestStateCard title="No friends yet" />}
            {friendships.friends.map((item) => (
              <FriendCard
                key={item.id}
                title={getFriendDisplayName(item)}
                avatarUrl={item.otherUser?.profileImageUrl || null}
                subtitle={presenceMap[item.otherUserId] ? 'Online' : 'Offline'}
                subtitleClassName={
                  presenceMap[item.otherUserId]
                    ? 'text-[color:var(--app-online)]'
                    : 'text-[color:var(--app-status-inactive)]'
                }
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => void handleOpenDm(getFriendDisplayName(item))}
                      className="rounded-full border border-[color:var(--app-accent)]/18 bg-[color:var(--app-accent)]/10 px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-text)]"
                    >
                      Open DM
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(item.id)}
                      disabled={busyId === item.id}
                      title="Remove friend"
                      aria-label="Remove friend"
                      className="flex h-[2rem] w-[2rem] items-center justify-center rounded-full border border-white/10 bg-white/[0.05] text-[1rem] font-semibold leading-none text-slate-200 transition-colors hover:border-rose-400/35 hover:text-rose-300 disabled:opacity-60"
                    >
                      Ã—
                    </button>
                  </>
                }
              >
                <div className="mt-3 border-t border-white/10 pt-3">
                  {canSendVoicemail ? (
                    <>
                      <label className="block text-[0.68rem] font-medium uppercase tracking-[0.16em] text-slate-400">
                        Send voicemail
                        <input
                          type="file"
                          accept="audio/*"
                          disabled={voicemailBusyId === item.otherUserId}
                          onChange={(event) => {
                            const file = event.target.files?.[0]
                            void handleVoicemail(item.otherUserId, file)
                            event.target.value = ''
                          }}
                          className="mt-2 block w-full text-xs text-[color:var(--app-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-[color:var(--app-accent)]/12 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[color:var(--app-text)]"
                        />
                      </label>
                      {voicemailBusyId === item.otherUserId && (
                        <p className="mt-2 text-xs text-[color:var(--app-muted)]">Uploading voicemail...</p>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Voicemail send is hidden until the current user has `Voicemail` permission.
                    </p>
                  )}
                </div>
              </FriendCard>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}



