import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { clsx } from 'clsx'
import { useAuthStore } from '../../stores/authStore'
import { getMyPresenceSettings, setMyPresenceAppearOffline } from '../../lib/chatApi'
import { normalizeAppError } from '../../lib/apiClient'
import { PRESENCE_VISIBILITY_CHANGED_EVENT } from '../../lib/presenceEvents'
import { friendlyErrorMessage, useTranslation } from '../../lib/i18n'
import { ProfileSettings } from './ProfileSettings'

function getProfileMenuCopy(language) {
  return language === 'mn'
    ? {
        activeStatus: 'Идэвхтэй төлөв',
        activeStatusHint: 'Унтраавал найзууд таныг апп нээлттэй байсан ч offline гэж харна.',
        settings: 'Тохиргоо',
        security: 'Нууц үг / аюулгүй байдал',
        logOut: 'Гарах',
        back: 'Буцах',
        securityTitle: 'Нууц үг солих',
        currentPassword: 'Одоогийн нууц үг',
        newPassword: 'Шинэ нууц үг',
        confirmPassword: 'Шинэ нууц үгээ давтах',
        savePassword: 'Хадгалах',
        passwordTooShort: 'Шинэ нууц үг хамгийн багадаа 8 тэмдэгттэй байна.',
        passwordMismatch: 'Шинэ нууц үгнүүд таарахгүй байна.',
        passwordUpdated: 'Нууц үг шинэчлэгдлээ.',
      }
    : {
        activeStatus: 'Active status',
        activeStatusHint: 'When off, friends see you as offline even while the app is open.',
        settings: 'Settings',
        security: 'Security / password',
        logOut: 'Log out',
        back: 'Back',
        securityTitle: 'Change password',
        currentPassword: 'Current password',
        newPassword: 'New password',
        confirmPassword: 'Confirm new password',
        savePassword: 'Update password',
        passwordTooShort: 'New password must be at least 8 characters.',
        passwordMismatch: 'New passwords do not match.',
        passwordUpdated: 'Password updated.',
      }
}

function ToggleRow({ id, label, description, checked, disabled, onChange }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-white/10 py-2.5 last:border-b-0">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-white">{label}</p>
        {description ? <p className="mt-0.5 text-[0.65rem] leading-snug text-slate-400">{description}</p> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={clsx(
          'relative h-7 w-12 shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--app-accent)] disabled:opacity-50',
          checked ? 'bg-emerald-500' : 'bg-slate-600',
        )}
      >
        <span
          className={clsx(
            'absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform',
            checked ? 'left-[calc(100%-1.625rem)]' : 'left-0.5',
          )}
        />
      </button>
    </div>
  )
}

function ProfilePasswordPanel({ onBack }) {
  const { t, language } = useTranslation()
  const copy = getProfileMenuCopy(language)
  const changePassword = useAuthStore((s) => s.changePassword)
  const isChangingPassword = useAuthStore((s) => s.isChangingPassword)
  const authError = useAuthStore((s) => s.error)
  const clearError = useAuthStore((s) => s.clearError)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [localMsg, setLocalMsg] = useState('')
  const [passwordOk, setPasswordOk] = useState(false)

  useEffect(() => {
    clearError()
    return () => clearError()
  }, [clearError])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLocalMsg('')
    setPasswordOk(false)
    if (newPassword.length < 8) {
      setLocalMsg(copy.passwordTooShort)
      return
    }
    if (newPassword !== confirmPassword) {
      setLocalMsg(copy.passwordMismatch)
      return
    }
    const result = await changePassword({ currentPassword, newPassword })
    if (result.ok) {
      clearError()
      setPasswordOk(true)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    }
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={onBack}
        className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-slate-400 transition hover:text-white"
      >
        ← {copy.back}
      </button>
      <h3 className="text-sm font-semibold text-white">{copy.securityTitle}</h3>
      <form className="space-y-2" onSubmit={handleSubmit}>
        <label className="block text-[0.65rem] font-medium uppercase tracking-[0.12em] text-slate-400">
          {copy.currentPassword}
          <input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-white/15 bg-black/25 px-2.5 py-2 text-sm text-white outline-none focus:border-[color:var(--app-accent)]/50"
          />
        </label>
        <label className="block text-[0.65rem] font-medium uppercase tracking-[0.12em] text-slate-400">
          {copy.newPassword}
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-white/15 bg-black/25 px-2.5 py-2 text-sm text-white outline-none focus:border-[color:var(--app-accent)]/50"
          />
        </label>
        <label className="block text-[0.65rem] font-medium uppercase tracking-[0.12em] text-slate-400">
          {copy.confirmPassword}
          <input
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-white/15 bg-black/25 px-2.5 py-2 text-sm text-white outline-none focus:border-[color:var(--app-accent)]/50"
          />
        </label>
        {passwordOk && <p className="text-xs text-emerald-400">{copy.passwordUpdated}</p>}
        {(authError || localMsg) && !passwordOk && <p className="text-xs text-rose-300">{authError || localMsg}</p>}
        <button
          type="submit"
          disabled={isChangingPassword}
          className="w-full rounded-lg bg-[color:var(--app-accent)] py-2 text-sm font-semibold text-[color:var(--app-accent-contrast)] disabled:opacity-50"
        >
          {isChangingPassword ? '…' : copy.savePassword}
        </button>
      </form>
    </div>
  )
}

