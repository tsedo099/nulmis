import { useEffect, useMemo, useRef, useState } from 'react'
import { clsx } from 'clsx'
import { useAuthStore } from '../../stores/authStore'
import { useProfileStore } from '../../stores/profileStore'
import { DEFAULT_PROFILE_BANNER_ID, PROFILE_BANNER_PRESETS } from '../../lib/profileBannerPresets'
import { copyTextToClipboard } from '../../lib/clipboard'
import { isSubscriptionActive } from '../../lib/subscription'

const CROP_BOX_SIZE = 256
const PROFILE_NAME_COLOR_OPTIONS = [
  { id: '#ffffff', label: 'White' },
  { id: '#42fcff', label: 'Cyan' },
  { id: '#ff4fd8', label: 'Pink' },
  { id: '#ffd56b', label: 'Gold' },
  { id: '#8bf7b3', label: 'Mint' },
  { id: '#aebcff', label: 'Lilac' },
  { id: '#ff9f6e', label: 'Orange' },
  { id: '#ff7c9b', label: 'Rose' },
]

function buildCroppedFile(image, { zoom, panX, panY, outputSize }) {
  const canvas = document.createElement('canvas')
  canvas.width = outputSize
  canvas.height = outputSize

  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Canvas unavailable')
  }

  const baseScale = Math.max(outputSize / image.naturalWidth, outputSize / image.naturalHeight)
  const scale = baseScale * zoom
  const drawWidth = image.naturalWidth * scale
  const drawHeight = image.naturalHeight * scale
  const ratio = outputSize / CROP_BOX_SIZE
  const drawX = (outputSize - drawWidth) / 2 + panX * ratio
  const drawY = (outputSize - drawHeight) / 2 + panY * ratio

  context.clearRect(0, 0, outputSize, outputSize)
  context.drawImage(image, drawX, drawY, drawWidth, drawHeight)

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Blob generation failed'))
          return
        }
        resolve(new File([blob], `avatar-${Date.now()}.png`, { type: 'image/png' }))
      },
      'image/png',
      0.92,
    )
  })
}

