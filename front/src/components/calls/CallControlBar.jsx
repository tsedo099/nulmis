import { useCallback, useState } from 'react'
import { Room } from 'livekit-client'
import { useLocalParticipant, useRoomContext } from '@livekit/components-react'
import { useChatStore } from '../../stores/chatStore'
import { useTranslation } from '../../lib/i18n'

/**
 * Дуудлагын доод тал: дэлгэц хуваалцах, таслах, камер солих (видео горимд).
 */
export function CallControlBar({ videoEnabled, channelId, roomName, mode }) {
  const { t } = useTranslation()
  const room = useRoomContext()
  const { localParticipant } = useLocalParticipant()
  const [busy, setBusy] = useState(null)
  const [errorHint, setErrorHint] = useState('')

  const screenOn = Boolean(localParticipant?.isScreenShareEnabled)

  const toggleScreenShare = useCallback(async () => {
    if (!localParticipant) return
    setErrorHint('')
    setBusy('screen')
    try {
      await localParticipant.setScreenShareEnabled(!localParticipant.isScreenShareEnabled)
    } catch (err) {
      setErrorHint(err instanceof Error ? err.message : t('calls.controls.screenShareFailed'))
    } finally {
      setBusy(null)
    }
  }, [localParticipant, t])

  const hangUp = useCallback(() => {
    // Caller hangup → notify the other side to close incoming popup (if still ringing).
    if (channelId && roomName) {
      useChatStore.getState().emitCallCancel({
        channelId,
        roomName,
        mode: mode === 'audio' ? 'audio' : 'video',
      })
    }
    void room?.disconnect(true)
  }, [room, channelId, roomName, mode])

  const switchCamera = useCallback(async () => {
    if (!room || !videoEnabled) return
    setErrorHint('')
    setBusy('camera')
    try {
      const devices = await Room.getLocalDevices('videoinput', true)
      const usable = devices.filter((d) => d.deviceId)
      if (usable.length < 2) {
        setErrorHint(t('calls.controls.noOtherCamera'))
        return
      }
      const currentId = room.getActiveDevice('videoinput')
      const idx = Math.max(0, usable.findIndex((d) => d.deviceId === currentId))
      const next = usable[(idx + 1) % usable.length]
      await room.switchActiveDevice('videoinput', next.deviceId)
    } catch (err) {
      setErrorHint(err instanceof Error ? err.message : t('calls.controls.switchCameraFailed'))
    } finally {
      setBusy(null)
    }
  }, [room, videoEnabled, t])

  const btnClass =
    'flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-white transition hover:bg-white/18 disabled:cursor-not-allowed disabled:opacity-40'

  return (
    <div className="border-t border-white/10 bg-black/55 px-4 py-3 backdrop-blur-md">
      <div className="mx-auto flex max-w-md items-center justify-center gap-4">
        <button
          type="button"
          className={`${btnClass} ${screenOn ? 'border-emerald-400/50 bg-emerald-500/25' : ''}`}
          aria-label={screenOn ? t('calls.controls.screenShareStop') : t('calls.controls.screenShare')}
          title={screenOn ? t('calls.controls.screenShareStop') : t('calls.controls.screenShare')}
          disabled={busy === 'screen' || !localParticipant}
          onClick={() => void toggleScreenShare()}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-6 w-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <rect x="2" y="3" width="20" height="14" rx="2" />
            <path d="M8 21h8M12 17v4" />
          </svg>
        </button>

        <button
          type="button"
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-red-400/40 bg-red-600/85 text-white shadow-[0_8px_24px_-8px_rgba(220,38,38,0.55)] transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={t('calls.controls.hangUp')}
          title={t('calls.controls.hangUp')}
          disabled={!room}
          onClick={hangUp}
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
            <path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
          </svg>
        </button>

        <button
          type="button"
          className={btnClass}
          aria-label={t('calls.controls.switchCamera')}
          title={videoEnabled ? t('calls.controls.switchCamera') : t('calls.controls.videoOnly')}
          disabled={!videoEnabled || busy === 'camera' || !room}
          onClick={() => void switchCamera()}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-6 w-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M20 10a8 8 0 0 0-14.32-4.5M4 14a8 8 0 0 0 14.32 4.5" />
            <path d="M4 4v4h4M20 20v-4h-4" />
            <rect x="8" y="7" width="8" height="10" rx="1.5" />
          </svg>
        </button>
      </div>
      {errorHint ? <p className="mt-2 text-center text-xs text-amber-200/90">{errorHint}</p> : null}
    </div>
  )
}

