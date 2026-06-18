import { useEffect } from 'react'
import { ConnectionState, RoomEvent } from 'livekit-client'
import { useRoomContext } from '@livekit/components-react'

/**
 * 2 талын дуудлага: нөгөө тал салахад remoteParticipants хоосорно.
 * Зарим тохиолдолд onDisconnected шууд ирэхгүй тул энд үлдсэн талыг disconnect хийнэ.
 */
export function CallParticipantLeftBridge({ endingDueToRemoteRef }) {
  const room = useRoomContext()

  useEffect(() => {
    if (!room || !endingDueToRemoteRef) return

    const onParticipantDisconnected = () => {
      if (room.state !== ConnectionState.Connected) return
      if (room.remoteParticipants.size > 0) return
      endingDueToRemoteRef.current = true
      void room.disconnect(true)
    }

    room.on(RoomEvent.ParticipantDisconnected, onParticipantDisconnected)
    return () => {
      room.off(RoomEvent.ParticipantDisconnected, onParticipantDisconnected)
    }
  }, [room, endingDueToRemoteRef])

  return null
}

