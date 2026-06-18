import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { useAuthStore } from '../../stores/authStore'
import { isSubscriptionActive } from '../../lib/subscription'

const EMOJI_SET = ['😀', '😂', '😍', '🔥', '👍', '❤️', '🎉', '😎', '😢', '🙏', '👏', '✨']
const MotionButton = motion.button
const DEFAULT_MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024
const SUBSCRIBER_MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** power
  return `${value >= 10 || power === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[power]}`
}

function formatDuration(seconds) {
  const safeSeconds = Math.max(0, Math.trunc(seconds || 0))
  const mins = Math.floor(safeSeconds / 60)
  const secs = safeSeconds % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function ChatInputBar({
  activeChannelId,
  draft,
  setDraft,
  pendingFile,
  setPendingFile,
  emojiOpen,
  setEmojiOpen,
  isSending,
  isVoicemailSending,
  error,
  sendLocked = false,
  replyTarget = null,
  onClearReply,
  onSubmit,
  canSendVoicemail,
  onSendVoicemail,
}) {
  const currentUser = useAuthStore((s) => s.user)
  const hasActiveSubscription = isSubscriptionActive(currentUser)
  const fileSizeLimitBytes = hasActiveSubscription ? SUBSCRIBER_MAX_FILE_SIZE_BYTES : DEFAULT_MAX_FILE_SIZE_BYTES
  const hasText = Boolean(draft.trim())
  const hasAttachment = Boolean(pendingFile)
  const [pendingVoicemail, setPendingVoicemail] = useState(null)
  const canSubmit = !sendLocked && (hasText || hasAttachment || Boolean(pendingVoicemail))
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [hint, setHint] = useState('')
  const mediaRecorderRef = useRef(null)
  const chunksRef = useRef([])
  const streamRef = useRef(null)
  const recordStartedAtRef = useRef(0)
  const emojiButtonRef = useRef(null)
  const emojiMenuRef = useRef(null)
  const fileInputRef = useRef(null)
  const [emojiMenuStyle, setEmojiMenuStyle] = useState(null)

  const stopMicStream = () => {
    streamRef.current?.getTracks?.().forEach((track) => track.stop())
    streamRef.current = null
  }

  useEffect(() => {
    return () => {
      try {
        mediaRecorderRef.current?.stop()
      } catch {
        // ignore cleanup stop errors
      }
      stopMicStream()
    }
  }, [])

  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0)
      return undefined
    }

    setRecordSeconds(0)
    const id = window.setInterval(() => setRecordSeconds((seconds) => seconds + 1), 1000)
    return () => window.clearInterval(id)
  }, [recording])

  useEffect(() => {
    if (!hint) return undefined
    const timeout = window.setTimeout(() => setHint(''), 8000)
    return () => window.clearTimeout(timeout)
  }, [hint])

  useEffect(() => {
    if (!emojiOpen || !activeChannelId) {
      setEmojiMenuStyle(null)
      return undefined
    }

    const updateEmojiMenuPosition = () => {
      const button = emojiButtonRef.current
      if (!button) return

      const rect = button.getBoundingClientRect()
      const menuWidth = 208
      const menuHeight = 172
      const margin = 12
      const left = Math.min(
        Math.max(margin, rect.right - menuWidth),
        window.innerWidth - menuWidth - margin,
      )
      const top = rect.top - menuHeight - margin > margin
        ? rect.top - menuHeight - margin
        : Math.min(window.innerHeight - menuHeight - margin, rect.bottom + margin)

      setEmojiMenuStyle({ left, top, width: menuWidth })
    }

    const handlePointerDown = (event) => {
      if (emojiButtonRef.current?.contains(event.target)) return
      if (emojiMenuRef.current?.contains(event.target)) return
      setEmojiOpen(false)
    }

    updateEmojiMenuPosition()
    window.addEventListener('resize', updateEmojiMenuPosition)
    window.addEventListener('scroll', updateEmojiMenuPosition, true)
    document.addEventListener('mousedown', handlePointerDown)

    return () => {
      window.removeEventListener('resize', updateEmojiMenuPosition)
      window.removeEventListener('scroll', updateEmojiMenuPosition, true)
      document.removeEventListener('mousedown', handlePointerDown)
    }
  }, [activeChannelId, emojiOpen, setEmojiOpen])

  async function toggleVoiceRecord() {
    setHint('')
    if (isVoicemailSending) return

    if (!activeChannelId) {
      setHint('Эхлээд чат сонгоно уу.')
      return
    }
    if (sendLocked) {
      setHint('You cannot send messages in this group right now.')
      return
    }
    if (!canSendVoicemail || !onSendVoicemail) {
      setHint('Дуут зурвас зөвхөн хувийн чат дээр ажиллана.')
      return
    }
    if (typeof MediaRecorder === 'undefined') {
      setHint('Энэ browser дээр MediaRecorder дэмжигдэхгүй байна.')
      return
    }

    if (pendingVoicemail && !recording) {
      setPendingVoicemail(null)
      setHint('Voicemail cancelled.')
      return
    }

    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop()
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      chunksRef.current = []

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : ''

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      mediaRecorderRef.current = recorder
      recordStartedAtRef.current = Date.now()

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data)
      }

      recorder.onstop = () => {
        setRecording(false)
        stopMicStream()
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        chunksRef.current = []
        mediaRecorderRef.current = null

        if (blob.size < 64) {
          setHint('Бичлэг хэт богино байна. Дахин оролдоно уу.')
          return
        }

        const durationSeconds = Math.max(1, Math.round((Date.now() - recordStartedAtRef.current) / 1000))
        setPendingVoicemail({
          blob,
          mimeType: recorder.mimeType || 'audio/webm',
          durationSeconds,
          size: blob.size,
        })
        setHint('Voicemail ready. Press Send or Enter to deliver.')
      }

      try {
        recorder.start(250)
      } catch {
        recorder.start()
      }
      setRecording(true)
    } catch (caughtError) {
      setRecording(false)
      stopMicStream()
      const errorName = caughtError && typeof caughtError === 'object' && 'name' in caughtError ? caughtError.name : ''
      if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError') {
        setHint('Микрофоны зөвшөөрөл аваагүй байна.')
      } else if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError') {
        setHint('Микрофон төхөөрөмж олдсонгүй.')
      } else {
        setHint('Дуу бичихэд алдаа гарлаа.')
      }
    }
  }

  function handleFileSelect(event) {
    const file = event.target.files?.[0] || null
    event.target.value = ''
    if (!file) return

    if (sendLocked) {
      setHint('You cannot send messages in this group right now.')
      return
    }

    if (file.size > fileSizeLimitBytes) {
      setHint(`Файл ${formatBytes(fileSizeLimitBytes)}-аас ихгүй байх ёстой.`)
      return
    }

    setPendingFile(file)
    setHint('')
  }

  async function handleComposerSubmit(event) {
    event.preventDefault()
    if (!activeChannelId || isSending || isVoicemailSending || !canSubmit) return

    if (pendingVoicemail) {
      const result = await onSendVoicemail?.(
        pendingVoicemail.blob,
        pendingVoicemail.mimeType,
        pendingVoicemail.durationSeconds,
      )
      if (result?.ok !== false) {
        setPendingVoicemail(null)
      }
      return
    }

    await onSubmit?.(event)
  }

  return (
    <footer className="hud-panel relative z-10 shrink-0 border-t border-[color:var(--app-border)] bg-[color:var(--app-surface)]/96 p-4 backdrop-blur-xl">
      <div className="pointer-events-none absolute inset-x-4 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.22),rgba(255,255,255,0.08),transparent)]" />

      {pendingFile ? (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/72 px-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-[color:var(--app-text)]">{pendingFile.name}</p>
            <p className="mt-0.5 text-xs text-[color:var(--app-muted)]">{formatBytes(pendingFile.size)}</p>
          </div>
          <button
            type="button"
            onClick={() => setPendingFile(null)}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] transition hover:text-[color:var(--app-text)]"
            aria-label="Remove file"
            title="Remove file"
          >
            <span className="text-base leading-none">x</span>
          </button>
        </div>
      ) : null}

      {pendingVoicemail ? (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/72 px-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-[color:var(--app-text)]">Voicemail draft</p>
            <p className="mt-0.5 text-xs text-[color:var(--app-muted)]">
              {formatDuration(pendingVoicemail.durationSeconds)} · {formatBytes(pendingVoicemail.size)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPendingVoicemail(null)}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] transition hover:text-[color:var(--app-text)]"
            aria-label="Remove voicemail"
            title="Remove voicemail"
          >
            <span className="text-base leading-none">x</span>
          </button>
        </div>
      ) : null}

      {replyTarget ? (
        <div className="mb-3 flex items-start justify-between gap-3 rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/72 px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-[color:var(--app-accent)]">
              Replying to {replyTarget.userName || 'message'}
            </p>
            <p className="mt-1 truncate text-sm text-[color:var(--app-text)]">
              {replyTarget.preview || 'Message'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClearReply}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] transition hover:text-[color:var(--app-text)]"
            aria-label="Cancel reply"
            title="Cancel reply"
          >
            <span className="text-base leading-none">x</span>
          </button>
        </div>
      ) : null}

      <form className="flex flex-wrap items-center gap-2 sm:flex-nowrap" onSubmit={handleComposerSubmit}>
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleFileSelect}
        />

        <button
          type="button"
          aria-label="Attach file"
          title="Attach file"
          disabled={!activeChannelId || sendLocked}
          onClick={() => fileInputRef.current?.click()}
          className="interactive-chip holo-button order-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-[color:var(--app-text)] hover:border-[color:var(--app-online)]/24 hover:text-[color:var(--app-online)] disabled:opacity-60 sm:order-none sm:h-11 sm:w-11"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21.44 11.05 12.25 20.24a6 6 0 0 1-8.49-8.49l9.2-9.19a4 4 0 1 1 5.65 5.66l-9.2 9.19a2 2 0 0 1-2.82-2.83l8.48-8.48" />
          </svg>
        </button>
        <span className="order-6 hidden shrink-0 text-xs text-[color:var(--app-muted)] sm:inline">Max {formatBytes(fileSizeLimitBytes)}</span>

        <button
          type="button"
          aria-label={recording ? 'Stop recording' : pendingVoicemail ? 'Cancel voicemail' : 'Record voicemail'}
          title={
            canSendVoicemail
              ? recording
                ? 'Stop recording'
                : pendingVoicemail
                  ? 'Cancel voicemail'
                  : 'Record voicemail'
              : 'Voicemail works only in DM'
          }
          disabled={!activeChannelId || Boolean(isVoicemailSending) || sendLocked}
          onClick={() => void toggleVoiceRecord()}
          className={`interactive-chip holo-button relative order-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border text-[color:var(--app-text)] disabled:opacity-60 sm:order-none sm:h-11 sm:w-11 ${
            recording
              ? 'border-[color:var(--app-accent)]/40 bg-[color:var(--app-accent)]/12 text-[color:var(--app-text)] shadow-[0_0_20px_-8px_rgb(var(--app-accent-rgb)/0.3)]'
              : pendingVoicemail
                ? 'border-rose-400/30 bg-rose-400/10 text-rose-200 hover:border-rose-300/45 hover:text-rose-100'
                : 'border-white/10 bg-white/[0.04] hover:border-[color:var(--app-online)]/20 hover:text-[color:var(--app-online)]'
          }`}
        >
          {isVoicemailSending ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
          ) : (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 1 1-6 0V6a3 3 0 0 1 3-3Z" />
              <path d="M19 11a7 7 0 0 1-14 0" />
              <path d="M12 18v3" />
              <path d="M8 21h8" />
            </svg>
          )}
          {recording ? (
            <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-[color:var(--app-accent)] shadow-[0_0_10px_rgb(var(--app-accent-rgb)/0.7)]" />
          ) : null}
        </button>

        <div
          className={`relative order-1 min-w-0 basis-full overflow-hidden rounded-full border bg-[color:var(--app-surface-2)] transition-all duration-300 sm:order-none sm:basis-auto sm:flex-1 ${
            recording
              ? 'border-[color:var(--app-accent)]/40 neon-surface-sweep'
              : hasText || emojiOpen || hasAttachment || pendingVoicemail
                ? 'border-[color:var(--app-accent)]/30'
                : 'border-white/10'
          } ${hasText || emojiOpen || recording || hasAttachment || pendingVoicemail ? 'neon-surface-sweep' : ''}`}
        >
          <span
            className="pointer-events-none absolute inset-y-2 left-2 w-1 rounded-full"
            style={{ background: 'linear-gradient(180deg,rgb(var(--app-accent-rgb) / 0),rgb(var(--app-accent-rgb) / 0.82),rgb(var(--app-accent-rgb) / 0.4),rgb(var(--app-accent-rgb) / 0))' }}
          />
          <div
            className="absolute inset-y-0 left-0 w-16"
            style={{ background: 'radial-gradient(circle_at_left,rgb(var(--app-accent-rgb) / 0.14),transparent 72%)' }}
          />
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                if (!activeChannelId || isSending || !canSubmit) return
                void handleComposerSubmit(event)
              }
            }}
            placeholder={!activeChannelId ? 'First open a DM by username' : sendLocked ? 'You cannot send messages in this group' : 'Message orbit...'}
            disabled={!activeChannelId || isSending || sendLocked}
            className="relative z-10 w-full bg-transparent px-5 py-3 text-sm outline-none placeholder:text-slate-500 disabled:opacity-60"
          />
        </div>

        <div className="relative z-[40]">
          <button
            ref={emojiButtonRef}
            type="button"
            aria-label="Emoji"
            title="Emoji"
            disabled={!activeChannelId || sendLocked}
            onClick={() => setEmojiOpen((open) => !open)}
            className="interactive-chip holo-button order-4 flex h-10 w-10 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-[color:var(--app-text)] hover:border-[color:var(--app-online)]/24 hover:text-[color:var(--app-online)] disabled:opacity-60 sm:order-none sm:h-11 sm:w-11"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M8 15c1.2 1.3 2.5 2 4 2s2.8-.7 4-2" />
              <path d="M9 10h.01" />
              <path d="M15 10h.01" />
            </svg>
          </button>
        </div>

        <MotionButton
          whileTap={{ scale: 0.94 }}
          animate={canSubmit ? { scale: [1, 1.03, 1], boxShadow: ['0 0 0 rgba(0,0,0,0)', '0 0 24px rgb(var(--app-accent-rgb) / 0.28)', '0 0 0 rgba(0,0,0,0)'] } : { scale: 1, boxShadow: '0 0 0 rgba(0,0,0,0)' }}
          transition={{ duration: 0.32, ease: 'easeInOut' }}
          type="submit"
          disabled={!activeChannelId || isSending || !canSubmit}
          className="neon-surface-sweep holo-button order-5 flex h-10 w-10 items-center justify-center rounded-full border border-[color:var(--app-accent)]/22 text-white disabled:opacity-60 sm:order-none sm:h-11 sm:w-11"
          style={{
            background:
              canSubmit
                ? 'linear-gradient(135deg, rgb(var(--app-accent-rgb) / 0.92), rgb(var(--app-accent-rgb) / 0.82))'
                : 'linear-gradient(135deg, rgb(var(--app-accent-rgb) / 0.24), rgb(var(--app-accent-rgb) / 0.14))',
            boxShadow: canSubmit
              ? 'inset 0 1px 0 rgb(255 255 255 / 0.08), 0 14px 28px -20px rgb(var(--app-accent-rgb) / 0.34)'
              : 'inset 0 1px 0 rgb(255 255 255 / 0.04)',
          }}
        >
          {isSending ? '...' : (
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 12 20 4l-4 16-4.5-5.5L4 12Z" />
            </svg>
          )}
        </MotionButton>
      </form>

      {recording ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[color:var(--app-accent)]/35 bg-[color:var(--app-accent)]/12 px-4 py-2.5 text-sm text-[color:var(--app-text)] shadow-[0_0_28px_-12px_rgb(var(--app-accent-rgb)/0.28)]">
          <span className="flex items-center gap-2 font-semibold">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[color:var(--app-accent)] opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[color:var(--app-accent)]" />
            </span>
            Recording
          </span>
          <span className="tabular-nums text-rose-200/90">{recordSeconds}s · tap mic again to finish</span>
        </div>
      ) : null}

      {hint ? (
        <p className="mt-2 rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-3 py-2 text-xs leading-relaxed text-[color:var(--app-muted)]">
          {hint}
        </p>
      ) : null}

      {sendLocked ? (
        <p className="mt-2 rounded-xl border border-amber-400/20 bg-amber-400/8 px-3 py-2 text-xs leading-relaxed text-amber-200">
          You cannot send messages in this group right now.
        </p>
      ) : null}

      {(draft.trim() || pendingFile || pendingVoicemail) ? (
        <div className="mt-2 flex items-center gap-2 text-[0.68rem] text-[color:var(--app-accent)]">
          <span>You are typing</span>
          <span className="typing-wave">
            <span />
            <span />
            <span />
            <span />
          </span>
        </div>
      ) : null}

      {error ? <p className="mt-2 text-xs text-[color:var(--app-muted)]">{error}</p> : null}

      {emojiOpen && activeChannelId && emojiMenuStyle && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={emojiMenuRef}
              className="fixed z-[220] grid grid-cols-4 gap-2 rounded-3xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-3 shadow-[0_24px_64px_-26px_rgba(0,0,0,0.45)] backdrop-blur-2xl"
              style={emojiMenuStyle}
            >
              {EMOJI_SET.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    setDraft((current) => `${current}${emoji}`)
                    setEmojiOpen(false)
                  }}
                  className="interactive-chip flex h-10 w-10 items-center justify-center rounded-2xl text-lg hover:bg-white/8"
                >
                  {emoji}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </footer>
  )
}
