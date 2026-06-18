import { clsx } from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useAuthStore } from '../../stores/authStore'
import {
  acceptFriendInvite,
  blockFriendship,
  blockUser,
  getMyPresenceSettings,
  getUserPresence,
  listFriends,
} from '../../lib/chatApi'
import { useTranslation } from '../../lib/i18n'
import { CHAT_REFRESH_FRIENDSHIPS_EVENT, useChatStore } from '../../stores/chatStore'
import { useProfileStore } from '../../stores/profileStore'
import { PRESENCE_VISIBILITY_CHANGED_EVENT } from '../../lib/presenceEvents'
import { SidebarDmItem } from './SidebarDmItem'
import { ProfileAccountMenu } from '../profile/ProfileAccountMenu'

const MotionDiv = motion.div
const MESSAGE_REQUEST_PROMOTED_EVENT = 'chat:message-request-promoted'

function SidebarGroupItem({ channel, active, onSelect }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={clsx(
        'flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition-colors',
        active
          ? 'bg-[color:var(--app-surface-2)] font-medium text-[color:var(--app-text)]'
          : 'text-[color:var(--app-text)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
      )}
    >
      <span className="text-[color:var(--app-accent)]">#</span>
      <span className="truncate">{channel.name}</span>
    </button>
  )
}

