import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from '../../lib/i18n'
import { APP_CONFIG } from '../../lib/appConfig'
import { useAuthStore } from '../../stores/authStore'
import { clsx } from 'clsx'

/**
 * @typedef {{ code?: string, requestId?: string, status?: number, path?: string, friendlySummary?: string }} SupportErrorContext
 */

/**
 * @param {{ open: boolean, onClose: () => void, mode?: 'feedback' | 'error', errorContext?: SupportErrorContext | null }} props
 */
export function SupportReportDialog({ open, onClose, mode = 'feedback', errorContext = null }) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const [category, setCategory] = useState('bug')
  const [summary, setSummary] = useState('')
  const [steps, setSteps] = useState('')
  const [contact, setContact] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return
    setCopied(false)
    setCategory('bug')
    setSummary('')
    setSteps(mode === 'error' && errorContext?.friendlySummary ? errorContext.friendlySummary : '')
    setContact('')
  }, [open, mode, errorContext?.friendlySummary])

  const fullBody = useMemo(() => {
    const head = mode === 'error' ? 'Error report' : 'Feedback'
    const lines = [
      head,
      `Category: ${category}`,
      `Summary: ${summary.trim()}`,
      '',
      steps.trim(),
    ]
    const c = contact.trim()
    if (c) {
      lines.push('')
      lines.push(`Contact: ${c}`)
    }
    lines.push('')
    lines.push('---')
    lines.push(`URL: ${typeof window !== 'undefined' ? window.location.href : ''}`)
    lines.push(`User agent: ${typeof navigator !== 'undefined' ? navigator.userAgent : ''}`)
    if (user?.id) lines.push(`User id: ${user.id}`)
    if (user?.email) lines.push(`Account email: ${user.email}`)
    if (mode === 'error' && errorContext) {
      lines.push('')
      lines.push('--- Technical (for support) ---')
      if (errorContext.code) lines.push(`code: ${errorContext.code}`)
      if (errorContext.requestId) lines.push(`requestId: ${errorContext.requestId}`)
      if (errorContext.status != null) lines.push(`status: ${errorContext.status}`)
      if (errorContext.path) lines.push(`path: ${errorContext.path}`)
    }
    return lines.join('\n')
  }, [mode, category, summary, steps, contact, user, errorContext])

  const canSubmit = summary.trim().length >= 3 && steps.trim().length >= 8
  const email = APP_CONFIG.supportFeedbackEmail?.trim() || ''

  async function handleCopy() {
    if (!canSubmit) return
    try {
      await navigator.clipboard.writeText(fullBody)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  function handleMailto() {
    if (!email || !canSubmit) return
    const subjPrefix = mode === 'error' ? 'Issue' : 'Feedback'
    const subj = `[Dragon Tears] ${subjPrefix}: ${summary.trim().slice(0, 56)}`
    const body =
      fullBody.length > 1700
        ? `${fullBody.slice(0, 1700)}\n\n[Truncated — use Copy full report for the rest]`
        : fullBody
    const href = `mailto:${email}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`
    window.location.href = href
  }

  useEffect(() => {
    if (!open) return
    function onKey(e) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const title = mode === 'error' ? t('support.errorTitle') : t('support.feedbackTitle')
  const lead = mode === 'error' ? t('support.leadError') : t('support.leadFeedback')

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-dialog-title"
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/55 backdrop-blur-sm"
        aria-label={t('support.close')}
        onClick={onClose}
      />
      <div
        className={clsx(
          'relative z-10 flex max-h-[min(90vh,640px)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/12',
          'bg-[linear-gradient(180deg,rgba(22,18,48,0.98),rgba(12,14,28,0.99))] shadow-[0_24px_80px_rgba(0,0,0,0.55)]',
        )}
      >
        <div className="border-b border-white/10 px-5 py-4">
          <p id="support-dialog-title" className="text-base font-semibold text-white">
            {title}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">{lead}</p>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <label className="block text-xs font-medium text-slate-400">
            {t('support.category')}
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-white/12 bg-black/30 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-[color:var(--app-accent)]/50"
            >
              <option value="bug">{t('support.catBug')}</option>
              <option value="ux">{t('support.catUx')}</option>
              <option value="feature">{t('support.catFeature')}</option>
              <option value="other">{t('support.catOther')}</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-400">
            {t('support.summary')}
            <input
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t('support.summaryPh')}
              className="mt-1.5 w-full rounded-xl border border-white/12 bg-black/30 px-3 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-[color:var(--app-accent)]/50"
            />
          </label>

          <label className="block text-xs font-medium text-slate-400">
            {t('support.steps')}
            <textarea
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              placeholder={t('support.stepsPh')}
              rows={5}
              className="mt-1.5 w-full resize-y rounded-xl border border-white/12 bg-black/30 px-3 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-[color:var(--app-accent)]/50"
            />
          </label>

          <label className="block text-xs font-medium text-slate-400">
            {t('support.contact')}
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder={t('support.contactPh')}
              type="email"
              autoComplete="email"
              className="mt-1.5 w-full rounded-xl border border-white/12 bg-black/30 px-3 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-[color:var(--app-accent)]/50"
            />
          </label>

          <p className="text-[0.65rem] leading-relaxed text-slate-500">{t('support.techNote')}</p>
          {!canSubmit ? <p className="text-[0.65rem] text-amber-200/90">{t('support.submitHint')}</p> : null}
          {!email ? <p className="text-[0.65rem] leading-relaxed text-slate-500">{t('support.noEmailConfigured')}</p> : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-300 hover:bg-white/10"
          >
            {t('support.close')}
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleCopy()}
            className="rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white disabled:opacity-40"
          >
            {copied ? t('support.copied') : t('support.copyReport')}
          </button>
          {email ? (
            <button
              type="button"
              disabled={!canSubmit}
              onClick={handleMailto}
              className="rounded-full border border-[color:var(--app-accent)]/40 bg-[color:var(--app-accent-soft)] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--app-accent)] disabled:opacity-40"
            >
              {t('support.openEmail')}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
