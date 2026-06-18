import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { clsx } from 'clsx'
import { useNavigate } from 'react-router-dom'
import { formatCallDurationMn } from '../../lib/callSessionUtils'
import { useAuthStore } from '../../stores/authStore'
import { usePremiumStore } from '../../stores/premiumStore'
import { getPreviewAnchorRect, useUserPreviewStore } from '../../stores/userPreviewStore'
import { getPremiumBubblePreset } from '../../lib/premiumThemes'
import { isSubscriptionActive } from '../../lib/subscription'

const REACTION_SET = ['\u{1F525}', '\u{2764}\u{FE0F}', '\u{1F602}', '\u{1F62E}', '\u{1F44F}']
const MotionArticle = motion.article

function formatTime(value) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'numeric',
    day: 'numeric',
    year: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

function getInitial(label) {
  return (label || '?').trim().slice(0, 1).toUpperCase() || '?'
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** power
  return `${value >= 10 || power === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[power]}`
}

function isImageAttachment(attachment) {
  return Boolean(attachment?.contentType && attachment.contentType.startsWith('image/'))
}

function isVideoAttachment(attachment) {
  return Boolean(attachment?.contentType && attachment.contentType.startsWith('video/'))
}

function getReplySnippet(message) {
  if (!message) return 'Message'
  if (message.content?.trim()) return message.content.trim()
  if (message.attachment?.contentType?.startsWith('image/')) return 'Photo'
  if (message.attachment?.contentType?.startsWith('video/')) return 'Video'
  if (message.attachment?.name) return message.attachment.name
  return 'Message'
}

