import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Track } from 'livekit-client'
import { RoomAudioRenderer, useTracks, VideoTrack } from '@livekit/components-react'
import { useTranslation } from '../../lib/i18n'

const PIP_W = 288
const PIP_H = Math.round((PIP_W * 9) / 16)
const MARGIN = 12
/** Ихээх чирсэн бол даралт гэж үзэхгүй */
const TAP_MAX_MOVE_PX = 8

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max)
}

function isScreenShare(ref) {
  return ref.source === Track.Source.ScreenShare
}

/**
 * Дэлгэц хуваалцах → гол дэлгэц. Камер: нөгөө тал/та солих (жижиг PiP дарвал).
 */
export function VideoCallPrimaryLayout() {
  const { t } = useTranslation()
  const containerRef = useRef(null)
  const pipInitializedRef = useRef(false)
  const pipPosRef = useRef({ x: MARGIN, y: MARGIN })
  const [pipPos, setPipPos] = useState({ x: MARGIN, y: MARGIN })
  /** true: нөгөө тал том, та жижиг. false: та том, нөгөө тал жижиг — зөвхөн камерын горимд */
  const [remoteIsMain, setRemoteIsMain] = useState(true)
  const pointerRef = useRef(null)

  const tracks = useTracks(
    [
      { source: Track.Source.ScreenShare, withPlaceholder: false },
      { source: Track.Source.Camera, withPlaceholder: true },
    ],
    { onlySubscribed: false },
  )

  const localCam = tracks.find((t) => t.participant.isLocal && !isScreenShare(t))
  const remoteCams = tracks.filter((t) => !t.participant.isLocal && !isScreenShare(t))
  const primaryRemoteCam = remoteCams[0] ?? null

  const remoteSS = tracks.find((t) => !t.participant.isLocal && isScreenShare(t))
  const localSS = tracks.find((t) => t.participant.isLocal && isScreenShare(t))

  const mainIsScreen = Boolean(remoteSS || localSS)

  const hasRemoteCam = primaryRemoteCam != null
  const showCamPip = Boolean(hasRemoteCam && localCam)
  const mainTrack = mainIsScreen
    ? remoteSS ?? localSS
    : showCamPip
      ? remoteIsMain
        ? primaryRemoteCam
        : localCam
      : localCam ?? primaryRemoteCam

  const pipTrack = mainIsScreen
    ? localCam ?? null
    : showCamPip
      ? remoteIsMain
        ? localCam
        : primaryRemoteCam
      : null

  const pipLabel = useMemo(() => {
    if (mainIsScreen) return localCam ? t('calls.video.labelCamera') : ''
    return remoteIsMain ? t('calls.video.labelYou') : t('calls.video.labelRemote')
  }, [mainIsScreen, localCam, remoteIsMain, t])

  useEffect(() => {
    pipPosRef.current = pipPos
  }, [pipPos])

  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return

    const sync = () => {
      const r = el.getBoundingClientRect()
      const maxX = Math.max(MARGIN, r.width - PIP_W - MARGIN)
      const maxY = Math.max(MARGIN, r.height - PIP_H - MARGIN)
      setPipPos((prev) => {
        if (!pipInitializedRef.current) {
          pipInitializedRef.current = true
          const next = { x: maxX, y: MARGIN }
          pipPosRef.current = next
          return next
        }
        const next = {
          x: clamp(prev.x, MARGIN, maxX),
          y: clamp(prev.y, MARGIN, maxY),
        }
        pipPosRef.current = next
        return next
      })
    }

    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const onPipPointerDown = useCallback((e) => {
    e.preventDefault()
    e.stopPropagation()
    pointerRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pipPosRef.current.x,
      originY: pipPosRef.current.y,
      dragged: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }, [])

  const onPipPointerMove = useCallback((e) => {
    const p = pointerRef.current
    if (!p || !containerRef.current) return
    const dx = e.clientX - p.startX
    const dy = e.clientY - p.startY
    if (Math.abs(dx) > TAP_MAX_MOVE_PX || Math.abs(dy) > TAP_MAX_MOVE_PX) {
      p.dragged = true
    }
    if (!p.dragged) return

    const rect = containerRef.current.getBoundingClientRect()
    let nx = p.originX + dx
    let ny = p.originY + dy
    nx = clamp(nx, MARGIN, rect.width - PIP_W - MARGIN)
    ny = clamp(ny, MARGIN, rect.height - PIP_H - MARGIN)
    const next = { x: nx, y: ny }
    pipPosRef.current = next
    setPipPos(next)
  }, [])

  const onPipPointerUp = useCallback(
    (e) => {
      const p = pointerRef.current
      pointerRef.current = null
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // ignore
      }
      if (!p) return
      const dx = e.clientX - p.startX
      const dy = e.clientY - p.startY
      const smallMove = Math.abs(dx) <= TAP_MAX_MOVE_PX && Math.abs(dy) <= TAP_MAX_MOVE_PX
      if (smallMove && !p.dragged && !mainIsScreen) {
        setRemoteIsMain((v) => !v)
      }
    },
    [mainIsScreen],
  )

  const showPip = Boolean(pipTrack)

  const mainVideoClass = mainIsScreen
    ? 'h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:bg-black [&_video]:object-contain'
    : 'h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover'

  return (
    <div ref={containerRef} className="relative h-full min-h-[240px] w-full bg-black">
      <RoomAudioRenderer />

      {mainTrack ? (
        <div className="absolute inset-0">
          <VideoTrack trackRef={mainTrack} className={mainVideoClass} />
        </div>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-white/50">
          {t('calls.video.cameraOff')}
        </div>
      )}

      {showPip && pipTrack && (
        <div
          role="button"
          tabIndex={0}
          aria-label={
            mainIsScreen
              ? t('calls.video.pipHintScreen', { label: pipLabel || t('calls.video.labelSmall') })
              : t('calls.video.pipHintSwap', { label: pipLabel })
          }
          onKeyDown={(ev) => {
            if (mainIsScreen) return
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault()
              setRemoteIsMain((v) => !v)
            }
          }}
          className="absolute z-20 cursor-grab touch-none overflow-hidden rounded-xl border-2 border-white/30 bg-black/60 shadow-[0_8px_32px_rgba(0,0,0,0.5)] outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-white/40"
          style={{
            width: PIP_W,
            height: PIP_H,
            left: pipPos.x,
            top: pipPos.y,
          }}
          onPointerDown={onPipPointerDown}
          onPointerMove={onPipPointerMove}
          onPointerUp={onPipPointerUp}
          onPointerCancel={onPipPointerUp}
        >
          <VideoTrack
            trackRef={pipTrack}
            className="pointer-events-none h-full w-full select-none [&_video]:h-full [&_video]:w-full [&_video]:object-cover"
          />
          {pipLabel ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent py-1 text-center text-[0.65rem] font-medium text-white/90">
              {pipLabel}
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