export function ProfileSettings({ compact = false } = {}) {
  const authUser = useAuthStore((s) => s.user)
  const [idCopied, setIdCopied] = useState(false)
  const displayName = useProfileStore((s) => s.displayName)
  const bio = useProfileStore((s) => s.bio)
  const avatarDataUrl = useProfileStore((s) => s.avatarDataUrl)
  const setDisplayName = useProfileStore((s) => s.setDisplayName)
  const setBio = useProfileStore((s) => s.setBio)
  const uploadProfileImage = useAuthStore((s) => s.uploadProfileImage)
  const setProfileBannerColor = useAuthStore((s) => s.setProfileBannerColor)
  const setProfileNameColor = useAuthStore((s) => s.setProfileNameColor)
  const isUploadingProfileImage = useAuthStore((s) => s.isUploadingProfileImage)
  const authError = useAuthStore((s) => s.error)

  const fileInputRef = useRef(null)
  const editorImageRef = useRef(null)
  const previewCanvasRef = useRef(null)

  const [draftImageUrl, setDraftImageUrl] = useState('')
  const [draftFileName, setDraftFileName] = useState('')
  const [zoom, setZoom] = useState(1)
  const [panX, setPanX] = useState(0)
  const [panY, setPanY] = useState(0)
  const [outputSize, setOutputSize] = useState(512)
  const [localError, setLocalError] = useState('')
  const [imageLoadVersion, setImageLoadVersion] = useState(0)
  const [bannerSavingId, setBannerSavingId] = useState('')
  const [nameColorSavingId, setNameColorSavingId] = useState('')

  const previewSource = draftImageUrl || avatarDataUrl
  const initials = useMemo(() => (displayName || 'U').trim().slice(0, 1).toUpperCase(), [displayName])
  const currentBannerColorId = authUser?.profileBannerColor || DEFAULT_PROFILE_BANNER_ID
  const currentNameColor = (authUser?.profileNameColor || '#ffffff').toLowerCase()
  const hasActiveSubscription = isSubscriptionActive(authUser)

  useEffect(() => {
    if (!draftImageUrl || !previewCanvasRef.current || !editorImageRef.current) return

    const image = editorImageRef.current
    const canvas = previewCanvasRef.current
    const context = canvas.getContext('2d')
    if (!context || !image.complete) return

    const baseScale = Math.max(CROP_BOX_SIZE / image.naturalWidth, CROP_BOX_SIZE / image.naturalHeight)
    const scale = baseScale * zoom
    const drawWidth = image.naturalWidth * scale
    const drawHeight = image.naturalHeight * scale
    const drawX = (CROP_BOX_SIZE - drawWidth) / 2 + panX
    const drawY = (CROP_BOX_SIZE - drawHeight) / 2 + panY

    context.clearRect(0, 0, CROP_BOX_SIZE, CROP_BOX_SIZE)
    context.drawImage(image, drawX, drawY, drawWidth, drawHeight)
  }, [draftImageUrl, imageLoadVersion, panX, panY, zoom])

  useEffect(() => {
    return () => {
      if (draftImageUrl) {
        URL.revokeObjectURL(draftImageUrl)
      }
    }
  }, [draftImageUrl])

  const resetDraft = () => {
    if (draftImageUrl) {
      URL.revokeObjectURL(draftImageUrl)
    }
    setDraftImageUrl('')
    setDraftFileName('')
    setZoom(1)
    setPanX(0)
    setPanY(0)
    setLocalError('')
    setImageLoadVersion(0)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleFilePick = (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setLocalError('Зөвхөн зураг файл сонгоно уу.')
      return
    }

    if (draftImageUrl) {
      URL.revokeObjectURL(draftImageUrl)
    }

    setDraftImageUrl(URL.createObjectURL(file))
    setDraftFileName(file.name)
    setZoom(1)
    setPanX(0)
    setPanY(0)
    setLocalError('')
  }

  const handleSaveAvatar = async () => {
    if (!editorImageRef.current || !draftImageUrl) return

    setLocalError('')
    try {
      const croppedFile = await buildCroppedFile(editorImageRef.current, { zoom, panX, panY, outputSize })
      const result = await uploadProfileImage(croppedFile)
      if (!result.ok) {
        setLocalError(result.error || 'Зураг upload хийж чадсангүй.')
        return
      }

      resetDraft()
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Зураг боловсруулах үед алдаа гарлаа.')
    }
  }

  const handleBannerColorChange = async (bannerColorId) => {
    setBannerSavingId(bannerColorId)
    setLocalError('')
    try {
      const result = await setProfileBannerColor(bannerColorId)
      if (!result?.ok) {
        setLocalError(result?.error?.message || result?.error || 'Профайлын banner өнгө шинэчилж чадсангүй.')
      }
    } finally {
      setBannerSavingId('')
    }
  }

  const handleNameColorChange = async (nameColor) => {
    if (!hasActiveSubscription) return
    setNameColorSavingId(nameColor)
    setLocalError('')
    try {
      const result = await setProfileNameColor(nameColor)
      if (!result?.ok) {
        setLocalError(result?.error?.message || result?.error || 'Нэрний өнгө шинэчилж чадсангүй.')
      }
    } finally {
      setNameColorSavingId('')
    }
  }

  const handleCopyId = async () => {
    if (!authUser?.id) return
    const copied = await copyTextToClipboard(authUser.id)
    if (!copied) {
      setLocalError('ID хуулах боломжгүй байна. Browser-ийн clipboard зөвшөөрлөө шалгана уу.')
      return
    }

    setLocalError('')
    setIdCopied(true)
    window.setTimeout(() => setIdCopied(false), 2000)
  }

  return (
    <div
      className={clsx(
        compact ? 'flex flex-col gap-3 p-1' : 'flex min-h-0 flex-1 flex-col gap-6 p-4 md:flex-row',
      )}
    >
      <section
        className={clsx(
          'flex-1 border border-[color:var(--app-border)] bg-[color:var(--app-surface)]/95 backdrop-blur-xl',
          compact ? 'rounded-xl p-3 shadow-none' : 'rounded-3xl p-6 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.75)]',
        )}
      >
        <h1 className={clsx('font-semibold text-[color:var(--app-text)]', compact ? 'text-sm' : 'text-lg')}>Профайл</h1>
        {authUser?.id && (
          <div className={clsx('rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-bg)]', compact ? 'mt-2 p-2' : 'mt-4 p-4')}>
            <p className="text-xs font-medium text-[color:var(--app-muted)]">Дуудлага эсвэл DM эхлүүлэхэд ашиглах таны ID</p>
            <p className="mt-2 break-all font-mono text-sm text-[color:var(--app-text)]">{authUser.id}</p>
            <button
              type="button"
              className="mt-3 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-3 py-1.5 text-xs font-medium"
              onClick={() => void handleCopyId()}
            >
              {idCopied ? 'Хуулсан' : 'ID хуулах'}
            </button>
          </div>
        )}
        {!compact && (
          <p className="mt-1 text-sm text-[color:var(--app-muted)]">
            Нэр, танилцуулгаа засна. Зургаа сонгоод crop хийж хадгалмагц preview шууд шинэчлэгдэнэ.
          </p>
        )}

        <label className={clsx('block text-sm font-medium text-[color:var(--app-text)]', compact ? 'mt-3' : 'mt-6')}>
          Харагдах нэр
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className={clsx(
              'mt-2 w-full border border-[color:var(--app-border)] bg-[color:var(--app-bg)]/80 outline-none transition focus:border-[color:var(--app-accent)] focus:ring-2 focus:ring-[color:var(--app-accent)]/25',
              compact ? 'rounded-lg px-2.5 py-2 text-xs' : 'rounded-2xl px-4 py-3 text-sm',
            )}
          />
        </label>

        <label className={clsx('block text-sm font-medium text-[color:var(--app-text)]', compact ? 'mt-2' : 'mt-4')}>
          Танилцуулга
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            rows={compact ? 2 : 4}
            className={clsx(
              'mt-2 w-full resize-none border border-[color:var(--app-border)] bg-[color:var(--app-bg)]/80 outline-none transition focus:border-[color:var(--app-accent)] focus:ring-2 focus:ring-[color:var(--app-accent)]/25',
              compact ? 'rounded-lg px-2.5 py-2 text-xs' : 'rounded-2xl px-4 py-3 text-sm',
            )}
          />
        </label>

        <div className={clsx('block', compact ? 'mt-3' : 'mt-5')}>
          <p className="text-sm font-medium text-[color:var(--app-text)]">Профайлын banner өнгө</p>
          <p className="mt-1 text-xs text-[color:var(--app-muted)]">Preview card-ийн дээд өнгөт хэсгийг эндээс солино.</p>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {PROFILE_BANNER_PRESETS.map((preset) => {
              const selected = currentBannerColorId === preset.id
              const saving = bannerSavingId === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => void handleBannerColorChange(preset.id)}
                  disabled={Boolean(bannerSavingId)}
                  className={clsx(
                    'rounded-xl border p-1.5 text-left transition',
                    selected ? 'border-white/30 bg-white/10' : 'border-[color:var(--app-border)] bg-[color:var(--app-bg)]/55',
                    bannerSavingId && !saving && 'opacity-70',
                  )}
                >
                  <span className="block h-10 rounded-lg" style={{ background: preset.color }} />
                  <span className="mt-2 block truncate text-[0.68rem] font-semibold text-[color:var(--app-text)]">
                    {saving ? 'Хадгалж байна...' : preset.label}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className={clsx('block', compact ? 'mt-3' : 'mt-5')}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-[color:var(--app-text)]">Нэрний өнгө</p>
              <p className="mt-1 text-xs text-[color:var(--app-muted)]">Subscription идэвхтэй үед profile preview дээр нэрний өнгөө customize хийнэ.</p>
            </div>
            <span className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-2.5 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
              {hasActiveSubscription ? 'Unlocked' : 'Subscription'}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {PROFILE_NAME_COLOR_OPTIONS.map((option) => {
              const selected = currentNameColor === option.id
              const saving = nameColorSavingId === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => void handleNameColorChange(option.id)}
                  disabled={!hasActiveSubscription || Boolean(nameColorSavingId)}
                  className={clsx(
                    'rounded-xl border p-1.5 text-left transition',
                    selected ? 'border-white/30 bg-white/10' : 'border-[color:var(--app-border)] bg-[color:var(--app-bg)]/55',
                    (!hasActiveSubscription || (nameColorSavingId && !saving)) && 'opacity-70',
                  )}
                >
                  <span
                    className="flex h-10 items-center justify-center rounded-lg text-sm font-semibold"
                    style={{ background: option.id, color: option.id === '#ffffff' || option.id === '#ffd56b' || option.id === '#8bf7b3' ? '#111827' : '#ffffff' }}
                  >
                    Aa
                  </span>
                  <span className="mt-2 block truncate text-[0.68rem] font-semibold text-[color:var(--app-text)]">
                    {saving ? 'Хадгалж байна...' : option.label}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </section>

      <section
        className={clsx(
          'w-full shrink-0 border border-[color:var(--app-border)] bg-[color:var(--app-surface)]/95 backdrop-blur-xl',
          compact ? 'rounded-xl p-3 shadow-none' : 'rounded-3xl p-6 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.75)] md:w-[30rem]',
        )}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-[color:var(--app-muted)]">
              Профайл зураг
            </h2>
            <p className="mt-1 text-sm text-[color:var(--app-muted)]">
              Upload хийж, crop хийгээд хадгална.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded-full border border-[color:var(--app-accent)]/30 bg-[color:var(--app-accent)]/12 px-4 py-2 text-xs font-medium uppercase tracking-[0.16em] text-[color:var(--app-text)] transition hover:scale-[1.02] hover:bg-[color:var(--app-accent)]/18"
          >
            Зураг сонгох
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={handleFilePick}
            className="hidden"
          />
        </div>

        <div className={clsx('mt-5 grid gap-5', compact ? 'grid-cols-1' : 'lg:grid-cols-[1.1fr_0.9fr]')}>
          <div className={clsx('border border-[color:var(--app-border)] bg-[color:var(--app-bg)]/60', compact ? 'rounded-xl p-2' : 'rounded-[1.8rem] p-4')}>
            <div className="flex items-center gap-4">
              <div
                className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[1.4rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] text-2xl font-semibold text-[color:var(--app-text)]"
                style={
                  previewSource
                    ? {
                        backgroundImage: `url(${previewSource})`,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                      }
                    : undefined
                }
              >
                {!previewSource && initials}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[color:var(--app-text)]">
                  {draftFileName || 'Одоогийн profile зураг'}
                </p>
                <p className="mt-1 text-xs text-[color:var(--app-muted)]">
                  PNG, JPG, WEBP, GIF. Дээд хэмжээ 5MB.
                </p>
              </div>
            </div>

            {draftImageUrl ? (
              <>
                <div
                  className={clsx(
                    'mt-5 flex items-center justify-center border border-[color:var(--app-border)] bg-black/30',
                    compact ? 'rounded-xl p-2' : 'rounded-[1.6rem] p-4',
                  )}
                >
                  <div
                    className={clsx(
                      'relative overflow-hidden border border-white/10 bg-black',
                      compact ? 'h-40 w-40 rounded-xl' : 'h-64 w-64 rounded-[1.6rem]',
                    )}
                  >
                    <img
                      ref={editorImageRef}
                      src={draftImageUrl}
                      alt="Crop source"
                      onLoad={() => setImageLoadVersion((value) => value + 1)}
                      className="absolute inset-0 h-full w-full object-cover"
                      style={{
                        transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
                        transformOrigin: 'center',
                      }}
                    />
                    <div className="pointer-events-none absolute inset-0 border-[10px] border-black/35" />
                    <div className="pointer-events-none absolute inset-4 rounded-[1.2rem] border border-white/30 shadow-[0_0_0_9999px_rgba(0,0,0,0.2)]" />
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  <label className="block text-xs font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                    Zoom
                    <input
                      type="range"
                      min="1"
                      max="2.8"
                      step="0.01"
                      value={zoom}
                      onChange={(e) => setZoom(Number(e.target.value))}
                      className="mt-2 w-full accent-[color:var(--app-accent)]"
                    />
                  </label>
                  <label className="block text-xs font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                    Left / Right
                    <input
                      type="range"
                      min="-140"
                      max="140"
                      step="1"
                      value={panX}
                      onChange={(e) => setPanX(Number(e.target.value))}
                      className="mt-2 w-full accent-[color:var(--app-accent)]"
                    />
                  </label>
                  <label className="block text-xs font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                    Up / Down
                    <input
                      type="range"
                      min="-140"
                      max="140"
                      step="1"
                      value={panY}
                      onChange={(e) => setPanY(Number(e.target.value))}
                      className="mt-2 w-full accent-[color:var(--app-accent)]"
                    />
                  </label>
                  <label className="block text-xs font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                    Output Size
                    <select
                      value={outputSize}
                      onChange={(e) => setOutputSize(Number(e.target.value))}
                      className="mt-2 w-full rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-bg)] px-4 py-2.5 text-sm text-[color:var(--app-text)] outline-none focus:border-[color:var(--app-accent)]"
                    >
                      <option value={256}>256 x 256</option>
                      <option value={512}>512 x 512</option>
                      <option value={768}>768 x 768</option>
                    </select>
                  </label>
                </div>
              </>
            ) : (
              <div className="mt-5 rounded-[1.5rem] border border-dashed border-[color:var(--app-border)] bg-[color:var(--app-bg)]/35 px-4 py-8 text-center text-sm text-[color:var(--app-muted)]">
                `Зураг сонгох` дээр дараад шинэ avatar-аа crop хийгээрэй.
              </div>
            )}
          </div>

          <div className={clsx('border border-[color:var(--app-border)] bg-[color:var(--app-bg)]/60', compact ? 'rounded-xl p-2' : 'rounded-[1.8rem] p-4')}>
            <h3 className="text-xs font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
              Preview
            </h3>
            <div
              className={clsx(
                'mt-4 flex items-center justify-center border border-[color:var(--app-border)] bg-black/35',
                compact ? 'rounded-xl p-2' : 'rounded-[1.6rem] p-4',
              )}
            >
              {draftImageUrl ? (
                <canvas
                  ref={previewCanvasRef}
                  width={CROP_BOX_SIZE}
                  height={CROP_BOX_SIZE}
                  className={clsx(
                    'rounded-[1.4rem] border border-white/10 bg-black object-cover',
                    compact ? 'h-36 w-36' : 'h-52 w-52',
                  )}
                />
              ) : (
                <div
                  className={clsx(
                    'flex items-center justify-center rounded-[1.4rem] border border-white/10 bg-[color:var(--app-surface-2)] font-semibold text-[color:var(--app-text)]',
                    compact ? 'h-36 w-36 text-3xl' : 'h-52 w-52 text-5xl',
                  )}
                  style={
                    avatarDataUrl
                      ? {
                          backgroundImage: `url(${avatarDataUrl})`,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center',
                        }
                      : undefined
                  }
                >
                  {!avatarDataUrl && initials}
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSaveAvatar}
                disabled={!draftImageUrl || isUploadingProfileImage}
                className="rounded-full border border-[color:var(--app-accent)]/25 bg-[color:var(--app-accent)] px-4 py-2 text-sm font-medium text-[color:var(--app-accent-contrast)] transition hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isUploadingProfileImage ? 'Upload хийж байна...' : 'Хадгалах'}
              </button>
              <button
                type="button"
                onClick={resetDraft}
                disabled={!draftImageUrl}
                className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-4 py-2 text-sm text-[color:var(--app-text)] transition hover:border-[color:var(--app-accent)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Draft цэвэрлэх
              </button>
            </div>

            {(localError || authError) && (
              <p className="mt-3 text-sm text-rose-300">{localError || authError}</p>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
