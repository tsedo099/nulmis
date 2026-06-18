import { AnimatePresence, motion } from 'framer-motion'
import { useCallback, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useChatStore } from '../../stores/chatStore'
import { useTranslation } from '../../lib/i18n'
import {
  resumeIncomingCallAudio,
  startIncomingCallRing,
  stopIncomingCallRing,
} from '../../lib/incomingCallRing'

const NOTIFICATION_TAG = 'incoming-call'

let notificationPermissionAsked = false

function callerLabel(call, t) {
  const u = call?.fromUsername || call?.fromEmail
  if (u) return u
  return t('calls.incoming.someone')
}

function callerInitial(call, t) {
  return callerLabel(call, t).trim().slice(0, 1).toUpperCase() || '?'
}

export function IncomingCallOverlay() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const incomingCall = useChatStore((s) => s.incomingCall)
  const clearIncomingCall = useChatStore((s) => s.clearIncomingCall)
  const emitCallDecline = useChatStore((s) => s.emitCallDecline)
  const enqueuePostCallNavigation = useChatStore((s) => s.enqueuePostCallNavigation)
  const notificationRef = useRef(null)

  const dismissNotification = useCallback(() => {
    try {
      notificationRef.current?.close?.()
    } catch {
      // ignore
    }
    notificationRef.current = null
  }, [])

  const handleDecline = useCallback((reason = 'decline') => {
    const cur = useChatStore.getState().incomingCall
    stopIncomingCallRing()
    dismissNotification()
    if (cur?.fromUserId && cur?.channelId) {
      emitCallDecline({
        callerUserId: cur.fromUserId,
        roomName: cur.roomName,
        channelId: cur.channelId,
        mode: cur.mode === 'audio' ? 'audio' : 'video',
      })
    }
    if (cur?.roomName) {
      const msg = reason === 'timeout' ? t('calls.incoming.missedCall') : t('calls.incoming.declinedCall')
      enqueuePostCallNavigation({
        roomName: cur.roomName,
        message: msg,
        targetChannelId: cur.channelId ?? null,
        callSession: {
          mode: cur.mode === 'audio' ? 'audio' : 'video',
          durationMs: 0,
          outcome: 'declined_self',
        },
      })
    }
    clearIncomingCall()
  }, [clearIncomingCall, dismissNotification, emitCallDecline, enqueuePostCallNavigation, t])

  const handleAccept = useCallback(() => {
    const cur = useChatStore.getState().incomingCall
    if (!cur?.roomName) return
    stopIncomingCallRing()
    dismissNotification()
    const mode = cur.mode === 'audio' ? 'audio' : 'video'
    const room = encodeURIComponent(cur.roomName)
    clearIncomingCall()
    const ch = cur.channelId ? `&ch=${encodeURIComponent(cur.channelId)}` : ''
    navigate(`/calls?mode=${mode}&room=${room}&join=1${ch}`)
  }, [clearIncomingCall, dismissNotification, navigate])

  useEffect(() => {
    if (!incomingCall?.roomName) {
      stopIncomingCallRing()
      dismissNotification()
      return undefined
    }

    // Ring for up to 60 seconds; then treat as missed/declined.
    startIncomingCallRing({ maxDurationMs: 60_000 })
    const timeoutId = window.setTimeout(() => {
      const cur = useChatStore.getState().incomingCall
      if (!cur?.roomName) return
      handleDecline('timeout')
    }, 60_000)

    const name = callerLabel(incomingCall, t)
    const title = t('calls.incoming.title')
    const kindLabel =
      incomingCall.mode === 'audio' ? t('calls.incoming.audio') : t('calls.incoming.video')

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      dismissNotification()
      try {
        const n = new Notification(title, {
          body: `${name} — ${kindLabel}`,
          icon: incomingCall.fromProfileImageUrl || '/favicon.svg',
          badge: '/favicon.svg',
          tag: NOTIFICATION_TAG,
          requireInteraction: true,
        })
        notificationRef.current = n
        n.onclick = () => {
          window.focus()
          try {
            n.close()
          } catch {
            // ignore
          }
          stopIncomingCallRing()
          const cur = useChatStore.getState().incomingCall
          if (!cur?.roomName) return
          const m = cur.mode === 'audio' ? 'audio' : 'video'
          const ch = cur.channelId ? `&ch=${encodeURIComponent(cur.channelId)}` : ''
          useChatStore.getState().clearIncomingCall()
          navigate(`/calls?mode=${m}&room=${encodeURIComponent(cur.roomName)}&join=1${ch}`)
        }
      } catch {
        // ignore
      }
    } else if (
      typeof Notification !== 'undefined' &&
      Notification.permission === 'default' &&
      !notificationPermissionAsked
    ) {
      notificationPermissionAsked = true
      void Notification.requestPermission().catch(() => {})
    }

    return () => {
      window.clearTimeout(timeoutId)
      stopIncomingCallRing()
      dismissNotification()
    }
  }, [incomingCall, dismissNotification, t, navigate, handleDecline])

  const open = Boolean(incomingCall?.roomName)
  const name = open ? callerLabel(incomingCall, t) : ''
  const modeLabel = incomingCall?.mode === 'audio' ? t('calls.incoming.audio') : t('calls.incoming.video')

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="incoming-call"
          role="dialog"
          aria-modal="true"
          aria-labelledby="incoming-call-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onPointerDown={() => void resumeIncomingCallAudio()}
        >
          <motion.div
            initial={{ scale: 0.92, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.96, opacity: 0 }}
            transition={{ type: 'spring', damping: 24, stiffness: 320 }}
            className="relative w-full max-w-[22rem] overflow-hidden rounded-[2rem] border border-white/12 bg-[linear-gradient(165deg,rgba(32,28,72,0.98),rgba(14,18,40,0.99))] p-6 shadow-[0_24px_80px_-24px_rgba(0,0,0,0.85)]"
          >
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_0%,rgba(122,92,255,0.22),transparent_45%)]" />
            <div className="relative text-center">
              <div className="mx-auto mb-4 flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[linear-gradient(145deg,rgba(122,92,255,0.95),rgba(88,101,242,0.85))] text-3xl font-bold text-white shadow-[0_0_40px_-8px_rgba(122,92,255,0.65)]">
                {incomingCall?.fromProfileImageUrl ? (
                  <img src={incomingCall.fromProfileImageUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  callerInitial(incomingCall, t)
                )}
              </div>
              <p id="incoming-call-title" className="text-lg font-bold text-white">
                {t('calls.incoming.title')}
              </p>
              <p className="mt-2 text-base font-semibold text-white/95">{name}</p>
              <p className="mt-1 text-sm text-white/60">
                {modeLabel} · {t('calls.incoming.room')}:{' '}
                <span className="font-mono text-xs text-white/80">{incomingCall.roomName}</span>
              </p>
              <p className="mt-3 text-[0.65rem] uppercase tracking-[0.14em] text-white/35">{t('calls.incoming.soundHint')}</p>
            </div>

            <div className="relative mt-8 flex items-center justify-center gap-8">
              <button
                type="button"
                onClick={() => {
                  void resumeIncomingCallAudio()
                  handleDecline()
                }}
                className="flex h-16 w-16 items-center justify-center rounded-full border border-red-400/35 bg-red-500 text-white shadow-[0_0_28px_rgba(239,68,68,0.3)] transition hover:scale-105"
                aria-label={t('calls.incoming.decline')}
                title={t('calls.incoming.decline')}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-7 w-7 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 8c3-3 6-4.5 9-4.5S18 5 21 8" />
                  <path d="M7 12l-2 2" />
                  <path d="M5 12l2 2" />
                  <path d="M17 12l-2 2" />
                  <path d="M15 12l2 2" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => {
                  void resumeIncomingCallAudio()
                  handleAccept()
                }}
                className="flex h-16 w-16 items-center justify-center rounded-full border border-emerald-400/40 bg-emerald-500 text-white shadow-[0_0_28px_rgba(16,185,129,0.32)] transition hover:scale-105"
                aria-label={t('calls.incoming.accept')}
                title={t('calls.incoming.accept')}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-7 w-7 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.63 2.61a2 2 0 0 1-.45 2.11L8 9.91a16 16 0 0 0 6.09 6.09l1.47-1.29a2 2 0 0 1 2.11-.45c.83.3 1.71.51 2.61.63A2 2 0 0 1 22 16.92z" />
                </svg>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