function MessageAvatar({ user, label }) {
  const openPreview = useUserPreviewStore((s) => s.openPreview)

  if (user?.profileImageUrl) {
    return (
      <button
        type="button"
        onClick={(event) =>
          openPreview({
            userId: user?.id,
            snapshot: user,
            anchorRect: getPreviewAnchorRect(event.currentTarget),
          })}
        className="block overflow-hidden rounded-full transition-transform hover:scale-[1.04]"
      >
        <img
          src={user.profileImageUrl}
          alt={label}
          className="h-10 w-10 rounded-full object-cover"
        />
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={(event) =>
        openPreview({
          userId: user?.id,
          snapshot: user ? { ...user, username: user.username || label } : { id: '', username: label, email: '' },
          anchorRect: getPreviewAnchorRect(event.currentTarget),
        })}
      className="flex h-10 w-10 items-center justify-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] text-sm font-semibold uppercase text-[color:var(--app-text)] transition-transform hover:scale-[1.04]"
    >
      {getInitial(label)}
    </button>
  )
}

export function MessageBubble({
  message,
  isOwn,
  stackedWithPrevious = false,
  stackedWithNext = false,
  hovered,
  onHoverStart,
  onHoverEnd,
  onReact,
  onReply,
  onUnsendForYou,
  onUnsendForEveryone,
  currentUserId,
}) {
  const navigate = useNavigate()
  const [deleteMenuOpen, setDeleteMenuOpen] = useState(false)
  const [isVoicemailPlaying, setIsVoicemailPlaying] = useState(false)
  const deleteMenuRef = useRef(null)
  const voicemailAudioRef = useRef(null)
  const currentUser = useAuthStore((s) => s.user)
  const liveMessageUser =
    message.userId && currentUser?.id === message.userId
      ? {
          ...(message.user || {}),
          id: currentUser.id,
          username: currentUser.username,
          email: currentUser.email,
          profileImageUrl: currentUser.profileImageUrl ?? null,
        }
      : message.user
  const selectedBubbleId = usePremiumStore((s) => s.selectedBubbleId)
  const reactionEntries = Object.entries(message.reactions || {})
  const isVoicemail = Boolean(message.voicemail)
  const isCallLog = Boolean(message.callLog)
  const hideReactions = isVoicemail || isCallLog
  const senderName = message.userName || liveMessageUser?.username || liveMessageUser?.email || 'Unknown'
  const premiumPreset = getPremiumBubblePreset(selectedBubbleId)
  const hasPremiumBubble = isOwn && isSubscriptionActive(currentUser)
  const showIdentity = !stackedWithPrevious
  const bubbleShapeClass = stackedWithPrevious
    ? stackedWithNext
      ? 'rounded-[1rem] rounded-l-xl rounded-r-xl'
      : 'rounded-[1.2rem] rounded-t-[0.9rem]'
    : stackedWithNext
      ? 'rounded-[1.2rem] rounded-b-[0.9rem]'
      : 'rounded-2xl'
  const contentCardClass = clsx(
    'relative max-w-[min(100%,38rem)] px-3.5 py-3 backdrop-blur-sm',
    bubbleShapeClass,
    showIdentity ? 'mt-1' : '-mt-px',
    hasPremiumBubble
      ? 'text-white'
      : isOwn
      ? 'bg-[color:var(--app-accent)]/10'
      : 'bg-[color:var(--app-surface-2)]/72',
  )
  const plainMessageClass = clsx(
    'relative max-w-[min(100%,38rem)]',
    showIdentity ? 'mt-1 py-0.5' : 'py-0.5',
  )
  const contentCardStyle = hasPremiumBubble ? premiumPreset.bubbleStyle : undefined
  const chipClass = isOwn
    ? 'border-[color:var(--app-accent)]/20 bg-[color:var(--app-accent)]/10 text-[color:var(--app-text)]'
    : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)]'
  const canUnsend = !isVoicemail && !isCallLog && typeof onUnsendForEveryone === 'function'
  const canReply = !isVoicemail && !isCallLog && typeof onReply === 'function'
  const forYouLabel = isVoicemail || isCallLog ? 'Hide for you' : 'For you'
  const hasAttachment = Boolean(message.attachment?.url)
  const replyUserName =
    message.replyTo?.user?.username || message.replyTo?.user?.email || 'Unknown'

  useEffect(() => {
    if (hovered) return
    setDeleteMenuOpen(false)
  }, [hovered])

  useEffect(() => {
    if (!deleteMenuOpen) return undefined

    const handlePointerDown = (event) => {
      if (!deleteMenuRef.current?.contains(event.target)) {
        setDeleteMenuOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [deleteMenuOpen])

  useEffect(() => {
    const audio = voicemailAudioRef.current
    if (!audio) {
      setIsVoicemailPlaying(false)
      return undefined
    }

    const handlePlay = () => setIsVoicemailPlaying(true)
    const handlePause = () => setIsVoicemailPlaying(false)
    const handleEnded = () => setIsVoicemailPlaying(false)

    audio.addEventListener('play', handlePlay)
    audio.addEventListener('pause', handlePause)
    audio.addEventListener('ended', handleEnded)

    return () => {
      audio.pause()
      audio.removeEventListener('play', handlePlay)
      audio.removeEventListener('pause', handlePause)
      audio.removeEventListener('ended', handleEnded)
    }
  }, [message.voicemail?.audioUrl])

  const toggleVoicemailPlayback = () => {
    const audio = voicemailAudioRef.current
    if (!audio) return

    if (audio.paused) {
      void audio.play().catch(() => {
        setIsVoicemailPlaying(false)
      })
      return
    }

    audio.pause()
  }

  return (
    <MotionArticle
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      onHoverStart={onHoverStart}
      onHoverEnd={onHoverEnd}
      className={clsx(
        'group relative flex w-full items-start gap-3 rounded-xl px-3 transition-colors hover:bg-white/[0.03]',
        showIdentity ? 'py-2' : 'py-0',
        hasPremiumBubble && 'hover:bg-white/[0.04]',
      )}
    >
      <div className="shrink-0 pt-0.5">
        {showIdentity ? (
          <MessageAvatar user={liveMessageUser} label={senderName} />
        ) : (
          <div className="w-10" aria-hidden />
        )}
      </div>

      <div className="relative min-w-0 flex-1">
        {!hideReactions && (
          <div
            className={clsx(
              'reaction-pop absolute right-0 top-0 z-20 flex gap-1 rounded-full border border-white/10 bg-[rgba(13,18,28,0.92)] p-1 shadow-[0_16px_36px_-22px_rgba(0,0,0,0.82)] backdrop-blur',
              hovered ? 'is-visible' : '',
            )}
            style={{ transform: `translateX(${(isOwn || canReply) ? '-7.5rem' : '0'})` }}
          >
            {REACTION_SET.map((emoji) => (
              <button
                key={`${message.id}-${emoji}`}
                type="button"
                onClick={() => onReact?.(emoji)}
                className="reaction-chip flex h-7 w-7 items-center justify-center rounded-full text-sm"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {hovered ? (
          <div className="absolute right-0 top-0 z-20 flex items-start gap-2">
            {canReply ? (
              <button
                type="button"
                onClick={onReply}
                className="flex h-8 items-center gap-1 rounded-full border border-white/10 bg-[rgba(13,18,28,0.92)] px-3 py-1.5 text-xs text-[color:var(--app-text)] shadow-[0_16px_36px_-22px_rgba(0,0,0,0.82)] backdrop-blur transition-colors hover:bg-white/8"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 14 4 9l5-5" />
                  <path d="M20 20v-1a6 6 0 0 0-6-6H4" />
                </svg>
                <span>Reply</span>
              </button>
            ) : null}
            {isOwn ? (
              <div ref={deleteMenuRef} className="relative">
                <button
                  type="button"
                  title="Delete options"
                  aria-label="Delete options"
                  onClick={() => setDeleteMenuOpen((current) => !current)}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-[rgba(13,18,28,0.92)] text-[color:var(--app-text)] shadow-[0_16px_36px_-22px_rgba(0,0,0,0.82)] backdrop-blur transition-colors hover:bg-white/8"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6" />
                    <path d="M19 6l-1 13a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    <path d="M10 11v6" />
                    <path d="M14 11v6" />
                  </svg>
                </button>

                {deleteMenuOpen ? (
                  <div className="absolute right-0 top-[calc(100%+0.45rem)] min-w-[9.5rem] overflow-hidden rounded-2xl border border-white/10 bg-[rgba(13,18,28,0.96)] p-1.5 shadow-[0_22px_40px_-22px_rgba(0,0,0,0.82)] backdrop-blur">
                    {canUnsend ? (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteMenuOpen(false)
                          onUnsendForEveryone?.()
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm text-[color:var(--app-text)] transition-colors hover:bg-white/8"
                      >
                        <span>Unsend</span>
                        <span className="text-[0.68rem] uppercase tracking-[0.12em] text-[color:var(--app-muted)]">DB</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteMenuOpen(false)
                        onUnsendForYou?.()
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm text-[color:var(--app-text)] transition-colors hover:bg-white/8"
                    >
                      <span>{forYouLabel}</span>
                      <span className="text-[0.68rem] uppercase tracking-[0.12em] text-[color:var(--app-muted)]">Local</span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {showIdentity ? (
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 pr-24">
            <p
              className="text-[1.05rem] font-semibold leading-none text-[color:var(--app-text)]"
              style={hasPremiumBubble ? premiumPreset.senderStyle : undefined}
            >
              <button
                type="button"
                onClick={() => {
                  if (!message.userId) return
                  navigate(`/profile/${message.userId}`)
                }}
                className="max-w-full truncate text-left transition-opacity hover:opacity-80"
              >
                {senderName}
              </button>
            </p>
            <span
              className="text-[0.72rem] leading-none text-[color:var(--app-muted)]"
              style={hasPremiumBubble ? premiumPreset.metaStyle : undefined}
            >
              {formatTime(message.createdAt)}
            </span>
          </div>
        ) : null}

        {message.voicemail ? (
          <div className={clsx(contentCardClass, 'overflow-hidden')} style={contentCardStyle}>
            {isOwn ? <div className={clsx('hud-message-line', isOwn && 'is-own')} style={hasPremiumBubble ? premiumPreset.lineStyle : undefined} /> : null}
            <div className="rounded-[1.2rem] border border-[color:var(--app-border)] bg-black/18 p-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleVoicemailPlayback}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[color:var(--app-border)] bg-white/8 text-[color:var(--app-text)] transition hover:bg-white/12"
                  aria-label={isVoicemailPlaying ? 'Pause voice message' : 'Play voice message'}
                  title={isVoicemailPlaying ? 'Pause voice message' : 'Play voice message'}
                >
                  {isVoicemailPlaying ? (
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
                      <path d="M7 5.75A1.25 1.25 0 0 1 8.25 4.5h1.5A1.25 1.25 0 0 1 11 5.75v12.5A1.25 1.25 0 0 1 9.75 19.5h-1.5A1.25 1.25 0 0 1 7 18.25V5.75Zm6 0a1.25 1.25 0 0 1 1.25-1.25h1.5A1.25 1.25 0 0 1 17 5.75v12.5A1.25 1.25 0 0 1 15.75 19.5h-1.5A1.25 1.25 0 0 1 13 18.25V5.75Z" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
                      <path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.68L9.54 5.98A1 1 0 0 0 8 6.82Z" />
                    </svg>
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <p
                    className="text-[0.72rem] font-semibold uppercase tracking-[0.12em] text-[color:var(--app-muted)]"
                    style={hasPremiumBubble ? premiumPreset.metaStyle : undefined}
                  >
                    Voice message
                  </p>
                  <div className="mt-2 flex items-end gap-1.5">
                    {[12, 20, 14, 24, 16, 22, 13, 18, 11, 20, 15, 23].map((height, index) => (
                      <span
                        key={`${message.id}-wave-${index}`}
                        className="w-1 rounded-full bg-[color:var(--app-accent)]/70"
                        style={{ height }}
                      />
                    ))}
                  </div>
                </div>
                <span
                  className="shrink-0 text-[0.72rem] font-semibold text-[color:var(--app-muted)]"
                  style={hasPremiumBubble ? premiumPreset.metaStyle : undefined}
                >
                  {message.voicemail.durationSeconds != null ? `${message.voicemail.durationSeconds}s` : 'Voice'}
                </span>
              </div>
              <audio
                ref={voicemailAudioRef}
                preload="metadata"
                src={message.voicemail.audioUrl}
                className="hidden"
              />
            </div>
          </div>
        ) : message.callLog ? (
          <div className={clsx(contentCardClass, 'flex items-start gap-3')} style={contentCardStyle}>
            {isOwn ? <div className={clsx('hud-message-line', isOwn && 'is-own')} style={hasPremiumBubble ? premiumPreset.lineStyle : undefined} /> : null}
            <span
              className={clsx(
                'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                isOwn
                  ? 'border-[color:var(--app-accent)]/24 bg-black/15 text-[color:var(--app-text)]'
                  : 'border-[color:var(--app-border)] bg-black/15 text-[color:var(--app-text)]',
              )}
              aria-hidden
            >
              {message.callLog.mode === 'video' ? (
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="6" width="14" height="12" rx="2" />
                  <path d="m16 10 5-3v10l-5-3" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.63 2.61a2 2 0 0 1-.45 2.11L8 9.91a16 16 0 0 0 6.09 6.09l1.47-1.29a2 2 0 0 1 2.11-.45c.83.3 1.71.51 2.61.63A2 2 0 0 1 22 16.92z" />
                </svg>
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p
                className="text-sm font-semibold leading-snug text-[color:var(--app-text)]"
                style={hasPremiumBubble ? premiumPreset.senderStyle : undefined}
              >
                {message.callLog.typeLabel}
              </p>
              <p
                className="mt-1 text-[0.76rem] leading-relaxed text-[color:var(--app-muted)]"
                style={hasPremiumBubble ? premiumPreset.metaStyle : undefined}
              >
                {message.callLog.statusLine}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[0.64rem] text-[color:var(--app-muted)]">
                <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 ${chipClass}`} style={hasPremiumBubble ? premiumPreset.chipStyle : undefined}>
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                  {formatTime(message.createdAt)}
                </span>
                <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 ${chipClass}`} style={hasPremiumBubble ? premiumPreset.chipStyle : undefined}>
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M6 12h12" />
                    <path d="M12 6v12" />
                  </svg>
                  {formatCallDurationMn(message.callLog.durationMs ?? 0)}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className={plainMessageClass}>
            {message.replyTo ? (
              <div className="mb-2 max-w-[28rem] rounded-xl border-l-2 border-[color:var(--app-accent)]/55 bg-white/[0.04] px-3 py-2">
                <p className="truncate text-[0.68rem] font-semibold text-[color:var(--app-accent)]">
                  Replying to {replyUserName}
                </p>
                <p className="mt-0.5 truncate text-[0.74rem] text-[color:var(--app-muted)]">
                  {getReplySnippet(message.replyTo)}
                </p>
              </div>
            ) : null}
            {hasAttachment ? (
              <div className="mb-2 overflow-hidden rounded-[1.1rem] border border-[color:var(--app-border)] bg-black/15">
                {isImageAttachment(message.attachment) ? (
                  <div className="block">
                    <img
                      src={message.attachment.url}
                      alt={message.attachment.name || 'Attachment'}
                      className="max-h-[20rem] w-full object-cover"
                    />
                  </div>
                ) : isVideoAttachment(message.attachment) ? (
                  <video
                    src={message.attachment.url}
                    controls
                    className="max-h-[20rem] w-full bg-black object-contain"
                  />
                ) : (
                  <div className="flex items-center justify-between gap-3 px-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[color:var(--app-text)]">
                        {message.attachment.name || 'Attached file'}
                      </p>
                      <p className="mt-1 text-xs text-[color:var(--app-muted)]">
                        {formatFileSize(message.attachment.size)}
                      </p>
                    </div>
                    <span className="rounded-full border border-[color:var(--app-border)] px-2.5 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-[color:var(--app-muted)]">
                      File
                    </span>
                  </div>
                )}
              </div>
            ) : null}
            {message.content ? (
              <p
                className="whitespace-pre-wrap pr-10 text-[0.98rem] leading-[1.45] text-[color:var(--app-text)]"
                style={hasPremiumBubble ? premiumPreset.textStyle : undefined}
              >
                {message.content}
              </p>
            ) : null}
          </div>
        )}

        {!hideReactions && reactionEntries.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {reactionEntries.map(([emoji, value]) => (
              <button
                key={`${message.id}-${emoji}`}
                type="button"
                onClick={() => onReact?.(emoji)}
                className={`rounded-full border px-2.5 py-1 text-[0.68rem] ${
                  value.userIds?.includes(currentUserId)
                    ? 'border-[color:var(--app-accent)]/30 bg-[color:var(--app-accent)]/14 text-[color:var(--app-text)]'
                    : 'border-[color:var(--app-border)] bg-black/15 text-[color:var(--app-text)]'
                }`}
              >
                {emoji} {value.count}
              </button>
            ))}
          </div>
        )}
      </div>
    </MotionArticle>
  )
}
