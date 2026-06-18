import { useEffect, useMemo, useRef, useState } from 'react'
import { clsx } from 'clsx'
import { motion } from 'framer-motion'
import { normalizeAppError } from '../../lib/apiClient'
import { postAiChat } from '../../lib/aiSearchApi'
import { useAuthStore } from '../../stores/authStore'
import { isSubscriptionActive } from '../../lib/subscription'

const DEFAULT_MAX_AI_FILE_SIZE_BYTES = 25 * 1024 * 1024
const SUBSCRIBER_MAX_AI_FILE_SIZE_BYTES = 500 * 1024 * 1024
const widgetSessionCache = new Map()

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** power
  return `${value >= 10 || power === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[power]}`
}

function getSessionKey(sessionId) {
  return sessionId || 'connect-ai-chat-default'
}

function getCachedSession(sessionKey) {
  return (
    widgetSessionCache.get(sessionKey) || {
      input: '',
      history: [],
      pendingFile: null,
      error: '',
    }
  )
}

function persistSession(sessionKey, snapshot) {
  widgetSessionCache.set(sessionKey, snapshot)
}

function buildMessagePayload(input, pendingFile) {
  const trimmed = input.trim()
  if (!pendingFile) return trimmed

  const fileNote = [
    '[Attached file]',
    `Name: ${pendingFile.name}`,
    `Size: ${formatBytes(pendingFile.size)}`,
    `Type: ${pendingFile.type || 'application/octet-stream'}`,
  ].join('\n')

  return trimmed ? `${trimmed}\n\n${fileNote}` : fileNote
}

function mapHistoryForApi(history) {
  return history.map((entry) => ({
    role: entry.role,
    content: entry.content,
  }))
}

function formatResetTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('mn-MN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function AIChatWidget({
  compact = false,
  title = 'AI Chat Bot',
  description = '',
  sessionId = 'connect-ai-chat-default',
  showClose = false,
  onClose,
  className = '',
}) {
  const currentUser = useAuthStore((s) => s.user)
  const hasActiveSubscription = isSubscriptionActive(currentUser)
  const fileSizeLimitBytes = hasActiveSubscription ? SUBSCRIBER_MAX_AI_FILE_SIZE_BYTES : DEFAULT_MAX_AI_FILE_SIZE_BYTES
  const sessionKey = getSessionKey(sessionId)
  const initialSession = useMemo(() => getCachedSession(sessionKey), [sessionKey])
  const [input, setInput] = useState(initialSession.input)
  const [history, setHistory] = useState(initialSession.history)
  const [pendingFile, setPendingFile] = useState(initialSession.pendingFile)
  const [error, setError] = useState(initialSession.error)
  const [isSending, setIsSending] = useState(false)
  const [quota, setQuota] = useState(null)
  const fileInputRef = useRef(null)
  const scrollViewportRef = useRef(null)

  useEffect(() => {
    const snapshot = getCachedSession(sessionKey)
    setInput(snapshot.input)
    setHistory(snapshot.history)
    setPendingFile(snapshot.pendingFile)
    setError(snapshot.error)
  }, [sessionKey])

  useEffect(() => {
    persistSession(sessionKey, {
      input,
      history,
      pendingFile,
      error,
    })
  }, [error, history, input, pendingFile, sessionKey])

  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return
    viewport.scrollTop = viewport.scrollHeight
  }, [history])

  const canSend = Boolean(input.trim() || pendingFile) && !isSending

  async function handleSubmit(event) {
    event?.preventDefault?.()
    if (!canSend) return

    const attachmentFile = pendingFile
    const userText = input.trim()
    const payloadMessage = buildMessagePayload(input, attachmentFile)
    const optimisticUserEntry = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: userText || (attachmentFile ? `Attached file: ${attachmentFile.name}` : ''),
      attachment: attachmentFile
        ? {
            name: attachmentFile.name,
            size: attachmentFile.size,
            type: attachmentFile.type || 'application/octet-stream',
          }
        : null,
    }

    const nextHistory = [...history, optimisticUserEntry]
    setHistory(nextHistory)
    setInput('')
    setPendingFile(null)
    setError('')
    setIsSending(true)

    try {
      const response = await postAiChat({
        message: payloadMessage,
        session_id: sessionKey,
        history_limit: 10,
        history: mapHistoryForApi(nextHistory),
      })
      setQuota(response?.quota ?? null)

      const answer =
        typeof response?.answer === 'string' && response.answer.trim()
          ? response.answer.trim()
          : 'AI хариу өгөөгүй байна.'

      setHistory((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: answer,
        },
      ])
    } catch (caughtError) {
      const normalized = normalizeAppError(caughtError, 'AI message send failed')
      setHistory((current) => current.filter((entry) => entry.id !== optimisticUserEntry.id))
      setInput(userText)
      setPendingFile(attachmentFile)
      setQuota(normalized.details ?? quota)
      setError(normalized.message)
    } finally {
      setIsSending(false)
    }
  }

  function handleKeyDown(event) {
    if (event.nativeEvent?.isComposing) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void handleSubmit(event)
    }
  }

  function handleSelectFile(event) {
    const file = event.target.files?.[0] || null
    event.target.value = ''
    if (!file) return

    if (file.size > fileSizeLimitBytes) {
      setError(`Файл ${formatBytes(fileSizeLimitBytes)}-аас ихгүй байх ёстой.`)
      return
    }

    setPendingFile(file)
    setError('')
  }

  return (
    <section className={clsx('flex min-h-0 flex-col', compact ? 'h-full' : '', className)}>
      <div className="flex items-start justify-between gap-3 border-b border-[color:var(--app-border)] px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[1.05rem] font-semibold text-[color:var(--app-text)]">{title}</h3>
            <span className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-2 py-0.5 text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
              Agent
            </span>
          </div>
          {description ? (
            <p className="mt-1 text-sm leading-6 text-[color:var(--app-muted)]">{description}</p>
          ) : null}
        </div>
        {showClose ? (
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] text-[color:var(--app-muted)] transition hover:text-[color:var(--app-text)]"
            aria-label="Back"
            title="Back"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
        ) : null}
      </div>

      <div ref={scrollViewportRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {history.length === 0 ? (
          <div className="rounded-[1.6rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/72 p-5">
            <p className="text-sm font-semibold text-[color:var(--app-text)]">No conversation yet</p>
            <p className="mt-2 text-sm leading-6 text-[color:var(--app-muted)]">
              Prompt бичих эсвэл файл attach хийгээд асуултаа илгээнэ үү.
            </p>
          </div>
        ) : (
          history.map((entry) => (
            <motion.div
              key={entry.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className={clsx(
                'rounded-[1.4rem] border px-4 py-3 text-sm leading-6',
                entry.role === 'assistant'
                  ? 'border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/70 text-[color:var(--app-text)]'
                  : 'ml-auto max-w-[92%] border-[color:var(--app-accent)]/22 bg-[color:var(--app-accent)]/10 text-[color:var(--app-text)]',
              )}
            >
              {entry.attachment ? (
                <div className="mb-2 rounded-2xl border border-[color:var(--app-border)] bg-black/15 px-3 py-2 text-xs text-[color:var(--app-muted)]">
                  <p className="truncate font-medium text-[color:var(--app-text)]">{entry.attachment.name}</p>
                  <p className="mt-1">{formatBytes(entry.attachment.size)}</p>
                </div>
              ) : null}
              <p className="whitespace-pre-wrap">{entry.content}</p>
            </motion.div>
          ))
        )}
      </div>

      <div className="border-t border-[color:var(--app-border)] px-4 py-4">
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

        {error ? (
          <p className="mb-3 rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-3 py-2 text-xs leading-5 text-[color:var(--app-muted)]">
            {error}
          </p>
        ) : null}

        {!hasActiveSubscription && quota?.isUnlimited !== true ? (
          <p className="mb-3 rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-3 py-2 text-xs leading-5 text-[color:var(--app-muted)]">
            {typeof quota?.remaining === 'number'
              ? `Free trial: ${quota.remaining} асуулт үлдсэн.`
              : 'Free trial: 24 цагт 3 асуулт.'}
            {quota?.resetAt ? ` Reset: ${formatResetTime(quota.resetAt)}` : ''}
          </p>
        ) : hasActiveSubscription ? (
          <p className="mb-3 rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-3 py-2 text-xs leading-5 text-[color:var(--app-muted)]">
            Subscription active: unlimited AI requests.
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-3">
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            rows={compact ? 3 : 4}
            enterKeyHint="send"
            placeholder="Ask the chatbot something..."
            className="min-h-[7.5rem] w-full resize-none rounded-[1.5rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/70 px-4 py-3 text-sm text-[color:var(--app-text)] outline-none placeholder:text-slate-500 focus:border-[color:var(--app-accent)]/28"
          />

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={handleSelectFile}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] text-[color:var(--app-text)] transition hover:border-[color:var(--app-accent)]/22"
                aria-label="Attach file"
                title="Attach file"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21.44 11.05 12.25 20.24a6 6 0 0 1-8.49-8.49l9.2-9.19a4 4 0 1 1 5.65 5.66l-9.2 9.19a2 2 0 0 1-2.82-2.83l8.48-8.48" />
                </svg>
              </button>
              <span className="text-xs text-[color:var(--app-muted)]">Max {formatBytes(fileSizeLimitBytes)}</span>
            </div>

            <button
              type="submit"
              disabled={!canSend}
              className="rounded-full border border-[color:var(--app-accent)]/24 bg-[color:var(--app-accent)]/90 px-4 py-2.5 text-sm font-semibold text-[color:var(--app-accent-contrast)] transition disabled:opacity-50"
            >
              {isSending ? 'Sending...' : 'Send'}
            </button>
          </div>
        </form>
      </div>
    </section>
  )
}
