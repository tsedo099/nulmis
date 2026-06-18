import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { RequestStateCard } from '../feedback/RequestStateCard'
import { UserProfilePanel } from './UserProfilePanel'
import { useUserPreviewStore } from '../../stores/userPreviewStore'
import { useChatStore } from '../../stores/chatStore'
import { acceptFriendInvite, blockUser, getUserPresence, getUserProfile, requestFriendInvite } from '../../lib/chatApi'
import { normalizeAppError } from '../../lib/apiClient'

const CARD_GAP = 12
const VIEWPORT_MARGIN = 12
const FALLBACK_CARD_WIDTH = 360
const FALLBACK_CARD_HEIGHT = 220

function buildSnapshotProfile(snapshot) {
  if (!snapshot) return null

  return {
    user: {
      id: snapshot.id,
      username: snapshot.username || snapshot.userName || 'Unknown',
      email: snapshot.email || '',
      profileImageUrl: snapshot.profileImageUrl || null,
      profilePreviewTheme: snapshot.profilePreviewTheme || null,
      profileBannerColor: snapshot.profileBannerColor || null,
      profileNameColor: snapshot.profileNameColor || null,
      subscription: { status: 'inactive', active: false },
    },
    friendship: snapshot.friendship || null,
    isCurrentUser: false,
  }
}

function clamp(value, min, max) {
  if (max < min) return min
  return Math.min(Math.max(value, min), max)
}

function getPopoverPosition(anchorRect, width, height) {
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1440
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 900

  if (!anchorRect) {
    return {
      left: clamp((viewportWidth - width) / 2, VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN),
      top: clamp((viewportHeight - height) / 2, VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN),
      placement: 'center',
    }
  }

  const anchoredLeft = anchorRect.left - 8
  const left = clamp(anchoredLeft, VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN)

  const aboveTop = anchorRect.top - height - CARD_GAP
  const belowTop = anchorRect.bottom + CARD_GAP
  const fitsAbove = aboveTop >= VIEWPORT_MARGIN
  const fitsBelow = belowTop + height <= viewportHeight - VIEWPORT_MARGIN

  if (fitsAbove || !fitsBelow) {
    return {
      left,
      top: clamp(aboveTop, VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN),
      placement: 'top',
    }
  }

  return {
    left,
    top: clamp(belowTop, VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN),
    placement: 'bottom',
  }
}

