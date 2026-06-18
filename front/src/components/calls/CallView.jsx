import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { LiveKitRoom } from '@livekit/components-react'
import { DisconnectReason } from 'livekit-client'
import { APP_CONFIG, getRequiredConfigValue, normalizeNetworkError } from '../../lib/appConfig'
import { notifySessionExpired } from '../../lib/apiClient'
import { ensureChatCsrf, getChatCsrfToken } from '../../lib/csrfClient'
import { callEndMessageFromDisconnectReason } from '../../lib/callSessionUtils'
import { useAuthStore } from '../../stores/authStore'
import { useChatStore } from '../../stores/chatStore'
import { useTranslation } from '../../lib/i18n'
import { AudioCallLayout } from './AudioCallLayout'
import { CallControlBar } from './CallControlBar'
import { CallParticipantLeftBridge } from './CallParticipantLeftBridge'
import { CallSessionBridge } from './CallSessionBridge'
import { VideoCallPrimaryLayout } from './VideoCallPrimaryLayout'

const chatApiBase = getRequiredConfigValue(APP_CONFIG.chatApiBaseUrl, 'Chat API base URL')

export function CallView() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const modeFromQuery = searchParams.get('mode')
  const roomFromQuery = searchParams.get('room')
  const joinFromQuery = searchParams.get('join') === '1'
  const channelIdFromQuery = searchParams.get('ch')?.trim() ?? ''
  const [mode, setMode] = useState(modeFromQuery === 'audio' ? 'audio' : 'video')
  const [roomName, setRoomName] = useState(roomFromQuery || '')
  const [url, setUrl] = useState(() => APP_CONFIG.livekitUrl || '')
  const [token, setToken] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [connect, setConnect] = useState(false)
  const autoJoinStarted = useRef(false)
  const callStartTimeRef = useRef(null)
  const roomNameRef = useRef('')
  const modeRef = useRef('video')
  const targetChannelIdRef = useRef('')
  const endingDueToRemoteRef = useRef(false)

  const effectiveRoomName = useMemo(() => roomName.trim(), [roomName])

  useEffect(() => {
    // Token бэлэн болоод connect=true болсон мөчийг эхлэл гэж авъя (өрөө бүрэн холбогдохоос өмнө байж болно).
    if (connect && url && token && callStartTimeRef.current == null) {
      callStartTimeRef.current = Date.now()
    }
  }, [connect, url, token])

  useEffect(() => {
    roomNameRef.current = effectiveRoomName
  }, [effectiveRoomName])

  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  useEffect(() => {
    targetChannelIdRef.current = channelIdFromQuery
  }, [channelIdFromQuery])

  useEffect(() => {
    const nextMode = modeFromQuery === 'audio' ? 'audio' : 'video'
    const nextRoom = roomFromQuery?.trim() ?? ''
    setMode(nextMode)
    if (nextRoom) setRoomName(nextRoom)
  }, [modeFromQuery, roomFromQuery])

  useEffect(() => {
    autoJoinStarted.current = false
  }, [joinFromQuery, modeFromQuery, roomFromQuery])

  const joinCall = useCallback(async () => {
    setError('')
    if (!effectiveRoomName) {
      setError(t('calls.roomRequired'))
      return
    }

    setStatus(t('calls.requestingToken'))
    setConnect(false)

    try {
      await ensureChatCsrf().catch(() => {})
      const csrf = getChatCsrfToken()
      const headers = { 'Content-Type': 'application/json' }
      if (csrf) headers['X-CSRF-Token'] = csrf

      let response
      try {
        response = await fetch(`${chatApiBase}/calls/token`, {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            roomName: effectiveRoomName || undefined,
            mode,
          }),
        })
      } catch (networkError) {
        throw new Error(normalizeNetworkError(networkError, 'Calls API'))
      }

      const payload = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (response.status === 401) {
          notifySessionExpired(
            payload?.message || payload?.error || t('calls.sessionExpired'),
          )
          setError(t('calls.sessionExpired'))
          navigate('/auth', { replace: true })
          return
        }
        throw new Error(payload?.message || payload?.error || t('calls.tokenFailed'))
      }

      if (!payload?.token || !payload?.serverUrl) {
        throw new Error(t('calls.invalidTokenResponse'))
      }

      setToken(payload.token)
      setUrl(payload.serverUrl)
      setStatus(t('calls.connectingTo', { room: payload.roomName || effectiveRoomName }))
      setConnect(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('calls.connectionFailed'))
      setStatus('')
    }
  }, [effectiveRoomName, mode, navigate, t])

  useEffect(() => {
    if (!joinFromQuery || !user || !effectiveRoomName) return
    if (autoJoinStarted.current) return
    autoJoinStarted.current = true
    void joinCall()
  }, [joinFromQuery, user, effectiveRoomName, joinCall])

  // Note: Invite link is generated from chat entry points.

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[color:var(--app-bg)] p-4">
      <div className="min-h-[420px] flex-1 overflow-hidden rounded-2xl border border-[color:var(--app-border)] bg-black/80 shadow-[var(--shadow-float)]">
        {connect && url && token ? (
          <LiveKitRoom
            serverUrl={url}
            token={token}
            connect
            audio
            video={mode === 'video'}
            onDisconnected={(reason) => {
              const started = callStartTimeRef.current
              callStartTimeRef.current = null
              const durationMs = started != null ? Date.now() - started : 0
              const store = useChatStore.getState()
              const rn = roomNameRef.current
              if (store.consumeLiveKitPostCallSuppressionIfMatch(rn)) {
                setConnect(false)
                setStatus('')
                return
              }
              const r = reason ?? DisconnectReason.CLIENT_INITIATED
              const tc = targetChannelIdRef.current?.trim()
              store.enqueuePostCallNavigation({
                roomName: rn,
                message: '',
                targetChannelId: tc || undefined,
                callSession: {
                  mode: modeRef.current === 'audio' ? 'audio' : 'video',
                  durationMs,
                  outcome: endingDueToRemoteRef.current
                    ? 'peer_left'
                    : r === DisconnectReason.CLIENT_INITIATED
                      ? 'hangup'
                      : 'disconnect',
                },
              })
              endingDueToRemoteRef.current = false
              setConnect(false)
              setStatus('')
            }}
            onMediaDeviceFailure={(failure, kind) => {
              const label =
                kind === 'audioinput' ? t('calls.mic') : kind === 'videoinput' ? t('calls.camera') : t('calls.device')
              setError(
                failure
                  ? t('calls.deviceError', { label, detail: String(failure) })
                  : t('calls.deviceUnavailable', { label }),
              )
            }}
            data-lk-theme="default"
            className="flex h-full min-h-[min(70vh,520px)] flex-col [&_.lk-audio-conference]:min-h-0 [&_.lk-audio-conference]:flex-1"
          >
            <div className="flex min-h-0 flex-1 flex-col">
              <CallSessionBridge
                onRoomConnected={() => {
                  callStartTimeRef.current = Date.now()
                }}
              />
              <CallParticipantLeftBridge endingDueToRemoteRef={endingDueToRemoteRef} />
              <div className="min-h-0 flex-1 overflow-hidden">
                {mode === 'video' ? <VideoCallPrimaryLayout /> : <AudioCallLayout />}
              </div>
              <CallControlBar
                videoEnabled={mode === 'video'}
                channelId={channelIdFromQuery}
                roomName={effectiveRoomName}
                mode={mode}
              />
            </div>
          </LiveKitRoom>
        ) : (
          <div className="flex h-full min-h-[320px] items-center justify-center p-8 text-center text-sm text-white/70">
            {t('calls.preparing')}
          </div>
        )}
      </div>
      {status && !connect ? <p className="mt-2 text-center text-xs text-emerald-300">{status}</p> : null}
      {error && !connect ? <p className="mt-2 text-center text-xs text-red-300">{error}</p> : null}
    </div>
  )
}
