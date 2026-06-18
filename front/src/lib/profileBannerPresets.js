export const PROFILE_BANNER_PRESETS = [
  { id: 'discordBlue', label: 'Discord Blue', color: '#5865f2' },
  { id: 'neonPink', label: 'Neon Pink', color: '#e652ff' },
  { id: 'cyanWave', label: 'Cyan Wave', color: '#28c7fa' },
  { id: 'goldRush', label: 'Gold Rush', color: '#d9a441' },
  { id: 'sunset', label: 'Sunset', color: '#ff7a59' },
  { id: 'mint', label: 'Mint', color: '#36cfa0' },
  { id: 'plum', label: 'Plum', color: '#7d5cff' },
  { id: 'graphite', label: 'Graphite', color: '#4b5563' },
]

export const DEFAULT_PROFILE_BANNER_ID = PROFILE_BANNER_PRESETS[0].id

const presetMap = Object.fromEntries(PROFILE_BANNER_PRESETS.map((preset) => [preset.id, preset]))

export function getProfileBannerPreset(id) {
  return presetMap[id] || presetMap[DEFAULT_PROFILE_BANNER_ID]
}

export function getProfileBannerStyle(id) {
  const preset = getProfileBannerPreset(id)
  return {
    background: preset.color,
  }
}
