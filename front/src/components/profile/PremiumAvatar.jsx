import { motion } from 'framer-motion'
import { clsx } from 'clsx'
import MagicRings from '../effects/MagicRings'

function getInitial(label) {
  return (label || '?').trim().slice(0, 1).toUpperCase() || '?'
}

const SIZE_MAP = {
  sm: {
    frame: 'h-11 w-11',
    ringInset: '-inset-[42%]',
    text: 'text-sm',
  },
  md: {
    frame: 'h-14 w-14',
    ringInset: '-inset-[48%]',
    text: 'text-base',
  },
  lg: {
    frame: 'h-20 w-20',
    ringInset: '-inset-[54%]',
    text: 'text-2xl',
  },
}

const PALETTES = {
  gold: {
    color: '#ffd86a',
    colorTwo: '#ff9a38',
  },
  cyanPink: {
    color: '#fc42ff',
    colorTwo: '#42fcff',
  },
}

export function PremiumAvatar({
  src,
  label,
  size = 'md',
  palette = 'gold',
  active = false,
  hoverable = true,
  className = '',
  frameClassName = '',
}) {
  const dims = SIZE_MAP[size] || SIZE_MAP.md
  const colors = PALETTES[palette] || PALETTES.gold
  const initial = getInitial(label)

  return (
    <motion.div
      whileHover={hoverable ? { scale: active ? 1.08 : 1.04 } : undefined}
      transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      className={clsx('relative isolate flex items-center justify-center', dims.frame, className)}
    >
      {active ? (
        <div className={clsx('pointer-events-none absolute', dims.ringInset)}>
          <MagicRings
            color={colors.color}
            colorTwo={colors.colorTwo}
            ringCount={8}
            speed={1}
            attenuation={10}
            lineThickness={2}
            baseRadius={0.35}
            radiusStep={0.1}
            scaleRate={0.1}
            opacity={1}
            blur={0}
            noiseAmount={0.1}
            rotation={0}
            ringGap={1.5}
            fadeIn={0.7}
            fadeOut={0.5}
            followMouse={false}
            mouseInfluence={0.55}
            hoverScale={1.2}
            parallax={0.05}
            clickBurst={false}
          />
        </div>
      ) : null}

      <div
        className={clsx(
          'relative z-[2] flex h-full w-full items-center justify-center overflow-hidden rounded-full border text-[color:var(--app-text)] shadow-[0_18px_36px_-22px_rgba(0,0,0,0.5)]',
          active
            ? 'border-white/22 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.16),rgba(255,255,255,0.03)_42%,rgba(0,0,0,0.16)_100%)]'
            : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)]',
          dims.text,
          frameClassName,
        )}
      >
        {src ? (
          <img
            src={src}
            alt={label}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="font-semibold uppercase">{initial}</span>
        )}
        {active ? (
          <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.2),transparent_46%),linear-gradient(180deg,transparent,rgba(255,188,80,0.14))]" />
        ) : null}
      </div>
    </motion.div>
  )
}
