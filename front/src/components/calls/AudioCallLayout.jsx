import { Track } from 'livekit-client'
import { AudioConference, useTracks, VideoTrack } from '@livekit/components-react'

/**
 * Дуут дуудлага: дуу + (хэрэв байвал) дэлгэц хуваалцахын видео.
 */
export function AudioCallLayout() {
  const tracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }], {
    onlySubscribed: false,
  })

  const remoteSS = tracks.find((t) => !t.participant.isLocal && t.source === Track.Source.ScreenShare)
  const localSS = tracks.find((t) => t.participant.isLocal && t.source === Track.Source.ScreenShare)
  const screenTrack = remoteSS ?? localSS ?? null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {screenTrack ? (
        <div className="relative min-h-[min(42vh,300px)] shrink-0 bg-black">
          <VideoTrack
            trackRef={screenTrack}
            className="h-full min-h-[180px] w-full [&_video]:h-full [&_video]:w-full [&_video]:bg-black [&_video]:object-contain"
          />
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-hidden">
        <AudioConference />
      </div>
    </div>
  )
}

