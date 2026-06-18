/**
 * Shared Web Audio helpers for incoming call ringing and one-shot message pings.
 * Browsers may keep audio suspended until a user gesture. `resumeIncomingCallAudio()`
 * resumes the context and starts a pending call ring as soon as autoplay becomes allowed.
 */

let audioCtx = null
let ringIntervalId = null
let stopTimeoutId = null
let ringRequested = false
let stopCurrentRingBurst = null

function ensureAudioContext() {
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)
  if (!AC) return null
  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new AC()
  }
  return audioCtx
}

function playToneBurst({
  frequencies,
  attackMs,
  holdMs,
  releaseMs,
  peakGain,
}) {
  const ctx = ensureAudioContext()
  if (!ctx || ctx.state !== 'running') return null

  const t = ctx.currentTime
  const attackSec = Math.max(0.005, attackMs / 1000)
  const holdSec = Math.max(0.03, holdMs / 1000)
  const releaseSec = Math.max(0.03, releaseMs / 1000)
  const stopAt = t + attackSec + holdSec + releaseSec + 0.02

  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(peakGain, t + attackSec)
  gain.gain.setValueAtTime(peakGain, t + attackSec + holdSec)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + attackSec + holdSec + releaseSec)
  gain.connect(ctx.destination)

  const oscillators = frequencies.map((frequency) => {
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(frequency, t)
    osc.connect(gain)
    osc.start(t)
    osc.stop(stopAt)
    return osc
  })

  let stopped = false
  const stopNow = () => {
    if (stopped || !audioCtx || audioCtx.state === 'closed') return
    stopped = true
    const now = audioCtx.currentTime
    try {
      gain.gain.cancelScheduledValues(now)
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value || 0.0001), now)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03)
    } catch {
      // ignore
    }
    for (const osc of oscillators) {
      try {
        osc.stop(now + 0.04)
      } catch {
        // ignore
      }
    }
  }

  if (typeof window !== 'undefined') {
    window.setTimeout(stopNow, Math.ceil((stopAt - t) * 1000) + 60)
  }

  return stopNow
}

function playOneRingBurst() {
  if (stopCurrentRingBurst) {
    stopCurrentRingBurst()
    stopCurrentRingBurst = null
  }

  stopCurrentRingBurst = playToneBurst({
    frequencies: [440, 480],
    attackMs: 30,
    holdMs: 1850,
    releaseMs: 150,
    peakGain: 0.12,
  })
}

function ensureRingLoopRunning() {
  const ctx = ensureAudioContext()
  if (!ringRequested || !ctx || ctx.state !== 'running' || typeof window === 'undefined') return
  if (ringIntervalId != null) return

  playOneRingBurst()
  ringIntervalId = window.setInterval(() => {
    if (!ringRequested) return
    playOneRingBurst()
  }, 6000)
}

export async function resumeIncomingCallAudio() {
  const ctx = ensureAudioContext()
  if (!ctx) return false
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {})
  }
  if (ctx.state === 'running') {
    ensureRingLoopRunning()
  }
  return ctx.state === 'running'
}

export function startIncomingCallRing(opts = {}) {
  stopIncomingCallRing()
  ringRequested = true
  void resumeIncomingCallAudio()

  const maxMs = typeof opts.maxDurationMs === 'number' && Number.isFinite(opts.maxDurationMs) ? opts.maxDurationMs : 0
  if (maxMs > 0 && typeof window !== 'undefined') {
    stopTimeoutId = window.setTimeout(() => stopIncomingCallRing(), Math.max(100, Math.trunc(maxMs)))
  }
}

export function stopIncomingCallRing() {
  ringRequested = false
  if (ringIntervalId != null && typeof window !== 'undefined') {
    window.clearInterval(ringIntervalId)
    ringIntervalId = null
  }
  if (stopTimeoutId != null && typeof window !== 'undefined') {
    window.clearTimeout(stopTimeoutId)
    stopTimeoutId = null
  }
  if (stopCurrentRingBurst) {
    stopCurrentRingBurst()
    stopCurrentRingBurst = null
  }
}

export function playIncomingMessagePing() {
  if (ringRequested) return
  void resumeIncomingCallAudio()
    .then((ready) => {
      if (!ready || ringRequested) return
      playToneBurst({
        frequencies: [740, 988],
        attackMs: 8,
        holdMs: 95,
        releaseMs: 180,
        peakGain: 0.1,
      })
    })
    .catch(() => {})
}
