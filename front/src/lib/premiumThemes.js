const presetList = [
  {
    id: 'hyperglass',
    label: 'Hyperglass',
    accent: 'Cyan / Pink',
    description: 'Glassy cyan shell with hot-pink edge lighting.',
    bubbleStyle: {
      background:
        'linear-gradient(135deg, rgba(66, 252, 255, 0.28) 0%, rgba(38, 65, 120, 0.56) 42%, rgba(252, 66, 255, 0.28) 100%)',
      borderColor: 'rgba(124, 222, 255, 0.34)',
      boxShadow:
        '0 18px 34px -22px rgba(66, 252, 255, 0.58), 0 18px 38px -22px rgba(252, 66, 255, 0.38), inset 0 1px 0 rgba(255,255,255,0.18)',
      borderRadius: '24px 24px 10px 24px',
    },
    chipStyle: {
      background: 'rgba(11, 19, 38, 0.55)',
      borderColor: 'rgba(126, 223, 255, 0.25)',
      color: '#f8fbff',
      boxShadow: '0 8px 18px -16px rgba(66, 252, 255, 0.42)',
    },
    senderStyle: {
      color: '#fef7ff',
      textShadow: '0 0 16px rgba(252, 66, 255, 0.28)',
    },
    metaStyle: {
      color: 'rgba(225, 234, 255, 0.74)',
    },
    textStyle: {
      color: '#f8fbff',
    },
    lineStyle: {
      background:
        'linear-gradient(90deg, rgba(255,255,255,0.24), rgba(66, 252, 255, 0.9), rgba(252, 66, 255, 0.48), transparent 82%)',
    },
    previewStyle: {
      background:
        'linear-gradient(135deg, rgba(66, 252, 255, 0.26), rgba(27, 35, 75, 0.9) 52%, rgba(252, 66, 255, 0.22))',
      boxShadow:
        '0 20px 34px -22px rgba(66, 252, 255, 0.48), 0 20px 40px -20px rgba(252, 66, 255, 0.32)',
      borderColor: 'rgba(124, 222, 255, 0.28)',
    },
  },
  {
    id: 'aurora-pop',
    label: 'Aurora Pop',
    accent: 'Bubblegum Nebula',
    description: 'Bright pink wash with electric cyan highlights.',
    bubbleStyle: {
      background:
        'radial-gradient(circle at top left, rgba(255, 194, 255, 0.18), transparent 34%), linear-gradient(135deg, rgba(255, 109, 229, 0.34) 0%, rgba(73, 35, 92, 0.76) 48%, rgba(82, 245, 255, 0.32) 100%)',
      borderColor: 'rgba(255, 160, 240, 0.34)',
      boxShadow:
        '0 16px 34px -24px rgba(255, 109, 229, 0.58), 0 12px 28px -22px rgba(82, 245, 255, 0.34), inset 0 1px 0 rgba(255,255,255,0.12)',
      borderRadius: '24px 24px 14px 24px',
    },
    chipStyle: {
      background: 'rgba(33, 13, 40, 0.58)',
      borderColor: 'rgba(255, 166, 241, 0.22)',
      color: '#fff7fe',
      boxShadow: '0 10px 18px -16px rgba(255, 109, 229, 0.4)',
    },
    senderStyle: {
      color: '#fff7fe',
      textShadow: '0 0 18px rgba(255, 109, 229, 0.24)',
    },
    metaStyle: {
      color: 'rgba(255, 233, 252, 0.72)',
    },
    textStyle: {
      color: '#fff8ff',
    },
    lineStyle: {
      background:
        'linear-gradient(90deg, rgba(255,255,255,0.18), rgba(255, 109, 229, 0.88), rgba(82, 245, 255, 0.5), transparent 84%)',
    },
    previewStyle: {
      background:
        'linear-gradient(135deg, rgba(255, 109, 229, 0.28), rgba(60, 23, 82, 0.92) 54%, rgba(82, 245, 255, 0.18))',
      boxShadow:
        '0 18px 30px -22px rgba(255, 109, 229, 0.54), 0 18px 36px -22px rgba(82, 245, 255, 0.22)',
      borderColor: 'rgba(255, 166, 241, 0.24)',
    },
  },
  {
    id: 'gold-ember',
    label: 'Gold Ember',
    accent: 'Gold / Rose',
    description: 'Warm gilded finish with rose afterglow.',
    bubbleStyle: {
      background:
        'linear-gradient(135deg, rgba(255, 226, 137, 0.34) 0%, rgba(94, 60, 17, 0.78) 46%, rgba(255, 145, 196, 0.18) 100%)',
      borderColor: 'rgba(255, 216, 121, 0.34)',
      boxShadow:
        '0 18px 34px -22px rgba(255, 200, 82, 0.48), 0 14px 28px -22px rgba(255, 145, 196, 0.24), inset 0 1px 0 rgba(255,255,255,0.14)',
      borderRadius: '24px 24px 12px 24px',
    },
    chipStyle: {
      background: 'rgba(43, 24, 7, 0.55)',
      borderColor: 'rgba(255, 216, 121, 0.22)',
      color: '#fff9ef',
      boxShadow: '0 8px 18px -16px rgba(255, 200, 82, 0.36)',
    },
    senderStyle: {
      color: '#fff8ea',
      textShadow: '0 0 16px rgba(255, 200, 82, 0.18)',
    },
    metaStyle: {
      color: 'rgba(255, 236, 209, 0.7)',
    },
    textStyle: {
      color: '#fff8ec',
    },
    lineStyle: {
      background:
        'linear-gradient(90deg, rgba(255,255,255,0.16), rgba(255, 216, 121, 0.9), rgba(255, 145, 196, 0.44), transparent 82%)',
    },
    previewStyle: {
      background:
        'linear-gradient(135deg, rgba(255, 226, 137, 0.32), rgba(71, 43, 14, 0.92) 54%, rgba(255, 145, 196, 0.16))',
      boxShadow:
        '0 18px 30px -22px rgba(255, 200, 82, 0.52), 0 18px 36px -22px rgba(255, 145, 196, 0.22)',
      borderColor: 'rgba(255, 216, 121, 0.24)',
    },
  },
  {
    id: 'midnight-fade',
    label: 'Midnight Fade',
    accent: 'Deep Blue / Neon',
    description: 'Dark navy shell with cyan edge beam and pink flare.',
    bubbleStyle: {
      background:
        'radial-gradient(circle at top right, rgba(252, 66, 255, 0.16), transparent 30%), linear-gradient(145deg, rgba(28, 40, 90, 0.96) 0%, rgba(8, 12, 30, 0.98) 60%, rgba(32, 195, 255, 0.16) 100%)',
      borderColor: 'rgba(82, 215, 255, 0.28)',
      boxShadow:
        '0 20px 36px -22px rgba(32, 195, 255, 0.34), 0 16px 30px -24px rgba(252, 66, 255, 0.18), inset 0 1px 0 rgba(255,255,255,0.08)',
      borderRadius: '24px 24px 12px 24px',
    },
    chipStyle: {
      background: 'rgba(9, 15, 34, 0.72)',
      borderColor: 'rgba(82, 215, 255, 0.2)',
      color: '#edf6ff',
      boxShadow: '0 8px 18px -18px rgba(32, 195, 255, 0.28)',
    },
    senderStyle: {
      color: '#f3fbff',
      textShadow: '0 0 14px rgba(32, 195, 255, 0.16)',
    },
    metaStyle: {
      color: 'rgba(193, 224, 255, 0.68)',
    },
    textStyle: {
      color: '#eaf6ff',
    },
    lineStyle: {
      background:
        'linear-gradient(90deg, rgba(255,255,255,0.14), rgba(32, 195, 255, 0.8), rgba(252, 66, 255, 0.38), transparent 82%)',
    },
    previewStyle: {
      background:
        'linear-gradient(145deg, rgba(28, 40, 90, 0.94), rgba(7, 11, 27, 0.98) 56%, rgba(32, 195, 255, 0.1))',
      boxShadow:
        '0 18px 30px -22px rgba(32, 195, 255, 0.34), 0 18px 36px -24px rgba(252, 66, 255, 0.16)',
      borderColor: 'rgba(82, 215, 255, 0.2)',
    },
  },
]

