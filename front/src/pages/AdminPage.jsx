import { useLayoutEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { AdminDashboardPage } from './AdminDashboardPage'
import { applyThemeClass, useThemeStore } from '../stores/themeStore'
import { useTranslation } from '../lib/i18n'

export function AdminPage() {
  const mode = useThemeStore((s) => s.mode)
  const { t, language } = useTranslation()

  useLayoutEffect(() => {
    applyThemeClass(mode)
  }, [mode])

  useLayoutEffect(() => {
    const previousBodyOverflow = document.body.style.overflow
    const previousBodyOverflowY = document.body.style.overflowY
    const previousHtmlOverflow = document.documentElement.style.overflow
    const previousHtmlOverflowY = document.documentElement.style.overflowY

    document.documentElement.style.overflow = 'auto'
    document.documentElement.style.overflowY = 'auto'
    document.body.style.overflow = 'auto'
    document.body.style.overflowY = 'auto'

    return () => {
      document.documentElement.style.overflow = previousHtmlOverflow
      document.documentElement.style.overflowY = previousHtmlOverflowY
      document.body.style.overflow = previousBodyOverflow
      document.body.style.overflowY = previousBodyOverflowY
    }
  }, [])

  const copy = useMemo(
    () =>
      language === 'mn'
        ? {
            back: 'Chat руу буцах',
            deck: 'Standalone admin deck',
            lead: 'Энэ хуудас sidebar-аас тусдаа ажиллана. Page scroll чөлөөтэй, admin ажлууд нэг урсгалаар доош гүйдэг.',
          }
        : {
            back: 'Back to chat',
            deck: 'Standalone admin deck',
            lead: 'This admin surface now lives outside the sidebar shell, with normal page scrolling and a dedicated route.',
          },
    [language],
  )

  return (
    <div className="relative min-h-svh overflow-x-hidden text-[color:var(--app-text)]" style={{ background: 'var(--app-bg)' }}>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.05),transparent_26%),linear-gradient(180deg,rgba(255,255,255,0.04),transparent_20%,rgba(0,0,0,0.08))]" />
      <div className="hud-world-grid pointer-events-none absolute inset-0 opacity-50" />
      <div className="hud-vignette pointer-events-none absolute inset-0" />

      <header className="sticky top-0 z-40 border-b border-[color:var(--app-border)] bg-[color:var(--app-surface)]/85 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[100rem] flex-col gap-3 px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-[color:var(--app-muted)]">{copy.deck}</p>
            <h1 className="mt-1 text-xl font-semibold text-[color:var(--app-text)]">{t('admin.auditTitle')}</h1>
            <p className="mt-1 max-w-3xl text-sm text-[color:var(--app-muted)]">{copy.lead}</p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/chat"
              className="rounded-2xl border border-[color:var(--app-border)] bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--app-text)] transition hover:border-white/20 hover:bg-white/[0.08]"
            >
              {copy.back}
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-[1]">
        <AdminDashboardPage />
      </main>
    </div>
  )
}