export function UserProfilePreviewDialog() {
  const navigate = useNavigate()
  const previewUserId = useUserPreviewStore((s) => s.previewUserId)
  const previewSnapshot = useUserPreviewStore((s) => s.previewSnapshot)
  const previewAnchorRect = useUserPreviewStore((s) => s.previewAnchorRect)
  const closePreview = useUserPreviewStore((s) => s.closePreview)
  const openDmByUsername = useChatStore((s) => s.openDmByUsername)
  const sendMessage = useChatStore((s) => s.sendMessage)
  const cardRef = useRef(null)

  const [profileData, setProfileData] = useState(buildSnapshotProfile(previewSnapshot))
  const [isOnline, setIsOnline] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [messageDraft, setMessageDraft] = useState('')
  const [sendingMessage, setSendingMessage] = useState(false)
  const [addingFriend, setAddingFriend] = useState(false)
  const [blockingUser, setBlockingUser] = useState(false)
  const [position, setPosition] = useState(() =>
    getPopoverPosition(previewAnchorRect, FALLBACK_CARD_WIDTH, FALLBACK_CARD_HEIGHT),
  )

  useEffect(() => {
    if (!previewUserId) {
      setProfileData(null)
      setIsOnline(false)
      setError('')
      setMessageDraft('')
      return
    }

    let cancelled = false
    setProfileData(buildSnapshotProfile(previewSnapshot))
    setLoading(true)
    setError('')
    setMessageDraft('')

    void Promise.all([
      getUserProfile(previewUserId),
      getUserPresence(previewUserId).catch(() => ({ online: false })),
    ])
      .then(([profilePayload, presencePayload]) => {
        if (cancelled) return
        setProfileData(profilePayload)
        setIsOnline(Boolean(presencePayload?.online))
      })
      .catch((err) => {
        if (cancelled) return
        const normalized = normalizeAppError(err, 'Could not load user preview')
        setError(normalized.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [previewSnapshot, previewUserId])

  useLayoutEffect(() => {
    if (!previewUserId) return

    const nextWidth = cardRef.current?.offsetWidth || FALLBACK_CARD_WIDTH
    const nextHeight = cardRef.current?.offsetHeight || FALLBACK_CARD_HEIGHT
    setPosition(getPopoverPosition(previewAnchorRect, nextWidth, nextHeight))
  }, [previewAnchorRect, previewUserId, loading, profileData, error])

  useEffect(() => {
    if (!previewUserId) return undefined

    const handlePointerDown = (event) => {
      if (cardRef.current?.contains(event.target)) return
      closePreview()
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') closePreview()
    }

    const handleViewportChange = () => {
      closePreview()
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('scroll', handleViewportChange, true)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleViewportChange)
      window.removeEventListener('scroll', handleViewportChange, true)
    }
  }, [closePreview, previewUserId])

  async function handleSendMessage() {
    const username = profileData?.user?.username || ''
    const trimmed = messageDraft.trim()
    if (!username || !trimmed) return

    setSendingMessage(true)
    setError('')
    try {
      const channel = await openDmByUsername(username)
      if (!channel?.id) throw new Error('Could not open direct message')
      const ok = await sendMessage(channel.id, trimmed)
      if (!ok) throw new Error('Could not send message')
      setMessageDraft('')
      closePreview()
      navigate('/chat')
    } catch (err) {
      const normalized = normalizeAppError(err, 'Could not send message')
      setError(normalized.message)
    } finally {
      setSendingMessage(false)
    }
  }

  async function handleBlockUser() {
    const userId = profileData?.user?.id
    if (!userId) return

    setBlockingUser(true)
    setError('')
    try {
      const payload = await blockUser(userId)
      setProfileData((current) =>
        current
          ? {
              ...current,
              friendship: payload.friendship || current.friendship,
            }
          : current,
      )
    } catch (err) {
      const normalized = normalizeAppError(err, 'Could not block user')
      setError(normalized.message)
    } finally {
      setBlockingUser(false)
    }
  }

  async function handleAddFriend() {
    const userId = profileData?.user?.id
    const friendship = profileData?.friendship || null
    if (!userId) return

    setAddingFriend(true)
    setError('')
    try {
      if (friendship?.status === 'pending' && friendship?.direction === 'incoming' && friendship?.id) {
        const payload = await acceptFriendInvite(friendship.id)
        setProfileData((current) =>
          current
            ? {
                ...current,
                friendship: payload.friendship || current.friendship,
              }
            : current,
        )
      } else {
        const payload = await requestFriendInvite(userId)
        setProfileData((current) =>
          current
            ? {
                ...current,
                friendship: payload.friendship || current.friendship,
              }
            : current,
        )
      }
    } catch (err) {
      const normalized = normalizeAppError(err, 'Could not update friendship')
      setError(normalized.message)
    } finally {
      setAddingFriend(false)
    }
  }

  const friendship = profileData?.friendship || null
  const showAddFriendAction =
    !profileData?.isCurrentUser &&
    friendship?.status !== 'accepted' &&
    friendship?.status !== 'blocked'
  const addFriendLabel =
    friendship?.status === 'pending' && friendship?.direction === 'incoming'
      ? 'Accept request'
      : friendship?.status === 'pending'
        ? 'Requested'
        : 'Add friend'

  if (!previewUserId) return null

  return (
      <motion.div
        key={previewUserId}
        ref={cardRef}
        animate={{
          left: position.left,
          top: position.top,
        }}
        transition={{ duration: 0 }}
        className="fixed z-[9999] w-[min(92vw,22.5rem)]"
      >
        {loading ? (
          <RequestStateCard title="Loading profile preview" variant="loading" />
        ) : profileData ? (
          <div className="space-y-3">
            <UserProfilePanel
              profileData={profileData}
              isOnline={isOnline}
              mode="popover"
              messageDraft={messageDraft}
              onMessageDraftChange={setMessageDraft}
              onSendMessage={handleSendMessage}
              onAddFriend={showAddFriendAction && addFriendLabel !== 'Requested' ? handleAddFriend : null}
              onBlockUser={handleBlockUser}
              sendingMessage={sendingMessage}
              addingFriend={addingFriend}
              addFriendLabel={addFriendLabel}
              blockingUser={blockingUser}
              onOpenProfile={() => {
                navigate(`/profile/${profileData.user.id}`)
                closePreview()
              }}
            />
            {error ? (
              <RequestStateCard title="Could not finish that action" message={error} variant="error" />
            ) : null}
          </div>
        ) : (
          <RequestStateCard title="Profile not available" message={error || 'This user could not be loaded.'} variant="error" />
        )}
      </motion.div>
  )
}