const presetMap = Object.fromEntries(presetList.map((preset) => [preset.id, preset]))

const previewPresetList = [
  {
    id: 'nova',
    label: 'Nova Bloom',
    accent: 'Cyan / Pink',
    description: 'A bright neon card with cyan edge glow and pink bloom.',
    shellStyle: {
      background:
        'linear-gradient(145deg, rgba(13,22,54,0.98), rgba(24,18,58,0.96) 52%, rgba(8,11,24,0.98))',
      borderColor: 'rgba(97, 227, 255, 0.24)',
      boxShadow:
        '0 26px 64px -34px rgba(66,252,255,0.42), 0 18px 40px -28px rgba(252,66,255,0.3)',
    },
    haloStyle: {
      background:
        'radial-gradient(circle at top left, rgba(66,252,255,0.22), transparent 34%), radial-gradient(circle at bottom right, rgba(252,66,255,0.18), transparent 32%)',
    },
    bannerStyle: {
      background:
        'linear-gradient(135deg, rgba(88,145,255,0.95), rgba(71,118,231,0.92) 46%, rgba(91,84,255,0.78) 100%)',
    },
    badgeStyle: {
      borderColor: 'rgba(66,252,255,0.26)',
      background: 'rgba(66,252,255,0.12)',
      color: '#dffbff',
    },
    usernameStyle: {
      color: '#f8fbff',
      textShadow: '0 0 18px rgba(66,252,255,0.14)',
    },
    fieldStyle: {
      background: 'rgba(7, 13, 29, 0.74)',
      borderColor: 'rgba(66,252,255,0.18)',
      color: '#f8fbff',
    },
  },
  {
    id: 'glass',
    label: 'Glass Prism',
    accent: 'Iridescent',
    description: 'A crystal glass panel with soft prism reflections.',
    shellStyle: {
      background:
        'linear-gradient(155deg, rgba(21,29,47,0.84), rgba(18,24,42,0.7) 48%, rgba(19,18,32,0.82))',
      borderColor: 'rgba(255,255,255,0.18)',
      boxShadow:
        '0 24px 50px -34px rgba(255,255,255,0.16), 0 18px 36px -28px rgba(66,252,255,0.18)',
      backdropFilter: 'blur(24px)',
    },
    haloStyle: {
      background:
        'radial-gradient(circle at top left, rgba(255,255,255,0.18), transparent 32%), radial-gradient(circle at bottom right, rgba(66,252,255,0.12), transparent 30%)',
    },
    bannerStyle: {
      background:
        'linear-gradient(135deg, rgba(127,182,255,0.82), rgba(92,150,228,0.72) 48%, rgba(169,198,255,0.66) 100%)',
    },
    badgeStyle: {
      borderColor: 'rgba(255,255,255,0.18)',
      background: 'rgba(255,255,255,0.08)',
      color: '#eff7ff',
    },
    usernameStyle: {
      color: '#ffffff',
      textShadow: '0 0 16px rgba(255,255,255,0.08)',
    },
    fieldStyle: {
      background: 'rgba(255,255,255,0.04)',
      borderColor: 'rgba(255,255,255,0.12)',
      color: '#f5fbff',
    },
  },
  {
    id: 'luxe',
    label: 'Luxe Ember',
    accent: 'Gold / Rose',
    description: 'A warm premium card with gold metal and rose shimmer.',
    shellStyle: {
      background:
        'linear-gradient(150deg, rgba(58,35,10,0.96), rgba(24,14,10,0.92) 50%, rgba(49,20,31,0.94))',
      borderColor: 'rgba(255,221,132,0.28)',
      boxShadow:
        '0 24px 56px -34px rgba(255,208,102,0.36), 0 16px 34px -28px rgba(255,145,196,0.2)',
    },
    haloStyle: {
      background:
        'radial-gradient(circle at top left, rgba(255,221,132,0.22), transparent 34%), radial-gradient(circle at bottom right, rgba(255,145,196,0.14), transparent 32%)',
    },
    bannerStyle: {
      background:
        'linear-gradient(135deg, rgba(180,132,58,0.95), rgba(120,76,31,0.88) 50%, rgba(173,84,116,0.7) 100%)',
    },
    badgeStyle: {
      borderColor: 'rgba(255,221,132,0.24)',
      background: 'rgba(255,221,132,0.12)',
      color: '#fff6d8',
    },
    usernameStyle: {
      color: '#fff8ec',
      textShadow: '0 0 18px rgba(255,221,132,0.14)',
    },
    fieldStyle: {
      background: 'rgba(33, 17, 7, 0.62)',
      borderColor: 'rgba(255,221,132,0.14)',
      color: '#fff8ec',
    },
  },
  {
    id: 'mono',
    label: 'Monochrome Signal',
    accent: 'Editorial Dark',
    description: 'A sharp monochrome card with subtle white signal lines.',
    shellStyle: {
      background: 'linear-gradient(145deg, rgba(12,12,14,0.98), rgba(21,21,24,0.96))',
      borderColor: 'rgba(255,255,255,0.12)',
      boxShadow:
        '0 24px 52px -34px rgba(255,255,255,0.1), 0 16px 34px -28px rgba(0,0,0,0.48)',
    },
    haloStyle: {
      background:
        'radial-gradient(circle at top left, rgba(255,255,255,0.14), transparent 32%), radial-gradient(circle at bottom right, rgba(255,255,255,0.08), transparent 28%)',
    },
    bannerStyle: {
      background:
        'linear-gradient(135deg, rgba(98,116,146,0.88), rgba(58,67,85,0.92) 52%, rgba(30,34,42,0.96) 100%)',
    },
    badgeStyle: {
      borderColor: 'rgba(255,255,255,0.16)',
      background: 'rgba(255,255,255,0.06)',
      color: '#ffffff',
    },
    usernameStyle: {
      color: '#ffffff',
    },
    fieldStyle: {
      background: 'rgba(255,255,255,0.04)',
      borderColor: 'rgba(255,255,255,0.1)',
      color: '#ffffff',
    },
  },
  {
    id: 'custom',
    label: 'Custom Canvas',
    accent: 'Your Upload',
    description: 'A subscriber-made preview with imported background art and your chosen accent.',
    shellStyle: {
      background:
        'linear-gradient(145deg, rgba(13,22,54,0.98), rgba(24,18,58,0.96) 52%, rgba(8,11,24,0.98))',
      borderColor: 'rgba(97, 227, 255, 0.24)',
      boxShadow:
        '0 26px 64px -34px rgba(66,252,255,0.42), 0 18px 40px -28px rgba(252,66,255,0.3)',
    },
    haloStyle: {
      background:
        'radial-gradient(circle at top left, rgba(66,252,255,0.22), transparent 34%), radial-gradient(circle at bottom right, rgba(252,66,255,0.18), transparent 32%)',
    },
    bannerStyle: {
      background:
        'linear-gradient(135deg, rgba(88,145,255,0.95), rgba(71,118,231,0.92) 46%, rgba(91,84,255,0.78) 100%)',
    },
    badgeStyle: {
      borderColor: 'rgba(66,252,255,0.26)',
      background: 'rgba(66,252,255,0.12)',
      color: '#dffbff',
    },
    usernameStyle: {
      color: '#f8fbff',
      textShadow: '0 0 18px rgba(66,252,255,0.14)',
    },
    fieldStyle: {
      background: 'rgba(7, 13, 29, 0.74)',
      borderColor: 'rgba(66,252,255,0.18)',
      color: '#f8fbff',
    },
  },
]

