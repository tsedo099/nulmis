import { DisconnectReason } from 'livekit-client'

/** `dm:uuid:uuid` өрөөнөөс нөгөө талын user id */
export function parseDmPeerUserId(roomName, selfUserId) {
  if (!roomName || !selfUserId) return null
  const parts = roomName.split(':')
  if (parts.length !== 3) return null
  let a
  let b
  if (parts[0] === 'dm') {
    ;[, a, b] = parts
  } else if (parts[2] === 'dm') {
    // Хуучин алдаатай getConversationId: uuid:uuid:dm
    ;[a, b] = [parts[0], parts[1]]
  } else {
    return null
  }
  if (a === selfUserId) return b
  if (b === selfUserId) return a
  return null
}

/** Дуудлага дууссаны дараа чат руу: DM эсвэл групп сувгийн id */
export function resolvePostCallNavTarget(roomName, selfUserId) {
  const peerUserId = parseDmPeerUserId(roomName, selfUserId)
  if (peerUserId) return { peerUserId, channelId: null }
  if (
    roomName &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roomName)
  ) {
    return { peerUserId: null, channelId: roomName }
  }
  return { peerUserId: null, channelId: null }
}

/** Монгол: "2 мин 15 сек" */
export function formatCallDurationMn(ms) {
  if (ms == null || ms < 0 || Number.isNaN(ms)) return '0 сек'
  const totalSec = Math.floor(ms / 1000)
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  if (m === 0) return `${s} сек`
  if (s === 0) return `${m} мин`
  return `${m} мин ${s} сек`
}

export function callEndMessageFromDisconnectReason(reason, durationMs) {
  const dur = formatCallDurationMn(durationMs)
  if (reason === DisconnectReason.CLIENT_INITIATED) {
    return `Дуудлага дууссан — ${dur}`
  }
  return `Холболт салсан — ${dur}`
}

/** Чат мессеж + banner-д ашиглана: hangup | disconnect | declined_self | declined_peer | peer_left | cancelled_peer */
export function buildCallChatPresentation({ mode, durationMs, outcome, lang }) {
  const dur = formatCallDurationMn(durationMs)
  const isVideo = mode === 'video'
  const typeLabel = isVideo
    ? lang === 'mn'
      ? 'Видео дуудлага'
      : 'Video call'
    : lang === 'mn'
      ? 'Дуут дуудлага'
      : 'Voice call'

  let statusLine = ''
  if (outcome === 'hangup') {
    statusLine = lang === 'mn' ? `Дууссан · ${dur}` : `Ended · ${dur}`
  } else if (outcome === 'disconnect') {
    statusLine = lang === 'mn' ? `Холболт салсан · ${dur}` : `Disconnected · ${dur}`
  } else if (outcome === 'declined_self') {
    statusLine = lang === 'mn' ? `Татгалзсан · ${dur}` : `Declined · ${dur}`
  } else if (outcome === 'declined_peer') {
    statusLine = lang === 'mn' ? `Харилцагч татгалзсан · ${dur}` : `Peer declined · ${dur}`
  } else if (outcome === 'peer_left') {
    statusLine = lang === 'mn' ? `Нөгөө тал таслав · ${dur}` : `Other party left · ${dur}`
  } else if (outcome === 'cancelled_peer') {
    statusLine = lang === 'mn' ? `Харилцагч цуцалсан · ${dur}` : `Peer cancelled · ${dur}`
  } else {
    statusLine = dur
  }

  return { typeLabel, statusLine, mode: isVideo ? 'video' : 'audio' }
}

