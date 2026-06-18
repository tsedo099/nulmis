import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { RequestStateCard } from '../components/feedback/RequestStateCard'
import { UserProfilePanel } from '../components/profile/UserProfilePanel'
import { blockUser, getUserPresence, getUserProfile } from '../lib/chatApi'
import { normalizeAppError } from '../lib/apiClient'
import { useChatStore } from '../stores/chatStore'

export function UserProfilePage() {
  const { userId = '' } = useParams()
  const navigate = useNavigate()
  const openDmByUsername = useChatStore((s) => s.openDmByUsername)
  const sendMessage = useChatStore((s) => s.sendMessage)
  const [profileData, setProfileData] = useState(null)
  const [isOnline, setIsOnline] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [messageDraft, setMessageDraft] = useState('')
  const [sendingMessage, setSendingMessage] = useState(false)
  const [blockingUser, setBlockingUser] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')

    void Promise.all([
      getUserProfile(userId),
      getUserPresence(userId).catch(() => ({ online: false })),
    ])
      .then(([profilePayload, presencePayload]) => {
        if (cancelled) return
        setProfileData(profilePayload)
        setIsOnline(Boolean(presencePayload?.online))
      })
      .catch((err) => {
        if (cancelled) return
        const normalized = normalizeAppError(err, 'Could not load user profile')
        setError(normalized.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [userId])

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
      navigate('/chat')
    } catch (err) {
      const normalized = normalizeAppError(err, 'Could not send message')
      setError(normalized.message)
    } finally {
      setSendingMessage(false)
    }
  }

  async function handleBlockUser() {
    if (!profileData?.user?.id) return

    setBlockingUser(true)
    setError('')
    try {
      const payload = await blockUser(profileData.user.id)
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

  if (loading) {
    return (
      <div className="p-4">
        <RequestStateCard title="Loading profile" variant="loading" />
      </div>
    )
  }

  if (!profileData) {
    return (
      <div className="p-4">
        <RequestStateCard title="Profile not available" message={error || 'This user could not be loaded.'} variant="error" />
      </div>
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <UserProfilePanel
          profileData={profileData}
          isOnline={isOnline}
          mode="page"
          messageDraft={messageDraft}
          onMessageDraftChange={setMessageDraft}
          onSendMessage={handleSendMessage}
          onBlockUser={handleBlockUser}
          sendingMessage={sendingMessage}
          blockingUser={blockingUser}
        />
        {error ? (
          <RequestStateCard title="Could not finish that action" message={error} variant="error" />
        ) : null}
      </div>
    </div>
  )
}