const previewPresetMap = Object.fromEntries(previewPresetList.map((preset) => [preset.id, preset]))
const customPreviewAccentList = [
  {
    id: 'cyanPink',
    label: 'Cyan Pulse',
    borderColor: 'rgba(86, 240, 255, 0.28)',
    glow: '0 26px 64px -34px rgba(66,252,255,0.42), 0 18px 40px -28px rgba(252,66,255,0.3)',
    shellOverlay:
      'linear-gradient(145deg, rgba(8,13,30,0.72), rgba(15,16,37,0.68) 52%, rgba(11,11,21,0.78)), radial-gradient(circle at top left, rgba(66,252,255,0.16), transparent 34%), radial-gradient(circle at bottom right, rgba(252,66,255,0.14), transparent 30%)',
    bannerGradient:
      'linear-gradient(135deg, rgba(64,204,255,0.9), rgba(74,132,255,0.82) 44%, rgba(252,66,255,0.42) 100%)',
    badgeStyle: {
      borderColor: 'rgba(66,252,255,0.26)',
      background: 'rgba(66,252,255,0.12)',
      color: '#dffbff',
    },
    usernameStyle: {
      color: '#f8fbff',
      textShadow: '0 0 18px rgba(66,252,255,0.16)',
    },
    fieldStyle: {
      background: 'rgba(7, 13, 29, 0.72)',
      borderColor: 'rgba(66,252,255,0.18)',
      color: '#f8fbff',
    },
  },
  {
    id: 'violetIce',
    label: 'Violet Ice',
    borderColor: 'rgba(177, 165, 255, 0.26)',
    glow: '0 26px 64px -34px rgba(132,133,255,0.4), 0 18px 40px -28px rgba(92,240,255,0.24)',
    shellOverlay:
      'linear-gradient(145deg, rgba(13,13,34,0.78), rgba(20,19,48,0.7) 54%, rgba(8,13,26,0.8)), radial-gradient(circle at top right, rgba(170,124,255,0.18), transparent 34%), radial-gradient(circle at bottom left, rgba(108,232,255,0.12), transparent 30%)',
    bannerGradient:
      'linear-gradient(135deg, rgba(129,126,255,0.9), rgba(97,105,238,0.84) 48%, rgba(113,242,255,0.34) 100%)',
    badgeStyle: {
      borderColor: 'rgba(177,165,255,0.24)',
      background: 'rgba(177,165,255,0.12)',
      color: '#f1edff',
    },
    usernameStyle: {
      color: '#fbfaff',
      textShadow: '0 0 18px rgba(170,124,255,0.18)',
    },
    fieldStyle: {
      background: 'rgba(13, 16, 39, 0.74)',
      borderColor: 'rgba(177,165,255,0.18)',
      color: '#f9fbff',
    },
  },
  {
    id: 'goldRush',
    label: 'Gold Rush',
    borderColor: 'rgba(255, 220, 126, 0.28)',
    glow: '0 24px 56px -34px rgba(255,208,102,0.36), 0 16px 34px -28px rgba(255,145,196,0.2)',
    shellOverlay:
      'linear-gradient(150deg, rgba(34,22,8,0.74), rgba(21,14,11,0.72) 52%, rgba(35,16,22,0.8)), radial-gradient(circle at top left, rgba(255,221,132,0.18), transparent 34%), radial-gradient(circle at bottom right, rgba(255,145,196,0.14), transparent 30%)',
    bannerGradient:
      'linear-gradient(135deg, rgba(191,142,65,0.94), rgba(135,89,37,0.84) 50%, rgba(194,100,136,0.34) 100%)',
    badgeStyle: {
      borderColor: 'rgba(255,221,132,0.24)',
      background: 'rgba(255,221,132,0.12)',
      color: '#fff6d8',
    },
    usernameStyle: {
      color: '#fff8ec',
      textShadow: '0 0 18px rgba(255,221,132,0.14)',
    },
    fieldStyle: {
      background: 'rgba(33, 17, 7, 0.62)',
      borderColor: 'rgba(255,221,132,0.14)',
      color: '#fff8ec',
    },
  },
  {
    id: 'emeraldSky',
    label: 'Emerald Sky',
    borderColor: 'rgba(104, 255, 215, 0.24)',
    glow: '0 26px 64px -34px rgba(104,255,215,0.28), 0 18px 40px -28px rgba(88,166,255,0.24)',
    shellOverlay:
      'linear-gradient(145deg, rgba(8,22,24,0.74), rgba(7,17,29,0.72) 48%, rgba(8,11,24,0.8)), radial-gradient(circle at top left, rgba(104,255,215,0.16), transparent 34%), radial-gradient(circle at bottom right, rgba(88,166,255,0.12), transparent 30%)',
    bannerGradient:
      'linear-gradient(135deg, rgba(47,198,170,0.92), rgba(52,149,255,0.84) 52%, rgba(154,255,230,0.2) 100%)',
    badgeStyle: {
      borderColor: 'rgba(104,255,215,0.22)',
      background: 'rgba(104,255,215,0.1)',
      color: '#eafff8',
    },
    usernameStyle: {
      color: '#f4fffb',
      textShadow: '0 0 18px rgba(104,255,215,0.16)',
    },
    fieldStyle: {
      background: 'rgba(7, 18, 23, 0.72)',
      borderColor: 'rgba(104,255,215,0.16)',
      color: '#f4fffb',
    },
  },
  {
    id: 'monoWave',
    label: 'Mono Wave',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    glow: '0 24px 52px -34px rgba(255,255,255,0.1), 0 16px 34px -28px rgba(0,0,0,0.48)',
    shellOverlay:
      'linear-gradient(145deg, rgba(10,10,12,0.78), rgba(21,21,24,0.76) 50%, rgba(14,14,16,0.84)), radial-gradient(circle at top left, rgba(255,255,255,0.1), transparent 30%), radial-gradient(circle at bottom right, rgba(255,255,255,0.06), transparent 28%)',
    bannerGradient:
      'linear-gradient(135deg, rgba(98,116,146,0.88), rgba(58,67,85,0.92) 52%, rgba(30,34,42,0.96) 100%)',
    badgeStyle: {
      borderColor: 'rgba(255,255,255,0.16)',
      background: 'rgba(255,255,255,0.06)',
      color: '#ffffff',
    },
    usernameStyle: {
      color: '#ffffff',
    },
    fieldStyle: {
      background: 'rgba(255,255,255,0.04)',
      borderColor: 'rgba(255,255,255,0.1)',
      color: '#ffffff',
    },
  },
]
const customPreviewAccentMap = Object.fromEntries(customPreviewAccentList.map((accent) => [accent.id, accent]))