export function ChannelSidebar() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const uploadProfileImage = useAuthStore((s) => s.uploadProfileImage)
  const isUploadingProfileImage = useAuthStore((s) => s.isUploadingProfileImage)
  const channels = useChatStore((s) => s.channels)
  const activeChannelId = useChatStore((s) => s.activeChannelId)
  const setActiveChannelId = useChatStore((s) => s.setActiveChannelId)
  const deletedChannels = useChatStore((s) => s.deletedChannels)
  const deleteChannel = useChatStore((s) => s.deleteChannel)
  const restoreDeletedChannel = useChatStore((s) => s.restoreDeletedChannel)
  const openDmByUsername = useChatStore((s) => s.openDmByUsername)
  const createGroup = useChatStore((s) => s.createGroup)
  const socketConnected = useChatStore((s) => s.socketConnected)
  const unreadCounts = useChatStore((s) => s.unreadCounts)
  const error = useChatStore((s) => s.error)
  const avatarDataUrl = useProfileStore((s) => s.avatarDataUrl)
  const [sidebarSection, setSidebarSection] = useState('chat')
  const [profilePanelOpen, setProfilePanelOpen] = useState(false)
  const [friendships, setFriendships] = useState({ friends: [], incoming: [], outgoing: [] })
  const [presenceMap, setPresenceMap] = useState({})
  const [appearOffline, setAppearOffline] = useState(false)
  const [isLoadingFriends, setIsLoadingFriends] = useState(false)
  const [isActingOnFriend, setIsActingOnFriend] = useState('')
  const [openFriendMenuId, setOpenFriendMenuId] = useState('')
  const [friendProfileCard, setFriendProfileCard] = useState(null)
  const [groupNameInput, setGroupNameInput] = useState('')
  const [groupMembersInput, setGroupMembersInput] = useState('')
  const [isCreatingGroup, setIsCreatingGroup] = useState(false)
  const [groupCreateMessage, setGroupCreateMessage] = useState('')
  const [promotedRequestChannelIds, setPromotedRequestChannelIds] = useState([])
  const location = useLocation()
  const isHomeRoute = location.pathname.startsWith('/chat')
  const isNitroRoute = location.pathname.startsWith('/subscribe')
  const friendBadgeCount = friendships.incoming.length > 0 ? friendships.incoming.length : friendships.friends.length
  const profilePanelRef = useRef(null)
  const avatarInputRef = useRef(null)
  const groupChannels = useMemo(
    () => channels.filter((channel) => channel.type === 'group'),
    [channels],
  )
  const dmChannels = useMemo(
    () => channels.filter((channel) => channel.type === 'dm'),
    [channels],
  )

  useEffect(() => {
    if (!profilePanelOpen) return undefined

    const handlePointerDown = (event) => {
      if (!profilePanelRef.current?.contains(event.target)) {
        setProfilePanelOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [profilePanelOpen])

  useEffect(() => {
    if (!openFriendMenuId) return undefined

    const handlePointerDown = (event) => {
      if (!event.target.closest('[data-friend-menu-root]')) {
        setOpenFriendMenuId('')
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [openFriendMenuId])

  useEffect(() => {
    if (!user?.id) {
      setFriendships({ friends: [], incoming: [], outgoing: [] })
      setIsLoadingFriends(false)
      return undefined
    }

    let active = true

    async function hydrateFriends() {
      setIsLoadingFriends(true)
      try {
        const payload = await listFriends()
        if (!active) return
        setFriendships({
          friends: payload.friends || [],
          incoming: payload.incoming || [],
          outgoing: payload.outgoing || [],
        })
      } catch {
        if (!active) return
        setFriendships({ friends: [], incoming: [], outgoing: [] })
      } finally {
        if (active) setIsLoadingFriends(false)
      }
    }

    hydrateFriends()
    return () => {
      active = false
    }
  }, [user?.id])

  useEffect(() => {
    if (!user?.id) {
      setAppearOffline(false)
      return undefined
    }

    let active = true

    async function hydratePresenceSettings() {
      try {
        const payload = await getMyPresenceSettings()
        if (!active) return
        setAppearOffline(Boolean(payload?.appearOffline))
      } catch {
        if (!active) return
        setAppearOffline(false)
      }
    }

    void hydratePresenceSettings()
    return () => {
      active = false
    }
  }, [user?.id])

  useEffect(() => {
    const handlePresenceVisibilityChanged = (event) => {
      setAppearOffline(Boolean(event?.detail?.appearOffline))
    }

    window.addEventListener(PRESENCE_VISIBILITY_CHANGED_EVENT, handlePresenceVisibilityChanged)
    return () => {
      window.removeEventListener(PRESENCE_VISIBILITY_CHANGED_EVENT, handlePresenceVisibilityChanged)
    }
  }, [])

  const friendIds = useMemo(
    () => new Set(friendships.friends.map((item) => item.otherUserId).filter(Boolean)),
    [friendships.friends],
  )
  const archivedDmPeerIds = useMemo(
    () =>
      new Set(
        deletedChannels
          .filter((channel) => channel.type === 'dm' && channel.peer?.id)
          .map((channel) => channel.peer.id),
      ),
    [deletedChannels],
  )
  const visibleFriendships = useMemo(
    () => friendships.friends.filter((item) => !archivedDmPeerIds.has(item.otherUserId)),
    [archivedDmPeerIds, friendships.friends],
  )

  const nonFriendDmChannels = useMemo(
    () =>
      dmChannels.filter((channel) => {
        const peerId = channel.peer?.id
        if (!peerId) return false
        return !friendIds.has(peerId)
      }),
    [dmChannels, friendIds],
  )
  const promotedRequestChannels = useMemo(
    () => nonFriendDmChannels.filter((channel) => promotedRequestChannelIds.includes(channel.id)),
    [nonFriendDmChannels, promotedRequestChannelIds],
  )
  const pendingRequestChannels = useMemo(
    () => nonFriendDmChannels.filter((channel) => !promotedRequestChannelIds.includes(channel.id)),
    [nonFriendDmChannels, promotedRequestChannelIds],
  )

  useEffect(() => {
    if (!user?.id) {
      setPromotedRequestChannelIds([])
      return
    }

    try {
      const raw = window.localStorage.getItem(`promoted-request-channels:${user.id}`)
      const parsed = raw ? JSON.parse(raw) : []
      setPromotedRequestChannelIds(Array.isArray(parsed) ? parsed : [])
    } catch {
      setPromotedRequestChannelIds([])
    }
  }, [user?.id])

  useEffect(() => {
    if (!user?.id) return
    window.localStorage.setItem(
      `promoted-request-channels:${user.id}`,
      JSON.stringify(promotedRequestChannelIds),
    )
  }, [promotedRequestChannelIds, user?.id])

  useEffect(() => {
    const handlePromoteRequest = (event) => {
      const channelId = event?.detail?.channelId
      if (!channelId) return
      setPromotedRequestChannelIds((current) =>
        current.includes(channelId) ? current : [...current, channelId],
      )
      setSidebarSection('chat')
    }

    window.addEventListener(MESSAGE_REQUEST_PROMOTED_EVENT, handlePromoteRequest)
    return () => {
      window.removeEventListener(MESSAGE_REQUEST_PROMOTED_EVENT, handlePromoteRequest)
    }
  }, [])

  async function refreshFriendships() {
    if (!user?.id) {
      setFriendships({ friends: [], incoming: [], outgoing: [] })
      return
    }

    const payload = await listFriends()
    setFriendships({
      friends: payload.friends || [],
      incoming: payload.incoming || [],
      outgoing: payload.outgoing || [],
    })
  }

  useEffect(() => {
    if (!user?.id) return undefined

    const refresh = () => {
      void refreshFriendships().catch(() => {})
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
    if (!user?.id) {
      setPresenceMap({})
      return undefined
    }

    let cancelled = false

    async function hydratePresence() {
      const allUsers = [
        ...dmChannels.map((channel) => channel.peer?.id),
        ...friendships.friends.map((item) => item.otherUserId),
        ...friendships.incoming.map((item) => item.otherUserId),
        ...friendships.outgoing.map((item) => item.otherUserId),
      ]
      const uniqueIds = Array.from(new Set(allUsers.filter(Boolean)))
      if (uniqueIds.length === 0) {
        setPresenceMap({})
        return
      }

      const entries = await Promise.all(
        uniqueIds.map(async (userId) => {
          try {
            const payload = await getUserPresence(userId)
            return [userId, Boolean(payload.online)]
          } catch {
            return [userId, false]
          }
        }),
      )

      if (!cancelled) {
        setPresenceMap(Object.fromEntries(entries))
      }
    }

    hydratePresence()
    const intervalId = window.setInterval(hydratePresence, 30000)
    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [dmChannels, friendships, user?.id])

  async function handleAccept(friendshipId) {
    setIsActingOnFriend(friendshipId)
    try {
      await acceptFriendInvite(friendshipId)
      await refreshFriendships()
    } finally {
      setIsActingOnFriend('')
    }
  }

  async function handleBlockFriend(friendshipId) {
    setIsActingOnFriend(friendshipId)
    try {
      await blockFriendship(friendshipId)
      await refreshFriendships()
    } finally {
      setIsActingOnFriend('')
    }
  }

  async function handleBlockUser(targetUserId) {
    if (!targetUserId) return
    setIsActingOnFriend(targetUserId)
    try {
      await blockUser(targetUserId)
      await refreshFriendships()
    } finally {
      setIsActingOnFriend('')
    }
  }

  async function handleAvatarChange(event) {
    const file = event.target.files?.[0]
    if (!file) return

    await uploadProfileImage(file)
    event.target.value = ''
  }

  async function handleCreateGroup(event) {
    event.preventDefault()
    if (isCreatingGroup) return

    const name = groupNameInput.trim()
    if (!name) {
      setGroupCreateMessage('Group name is required.')
      return
    }

    const memberUsernames = groupMembersInput
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)

    setIsCreatingGroup(true)
    setGroupCreateMessage('')
    try {
      const result = await createGroup({ name, memberUsernames })
      if (!result.ok) {
        setGroupCreateMessage(result.error || 'Could not create group chat.')
        return
      }

      setGroupNameInput('')
      setGroupMembersInput('')
      setGroupCreateMessage('Group chat created.')
      setSidebarSection('groups')
    } finally {
      setIsCreatingGroup(false)
    }
  }

  function openFriendProfile(friendship) {
    setFriendProfileCard({
      id: friendship.id,
      username: friendship.otherUser?.username || 'Member',
      email: friendship.otherUser?.email || '',
      profileImageUrl: friendship.otherUser?.profileImageUrl || null,
      isOnline: Boolean(presenceMap[friendship.otherUserId]),
    })
    setOpenFriendMenuId('')
  }

  function openPeerProfile(peer) {
    if (!peer?.id) return
    setFriendProfileCard({
      id: peer.id,
      username: peer.username || peer.email || 'Member',
      email: peer.email || '',
      profileImageUrl: peer.profileImageUrl || null,
      isOnline: Boolean(presenceMap[peer.id]),
    })
    setOpenFriendMenuId('')
  }

  function archiveChannelToSidebar(channelId) {
    if (!channelId) return
    setOpenFriendMenuId('')
    setPromotedRequestChannelIds((current) => current.filter((id) => id !== channelId))
    void setActiveChannelId(null)
    deleteChannel(channelId)
    setSidebarSection('archive')
  }

  function restoreArchivedChannel(channelId) {
    if (!channelId) return
    setOpenFriendMenuId('')
    setSidebarSection('chat')
    void restoreDeletedChannel(channelId)
  }

  function buildArchivedMenuItems(channel) {
    const items = [
      {
        label: 'Restore',
        onClick: () => restoreArchivedChannel(channel.id),
      },
    ]

    if (channel.type === 'dm' && channel.peer?.id) {
      items.push(
        {
          label: 'Profile',
          onClick: () => openPeerProfile(channel.peer),
        },
        {
          label: isActingOnFriend === channel.peer.id ? 'Blocking...' : 'Block',
          onClick: () => {
            setOpenFriendMenuId('')
            void handleBlockUser(channel.peer.id)
          },
          tone: 'danger',
          disabled: isActingOnFriend === channel.peer.id,
        },
      )
    }

    return items
  }

  const isProfileActive = socketConnected && !appearOffline

  return (
    <aside className="hud-panel relative z-0 flex w-full shrink-0 flex-col border-r-0 border-[color:var(--app-border)] bg-[color:var(--app-surface)]/96 backdrop-blur-xl md:w-[18rem] md:border-r">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(255,255,255,0.08),transparent_34%),linear-gradient(180deg,transparent,rgba(0,0,0,0.08))]" />
      <div className="hud-scanlines absolute inset-0 opacity-50" />

      <nav className="relative min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {user && (
          <div className="mb-4 space-y-1 border-b border-[color:var(--app-border)] pb-3">
            <NavLink
              to="/chat"
              onClick={() => {
                setSidebarSection('chat')
                void setActiveChannelId(null)
              }}
              className={clsx(
                'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors',
                isHomeRoute
                  ? 'bg-[color:var(--app-surface-2)] text-[color:var(--app-text)]'
                  : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
              )}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span className="min-w-0 flex-1">Friends</span>
              {friendBadgeCount > 0 ? (
                <span className="rounded-full bg-[color:var(--app-accent)]/20 px-2 py-0.5 text-[0.68rem] font-bold text-[color:var(--app-accent)]">
                  {friendBadgeCount}
                </span>
              ) : null}
            </NavLink>
            <NavLink
              to="/subscribe"
              className={clsx(
                'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors',
                isNitroRoute
                  ? 'bg-[color:var(--app-surface-2)] text-[color:var(--app-text)]'
                  : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
              )}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="m12 2 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 16.8l-5.6 2.9 1.1-6.2L3 8.6l6.2-.9Z" />
              </svg>
              <span className="bg-[linear-gradient(135deg,#42fcff,#ff4fd8)] bg-clip-text text-transparent">Subscription</span>
            </NavLink>
          </div>
        )}

        <div className="mb-4 flex gap-2 border-b border-[color:var(--app-border)] pb-4">
          <div className="flex min-w-0 flex-1 gap-0.5 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] p-0.5">
            <button
              type="button"
              onClick={() => {
                setSidebarSection('chat')
              }}
              className={clsx(
                'min-w-0 flex-1 rounded-md py-1.5 text-center text-[0.62rem] font-semibold leading-tight transition-colors sm:text-[0.65rem]',
                sidebarSection === 'chat'
                  ? 'bg-[color:var(--app-surface)] text-[color:var(--app-text)] shadow-sm'
                  : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
              )}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => {
                setSidebarSection('groups')
              }}
              className={clsx(
                'min-w-0 flex-1 rounded-md py-1.5 text-center text-[0.62rem] font-semibold leading-tight transition-colors sm:text-[0.65rem]',
                sidebarSection === 'groups'
                  ? 'bg-[color:var(--app-surface)] text-[color:var(--app-text)] shadow-sm'
                  : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
              )}
            >
              Groups
            </button>
            <button
              type="button"
              onClick={() => {
                setSidebarSection('archive')
              }}
              className={clsx(
                'min-w-0 flex-1 rounded-md py-1.5 text-center text-[0.62rem] font-semibold leading-tight transition-colors sm:text-[0.65rem]',
                sidebarSection === 'archive'
                  ? 'bg-[color:var(--app-surface)] text-[color:var(--app-text)] shadow-sm'
                  : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
              )}
            >
              Archive
            </button>
            <button
              type="button"
              title={t('sidebarNav.messageRequestTitle')}
              onClick={() => {
                setSidebarSection('messageRequest')
              }}
              className={clsx(
                'min-w-0 flex-1 rounded-md py-1.5 text-center text-[0.62rem] font-semibold leading-tight transition-colors sm:text-[0.65rem]',
                sidebarSection === 'messageRequest'
                  ? 'bg-[color:var(--app-surface)] text-[color:var(--app-text)] shadow-sm'
                  : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
              )}
            >
              <span className="block truncate px-0.5">{t('sidebarNav.messageRequest')}</span>
            </button>
          </div>
        </div>
        {sidebarSection === 'groups' && (
          <div className="space-y-0.5">
            <div className="mb-3 rounded-[1rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/76 p-3">
              <form className="space-y-2.5" onSubmit={handleCreateGroup}>
                <div>
                  <p className="text-sm font-semibold text-[color:var(--app-text)]">Create group chat</p>
                  <p className="mt-1 text-xs text-[color:var(--app-muted)]">
                    Create a group and optionally invite members by username.
                  </p>
                </div>
                <input
                  value={groupNameInput}
                  onChange={(event) => setGroupNameInput(event.target.value)}
                  placeholder="Group name"
                  maxLength={64}
                  className="w-full rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-3 py-2 text-sm text-[color:var(--app-text)] outline-none transition-colors placeholder:text-[color:var(--app-muted)] focus:border-[color:var(--app-accent)]"
                />
                <textarea
                  value={groupMembersInput}
                  onChange={(event) => setGroupMembersInput(event.target.value)}
                  placeholder="Invite usernames, comma separated"
                  rows={3}
                  className="w-full resize-none rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-3 py-2 text-sm text-[color:var(--app-text)] outline-none transition-colors placeholder:text-[color:var(--app-muted)] focus:border-[color:var(--app-accent)]"
                />
                {groupCreateMessage ? (
                  <p className="text-xs text-[color:var(--app-muted)]">{groupCreateMessage}</p>
                ) : null}
                <button
                  type="submit"
                  disabled={isCreatingGroup}
                  className="w-full rounded-lg border border-[color:var(--app-accent)]/30 bg-[color:var(--app-accent)]/16 px-3 py-2 text-sm font-semibold text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-accent)]/24 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isCreatingGroup ? 'Creating...' : 'Create group'}
                </button>
              </form>
            </div>
            {groupChannels.length === 0 ? (
              <p className="py-6 text-center text-sm text-[color:var(--app-muted)]">No groups yet.</p>
            ) : (
              groupChannels.map((channel) => (
                <SidebarGroupItem
                  key={channel.id}
                  channel={channel}
                  active={activeChannelId === channel.id}
                  onSelect={() => setActiveChannelId(channel.id)}
                />
              ))
            )}
          </div>
        )}

        {sidebarSection === 'messageRequest' && (
          <>
            {error && <p className="mb-2 text-xs text-[color:var(--app-muted)]">{error}</p>}
            <div className="space-y-0">
              {pendingRequestChannels.map((channel) => (
                <div key={channel.id} className="border-b border-[color:var(--app-border)] last:border-b-0">
                  <SidebarDmItem
                    channel={channel}
                    active={activeChannelId === channel.id}
                    onSelect={() => {
                      void setActiveChannelId(channel.id)
                    }}
                    unreadCount={unreadCounts[channel.id] || 0}
                    menuOpen={openFriendMenuId === channel.id}
                    onMenuToggle={() => {
                      setOpenFriendMenuId((current) => (current === channel.id ? '' : channel.id))
                    }}
                    menuItems={[
                      {
                        label: 'Profile',
                        onClick: () => openPeerProfile(channel.peer),
                      },
                      {
                        label: isActingOnFriend === channel.peer?.id ? 'Blocking...' : 'Block',
                        onClick: () => {
                          setOpenFriendMenuId('')
                          void handleBlockUser(channel.peer?.id)
                        },
                        tone: 'danger',
                        disabled: !channel.peer?.id || isActingOnFriend === channel.peer?.id,
                      },
                      {
                        label: 'Archive',
                        onClick: () => archiveChannelToSidebar(channel.id),
                      },
                    ]}
                  />
                </div>
              ))}
              {pendingRequestChannels.length === 0 ? (
                <p className="py-6 text-center text-sm text-[color:var(--app-muted)]">{t('sidebarNav.messageRequestEmpty')}</p>
              ) : null}
            </div>
          </>
        )}

        {sidebarSection === 'archive' && (
          <div className="space-y-0">
            {deletedChannels.length === 0 ? (
              <p className="py-6 text-center text-sm text-[color:var(--app-muted)]">Nothing in archive.</p>
            ) : (
              deletedChannels.map((channel) => (
                <div key={channel.id} className="border-b border-[color:var(--app-border)] last:border-b-0">
                  <SidebarDmItem
                    channel={channel}
                    active={false}
                    onSelect={() => restoreArchivedChannel(channel.id)}
                    status={
                      channel.type === 'dm'
                        ? presenceMap[channel.peer?.id] ? 'online' : 'offline'
                        : 'none'
                    }
                    unreadCount={0}
                    menuOpen={openFriendMenuId === `archive-${channel.id}`}
                    onMenuToggle={() => {
                      setOpenFriendMenuId((current) =>
                        current === `archive-${channel.id}` ? '' : `archive-${channel.id}`,
                      )
                    }}
                    menuItems={buildArchivedMenuItems(channel)}
                  />
                </div>
              ))
            )}
          </div>
        )}

        {sidebarSection === 'chat' && (
          <>
            {error && <p className="mb-2 text-xs text-[color:var(--app-muted)]">{error}</p>}

            {friendships.incoming.length > 0 && (
              <div className="mb-3 space-y-2">
                {friendships.incoming.map((friendship) => (
                  <div key={friendship.id} className="flex items-center justify-between gap-2 border-b border-[color:var(--app-border)] py-2 last:border-b-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[color:var(--app-text)]">
                        {friendship.otherUser?.username || 'Member'}
                      </p>
                      <p className="truncate text-xs text-[color:var(--app-muted)]">{friendship.otherUser?.email || 'Invite'}</p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => handleAccept(friendship.id)}
                        disabled={isActingOnFriend === friendship.id}
                        className="text-xs font-semibold text-[color:var(--app-accent)] disabled:opacity-50"
                      >
                        {isActingOnFriend === friendship.id ? '…' : 'Accept'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBlockFriend(friendship.id)}
                        disabled={isActingOnFriend === friendship.id}
                        className="text-xs font-semibold text-[color:var(--app-muted)] disabled:opacity-50"
                      >
                        Block
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-0">
              {promotedRequestChannels.map((channel) => {
                const requestMenuItems = [
                  {
                    label: 'Profile',
                    onClick: () => openPeerProfile(channel.peer),
                  },
                  {
                    label: isActingOnFriend === channel.peer?.id ? 'Blocking...' : 'Block',
                    onClick: () => {
                      setOpenFriendMenuId('')
                      void handleBlockUser(channel.peer?.id)
                    },
                    tone: 'danger',
                    disabled: !channel.peer?.id || isActingOnFriend === channel.peer?.id,
                  },
                  {
                    label: 'Archive',
                    onClick: () => archiveChannelToSidebar(channel.id),
                  },
                ]

                return (
                  <div key={`promoted-${channel.id}`} className="border-b border-[color:var(--app-border)] last:border-b-0">
                    <SidebarDmItem
                      channel={channel}
                      active={activeChannelId === channel.id}
                      onSelect={() => {
                        setOpenFriendMenuId('')
                        void setActiveChannelId(channel.id)
                      }}
                      status={presenceMap[channel.peer?.id] ? 'online' : 'offline'}
                      unreadCount={unreadCounts[channel.id] || 0}
                      menuOpen={openFriendMenuId === `promoted-${channel.id}`}
                      onMenuToggle={() => {
                        setOpenFriendMenuId((current) =>
                          current === `promoted-${channel.id}` ? '' : `promoted-${channel.id}`,
                        )
                      }}
                      menuItems={requestMenuItems}
                    />
                  </div>
                )
              })}
              {visibleFriendships.map((friendship) => {
                const existingChannel = dmChannels.find(
                  (channel) =>
                    channel.peer?.id === friendship.otherUserId ||
                    channel.members?.some((member) => member?.id === friendship.otherUserId),
                )

                if (existingChannel) {
                  const friendMenuItems = [
                    {
                      label: 'Profile',
                      onClick: () => openFriendProfile(friendship),
                    },
                    {
                      label: isActingOnFriend === friendship.id ? 'Blocking...' : 'Block',
                      onClick: () => {
                        setOpenFriendMenuId('')
                        void handleBlockFriend(friendship.id)
                      },
                      tone: 'danger',
                      disabled: isActingOnFriend === friendship.id,
                    },
                    {
                      label: 'Archive',
                      onClick: () => archiveChannelToSidebar(existingChannel.id),
                    },
                  ]

                  return (
                    <div key={existingChannel.id} className="border-b border-[color:var(--app-border)] last:border-b-0">
                      <SidebarDmItem
                        channel={existingChannel}
                        active={activeChannelId === existingChannel.id}
                        onSelect={() => {
                          setOpenFriendMenuId('')
                          void setActiveChannelId(existingChannel.id)
                        }}
                        status={presenceMap[friendship.otherUserId] ? 'online' : 'offline'}
                        unreadCount={unreadCounts[existingChannel.id] || 0}
                        menuOpen={openFriendMenuId === friendship.id}
                        onMenuToggle={() => {
                          setOpenFriendMenuId((current) => (current === friendship.id ? '' : friendship.id))
                        }}
                        menuItems={friendMenuItems}
                      />
                    </div>
                  )
                }

                const virtualChannel = {
                  id: friendship.id,
                  name: friendship.otherUser?.username || 'Member',
                  peer: friendship.otherUser
                    ? {
                        id: friendship.otherUser.id,
                        username: friendship.otherUser.username,
                        email: friendship.otherUser.email,
                        profileImageUrl: friendship.otherUser.profileImageUrl,
                      }
                    : null,
                }

                const friendMenuItems = [
                  {
                    label: 'Profile',
                    onClick: () => openFriendProfile(friendship),
                  },
                  {
                    label: isActingOnFriend === friendship.id ? 'Blocking...' : 'Block',
                    onClick: () => {
                      setOpenFriendMenuId('')
                      void handleBlockFriend(friendship.id)
                    },
                    tone: 'danger',
                    disabled: isActingOnFriend === friendship.id,
                  },
                ]

                return (
                  <div key={friendship.id} className="border-b border-[color:var(--app-border)] last:border-b-0">
                    <SidebarDmItem
                      channel={virtualChannel}
                      active={false}
                      onSelect={async () => {
                        setOpenFriendMenuId('')
                        await openDmByUsername(friendship.otherUser?.username || '')
                      }}
                      status={presenceMap[friendship.otherUserId] ? 'online' : 'offline'}
                      unreadCount={0}
                      menuOpen={openFriendMenuId === friendship.id}
                      onMenuToggle={() => {
                        setOpenFriendMenuId((current) => (current === friendship.id ? '' : friendship.id))
                      }}
                      menuItems={friendMenuItems}
                    />
                  </div>
                )
              })}
              {!isLoadingFriends && visibleFriendships.length === 0 && (
                <p className="py-6 text-center text-sm text-[color:var(--app-muted)]">No friends yet.</p>
              )}
            </div>
          </>
        )}
      </nav>

      <div
        ref={profilePanelRef}
        className="sticky bottom-0 left-0 right-0 z-20 shrink-0 border-t border-[color:var(--app-border)] bg-[color:var(--app-surface)]/98 px-3 py-3 backdrop-blur-xl"
      >
        <div className="relative">
          <button
            type="button"
            onClick={() => setProfilePanelOpen((current) => !current)}
            className="neon-surface-sweep hud-panel block w-full overflow-hidden rounded-[1rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/82 p-3 text-left shadow-[0_18px_40px_-28px_rgba(0,0,0,0.45)] backdrop-blur-xl transition-colors hover:border-[color:var(--app-accent)]/24"
          >
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(255,255,255,0.08),transparent_36%),radial-gradient(circle_at_bottom_right,rgba(255,255,255,0.04),transparent_34%)]" />
            <div className="flex items-center gap-3">
              <div className="relative">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    avatarInputRef.current?.click()
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      event.stopPropagation()
                      avatarInputRef.current?.click()
                    }
                  }}
                  className="relative flex h-[2.75rem] w-[2.75rem] cursor-pointer items-center justify-center overflow-hidden rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-sm font-semibold uppercase text-[color:var(--app-text)] shadow-[0_12px_24px_-16px_rgba(0,0,0,0.35)] transition-transform hover:scale-[1.03]"
                  title={isUploadingProfileImage ? 'Uploading...' : 'Change profile image'}
                >
                  {avatarDataUrl ? (
                    <img
                      src={avatarDataUrl}
                      alt="Profile"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    (user?.username || user?.email || 'G').slice(0, 1)
                  )}
                  <span className="pointer-events-none absolute inset-0 bg-black/0 transition-colors hover:bg-[color:var(--app-accent)]/12" />
                </span>
                <span
                  className={clsx(
                    'absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full',
                    isProfileActive ? 'sidebar-online-pulse bg-[color:var(--app-online)]' : 'hidden',
                  )}
                />
                <span
                  className={clsx(
                    'absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-[color:var(--app-surface)]',
                    isProfileActive ? 'bg-[color:var(--app-online)]' : 'bg-[color:var(--app-status-inactive)]',
                  )}
                />
              </div>

              <div className="relative min-w-0 flex-1">
                <p className="truncate text-sm font-semibold tracking-[0.04em] text-[color:var(--app-text)]">
                  {user?.username || user?.email || 'Guest'}
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <span
                    className={clsx(
                      'h-2 w-2 rounded-full',
                      isProfileActive
                        ? 'bg-[color:var(--app-online)] shadow-[0_0_14px_rgb(var(--app-online-rgb)/0.45)]'
                        : 'bg-[color:var(--app-status-inactive)] shadow-[0_0_14px_rgb(var(--app-status-inactive-rgb)/0.2)]',
                    )}
                  />
                  <span className={clsx('text-[0.62rem]', isProfileActive ? 'text-[color:var(--app-online)]' : 'text-[color:var(--app-status-inactive)]')}>
                    {isProfileActive ? 'Active' : 'Offline'}
                  </span>
                </div>
              </div>

              <span
                className="shrink-0 text-[color:var(--app-muted)] transition-transform duration-200"
                style={{ transform: profilePanelOpen ? 'rotate(-90deg)' : 'rotate(0deg)' }}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </span>
            </div>
          </button>

          <AnimatePresence initial={false}>
            {profilePanelOpen && (
              <MotionDiv
                initial={{ opacity: 0, y: 10, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.985 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="absolute bottom-[calc(100%+0.6rem)] left-0 right-0 z-30 max-h-[min(78vh,560px)] overflow-y-auto overflow-x-hidden rounded-[1rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-2 shadow-[0_24px_56px_-28px_rgba(0,0,0,0.55)] backdrop-blur-md"
              >
                <ProfileAccountMenu open={profilePanelOpen} onClosePanel={() => setProfilePanelOpen(false)} />
              </MotionDiv>
            )}
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence>
        {friendProfileCard ? (
          <MotionDiv
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4"
            onClick={() => setFriendProfileCard(null)}
          >
            <MotionDiv
              initial={{ opacity: 0, y: 14, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onClick={(event) => event.stopPropagation()}
              className="w-full max-w-sm rounded-[1.35rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-5 shadow-[0_28px_64px_-26px_rgba(0,0,0,0.62)] backdrop-blur-xl"
            >
              <div className="flex items-start gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] text-xl font-semibold uppercase text-[color:var(--app-text)]">
                  {friendProfileCard.profileImageUrl ? (
                    <img
                      src={friendProfileCard.profileImageUrl}
                      alt={friendProfileCard.username}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    (friendProfileCard.username || '?').slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-semibold text-[color:var(--app-text)]">
                    {friendProfileCard.username}
                  </p>
                  <p className="mt-1 truncate text-sm text-[color:var(--app-muted)]">
                    {friendProfileCard.email || 'No email available'}
                  </p>
                  <div className="mt-3 flex items-center gap-2 text-sm">
                    <span
                      className={clsx(
                        'h-2.5 w-2.5 rounded-full',
                        friendProfileCard.isOnline
                          ? 'bg-[color:var(--app-online)] shadow-[0_0_12px_rgb(var(--app-online-rgb)/0.45)]'
                          : 'bg-white shadow-[0_0_10px_rgb(255_255_255/0.18)]',
                      )}
                    />
                    <span className={friendProfileCard.isOnline ? 'text-[color:var(--app-online)]' : 'text-white'}>
                      {friendProfileCard.isOnline ? 'Active now' : 'Offline'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFriendProfileCard(null)}
                  className="rounded-full border border-[color:var(--app-border)] px-4 py-2 text-sm text-[color:var(--app-muted)] transition-colors hover:bg-[color:var(--app-surface-2)]"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const username = friendProfileCard.username || ''
                    setFriendProfileCard(null)
                    if (username) {
                      await openDmByUsername(username)
                    }
                  }}
                  className="rounded-full border border-[color:var(--app-accent)]/30 bg-[color:var(--app-accent)]/16 px-4 py-2 text-sm font-semibold text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-accent)]/24"
                >
                  Message
                </button>
              </div>
            </MotionDiv>
          </MotionDiv>
        ) : null}
      </AnimatePresence>
    </aside>
  )
}