export function ProfileAccountMenu({ open, onClosePanel }) {
  const { t, language } = useTranslation()
  const copy = getProfileMenuCopy(language)
  const navigate = useNavigate()
  const logout = useAuthStore((s) => s.logout)
  const [view, setView] = useState('menu')
  const [appearOffline, setAppearOffline] = useState(false)
  const [presenceLoading, setPresenceLoading] = useState(false)
  const [presenceBusy, setPresenceBusy] = useState(false)
  const [presenceError, setPresenceError] = useState('')

  const loadPresence = useCallback(async () => {
    setPresenceLoading(true)
    setPresenceError('')
    try {
      const data = await getMyPresenceSettings()
      setAppearOffline(Boolean(data?.appearOffline))
    } catch (e) {
      setPresenceError(friendlyErrorMessage(t, normalizeAppError(e)))
    } finally {
      setPresenceLoading(false)
    }
  }, [t])

  useEffect(() => {
    if (!open) return
    setView('menu')
    void loadPresence()
  }, [open, loadPresence])

  const handleActiveToggle = async (showAsActive) => {
    const nextAppearOffline = !showAsActive
    setPresenceBusy(true)
    setPresenceError('')
    try {
      await setMyPresenceAppearOffline(nextAppearOffline)
      setAppearOffline(nextAppearOffline)
      window.dispatchEvent(
        new CustomEvent(PRESENCE_VISIBILITY_CHANGED_EVENT, {
          detail: { appearOffline: nextAppearOffline },
        }),
      )
    } catch (e) {
      setPresenceError(friendlyErrorMessage(t, normalizeAppError(e)))
    } finally {
      setPresenceBusy(false)
    }
  }

  const handleLogout = async () => {
    onClosePanel?.()
    await logout()
    navigate('/auth', { replace: true })
  }

  const showAsActive = !appearOffline

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2">
      {view === 'menu' && (
        <div className="space-y-0 px-0.5">
          <ToggleRow
            id="profile-active-status"
            label={copy.activeStatus}
            description={copy.activeStatusHint}
            checked={showAsActive}
            disabled={presenceLoading || presenceBusy}
            onChange={handleActiveToggle}
          />
          {presenceError ? <p className="py-1 text-[0.65rem] text-rose-300">{presenceError}</p> : null}
          <button
            type="button"
            onClick={() => setView('settings')}
            className="flex w-full items-center justify-between border-b border-white/10 py-2.5 text-left text-xs font-semibold text-white transition hover:text-[color:var(--app-accent)] last:border-b-0"
          >
            {copy.settings}
            <span className="text-slate-500">›</span>
          </button>
          <button
            type="button"
            onClick={() => setView('password')}
            className="flex w-full items-center justify-between border-b border-white/10 py-2.5 text-left text-xs font-semibold text-white transition hover:text-[color:var(--app-accent)] last:border-b-0"
          >
            {copy.security}
            <span className="text-slate-500">›</span>
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="mt-1 w-full rounded-lg border border-rose-500/35 bg-rose-500/10 py-2 text-center text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20"
          >
            {copy.logOut}
          </button>
        </div>
      )}

      {view === 'settings' && (
        <div className="max-h-[min(70vh,480px)] overflow-y-auto overscroll-contain pr-0.5">
          <button
            type="button"
            onClick={() => setView('menu')}
            className="mb-2 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-slate-400 transition hover:text-white"
          >
            ← {copy.back}
          </button>
          <ProfileSettings compact />
        </div>
      )}

      {view === 'password' && <ProfilePasswordPanel onBack={() => setView('menu')} />}
    </div>
  )
}