export const PREMIUM_BUBBLE_PRESETS = presetList
export const DEFAULT_PREMIUM_BUBBLE_ID = presetList[0].id
export const PROFILE_PREVIEW_THEMES = previewPresetList
export const DEFAULT_PROFILE_PREVIEW_THEME_ID = previewPresetList[0].id
export const PROFILE_PREVIEW_CUSTOM_ACCENTS = customPreviewAccentList
export const DEFAULT_PROFILE_PREVIEW_CUSTOM_ACCENT_ID = customPreviewAccentList[0].id

export function getPremiumBubblePreset(id) {
  return presetMap[id] || presetList[0]
}

export function sanitizePremiumBubbleId(id) {
  return presetMap[id] ? id : DEFAULT_PREMIUM_BUBBLE_ID
}

export function getProfilePreviewTheme(id) {
  return previewPresetMap[id] || previewPresetList[0]
}

export function sanitizeProfilePreviewThemeId(id) {
  return previewPresetMap[id] ? id : DEFAULT_PROFILE_PREVIEW_THEME_ID
}

export function getProfilePreviewAccent(id) {
  return customPreviewAccentMap[id] || customPreviewAccentList[0]
}

export function sanitizeProfilePreviewAccentId(id) {
  return customPreviewAccentMap[id] ? id : DEFAULT_PROFILE_PREVIEW_CUSTOM_ACCENT_ID
}

