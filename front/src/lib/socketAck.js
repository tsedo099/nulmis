export function parseSocketAck(ack, fallbackMessage = 'Socket request failed') {
  if (ack?.ok) {
    return { ok: true, data: ack?.data ?? null }
  }

  const code = ack?.code || ack?.error || 'SOCKET_REQUEST_FAILED'
  const details = ack?.details ? String(ack.details) : ''
  const baseMessage = ack?.message || ack?.error || fallbackMessage
  const message = details && details !== baseMessage ? `${baseMessage}: ${details}` : baseMessage

  return {
    ok: false,
    code,
    message,
    details: ack?.details ?? null,
  }
}
