import { useMemo } from 'react'
import { clsx } from 'clsx'

function hexToRgba(hex, alpha) {
  if (typeof hex !== 'string') return `rgba(255,255,255,${alpha})`

  const value = hex.replace('#', '')
  const normalized = value.length === 3
    ? value.split('').map((char) => `${char}${char}`).join('')
    : value

  if (normalized.length !== 6) return `rgba(255,255,255,${alpha})`

  const r = Number.parseInt(normalized.slice(0, 2), 16)
  const g = Number.parseInt(normalized.slice(2, 4), 16)
  const b = Number.parseInt(normalized.slice(4, 6), 16)

  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export default function MagicRings({
  className = '',
  color = '#fc42ff',
  colorTwo = '#42fcff',
  ringCount = 8,
  speed = 1,
  attenuation = 10,
  lineThickness = 2,
  baseRadius = 0.35,
  radiusStep = 0.1,
  scaleRate = 0.1,
  opacity = 1,
  blur = 0,
  noiseAmount = 0.1,
  rotation = 0,
  ringGap = 1.5,
  fadeIn = 0.7,
  fadeOut = 0.5,
  followMouse = false,
  mouseInfluence = 0.55,
  hoverScale = 1.2,
  parallax = 0.05,
  clickBurst = false,
}) {
  const rings = useMemo(
    () =>
      Array.from({ length: ringCount }, (_, index) => {
        const diameter = (baseRadius + index * radiusStep) * 100
        const ringColor = index % 2 === 0 ? color : colorTwo
        const alpha = Math.max(0.12, opacity - index * fadeOut * 0.08)
        const borderAlpha = Math.min(0.92, 0.22 + alpha * 0.56)
        const glowAlpha = Math.min(0.44, 0.12 + alpha * 0.22)
        const duration = Math.max(6, 15 / Math.max(speed, 0.2) + index * 0.9)
        const pulseDuration = Math.max(5, 11 / Math.max(speed, 0.2) + index * 0.55)

        return {
          id: index,
          style: {
            width: `${diameter}%`,
            height: `${diameter}%`,
            borderWidth: `${lineThickness}px`,
            borderColor: hexToRgba(ringColor, borderAlpha),
            opacity: alpha,
            filter: blur > 0 ? `blur(${blur}px)` : undefined,
            boxShadow: `
              0 0 ${attenuation + index * ringGap}px ${hexToRgba(ringColor, glowAlpha)},
              inset 0 0 ${4 + index}px ${hexToRgba(ringColor, Math.min(0.18, glowAlpha))}
            `,
            transform: `translate(-50%, -50%) rotate(${rotation + index * 13}deg) scale(${1 + index * scaleRate * 0.08})`,
            animationDuration: `${duration}s, ${pulseDuration}s`,
            animationDelay: `${-index * fadeIn * 0.32}s, ${-index * 0.25}s`,
          },
        }
      }),
    [
      attenuation,
      baseRadius,
      blur,
      color,
      colorTwo,
      fadeIn,
      fadeOut,
      lineThickness,
      opacity,
      radiusStep,
      ringCount,
      ringGap,
      rotation,
      scaleRate,
      speed,
    ],
  )

  return (
    <div
      className={clsx('pointer-events-none absolute inset-0 overflow-visible', className)}
      data-follow-mouse={followMouse ? 'true' : 'false'}
      data-click-burst={clickBurst ? 'true' : 'false'}
      data-hover-scale={hoverScale}
      data-mouse-influence={mouseInfluence}
      data-parallax={parallax}
      data-noise={noiseAmount}
    >
      <div className="magic-rings-core" style={{ boxShadow: `0 0 24px ${hexToRgba(colorTwo, 0.22)}` }} />
      {rings.map((ring) => (
        <span
          key={ring.id}
          className="magic-rings-ring"
          style={ring.style}
        />
      ))}
    </div>
  )
}