function buildCustomProfilePreviewTheme({ accentId, backgroundUrl } = {}) {
  const accent = getProfilePreviewAccent(accentId)
  const hasBackground = typeof backgroundUrl === 'string' && backgroundUrl.length > 0
  const shellBackground = hasBackground
    ? `${accent.shellOverlay}, url("${backgroundUrl}")`
    : accent.shellOverlay
  const bannerBackground = hasBackground
    ? `linear-gradient(135deg, rgba(8,10,18,0.22), rgba(8,10,18,0.1)), url("${backgroundUrl}")`
    : accent.bannerGradient

  return {
    ...previewPresetMap.custom,
    accent: accent.label,
    shellStyle: {
      background: shellBackground,
      backgroundSize: hasBackground ? 'cover' : undefined,
      backgroundPosition: hasBackground ? 'center' : undefined,
      borderColor: accent.borderColor,
      boxShadow: accent.glow,
    },
    haloStyle: {
      background:
        'linear-gradient(180deg, rgba(255,255,255,0.04), transparent 38%), radial-gradient(circle at top left, rgba(255,255,255,0.08), transparent 30%)',
    },
    bannerStyle: {
      background: bannerBackground,
      backgroundSize: hasBackground ? 'cover' : undefined,
      backgroundPosition: hasBackground ? 'center' : undefined,
      borderBottom: `1px solid ${accent.borderColor}`,
    },
    badgeStyle: accent.badgeStyle,
    usernameStyle: accent.usernameStyle,
    fieldStyle: accent.fieldStyle,
  }
}

export function resolveProfilePreviewTheme(id, options = {}) {
  if (id === 'custom') {
    return buildCustomProfilePreviewTheme(options)
  }
  return getProfilePreviewTheme(id)
}
