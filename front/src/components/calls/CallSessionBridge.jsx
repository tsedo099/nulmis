import { useEffect } from 'react'
import { ConnectionState, RoomEvent } from 'livekit-client'
import { useRoomContext } from '@livekit/components-react'

/**
 * LiveKit өрөө бүрэн холбогдсон үед л хугацааг эхлүүлнэ (token авсан ≠ холбогдсон).
 */
export function CallSessionBridge({ onRoomConnected }) {
  const room = useRoomContext()

  useEffect(() => {
    if (!room || !onRoomConnected) return

    const mark = () => {
      onRoomConnected()
    }

    if (room.state === ConnectionState.Connected) {
      mark()
    }

    const onConn = () => mark()
    room.on(RoomEvent.Connected, onConn)
    return () => {
      room.off(RoomEvent.Connected, onConn)
    }
  }, [room, onRoomConnected])

  return null
}

