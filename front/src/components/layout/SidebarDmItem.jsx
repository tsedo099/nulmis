import { clsx } from 'clsx'
import { motion } from 'framer-motion'

const MotionDiv = motion.div

function getInitial(value) {
  return (value || '?').slice(0, 1).toUpperCase()
}

export function SidebarDmItem({
  channel,
  active,
  onSelect,
  onAvatarClick,
  status = 'offline',
  unreadCount = 0,
  menuOpen = false,
  onMenuToggle,
  menuItems = [],
}) {
  const label = channel.peer?.username || channel.name || 'Direct message'
  const profileImageUrl = channel.peer?.profileImageUrl || null
  const hasMenu = menuItems.length > 0

  return (
    <MotionDiv
      whileHover={{ x: 2 }}
      className={clsx(
        'group relative flex w-full items-center gap-2 rounded-[1rem] px-2.5 py-2 transition-colors',
        active
          ? 'bg-[color:var(--app-surface-2)] text-[color:var(--app-text)]'
          : 'text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-2)]/78',
      )}
    >
      <MotionDiv
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onSelect?.(event)
          }
        }}
        whileTap={{ scale: 0.985 }}
        className="flex min-w-0 flex-1 items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--app-accent)]/35 focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--app-surface)]"
      >
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              onAvatarClick?.(event)
            }}
            className={clsx(
              'flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border text-sm font-semibold uppercase text-[color:var(--app-text)]',
              active ? 'border-[color:var(--app-accent)]/24' : 'border-[color:var(--app-border)]',
            )}
            style={{
              background:
                'linear-gradient(145deg, rgba(38,38,38,0.96), rgba(26,26,26,0.94))',
            }}
          >
            {profileImageUrl ? (
              <img
                src={profileImageUrl}
                alt={label}
                className="h-full w-full object-cover"
              />
            ) : (
              getInitial(label)
            )}
          </button>
          {(status === 'online' || status === 'offline') && (
            <>
              {status === 'online' ? (
                <span className="sidebar-online-pulse absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-[color:var(--app-online)]" />
              ) : null}
              <span
                className={clsx(
                  'absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[color:var(--app-surface)]',
                  status === 'online'
                    ? 'bg-[color:var(--app-online)]'
                    : 'bg-white',
                )}
              />
            </>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className={clsx(
                'truncate text-[0.95rem] font-medium leading-none',
                active ? 'text-[color:var(--app-text)]' : 'text-[color:var(--app-text)]/90',
              )}
            >
              {label}
            </span>
            {unreadCount > 0 ? (
              <span className="min-w-[1.25rem] rounded-full bg-rose-500 px-1.5 py-0.5 text-center text-[0.64rem] font-semibold leading-none text-white shadow-[0_0_12px_rgba(244,63,94,0.38)]">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            ) : null}
          </div>
        </div>
      </MotionDiv>

      {hasMenu ? (
        <div className="relative shrink-0" data-friend-menu-root>
          <button
            type="button"
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              onMenuToggle?.()
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[color:var(--app-muted)] transition-colors hover:bg-[color:var(--app-surface)] hover:text-[color:var(--app-text)]"
            aria-label={`${label} actions`}
            aria-expanded={menuOpen}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
              <path d="M12 5.5h.01" />
              <path d="M12 12h.01" />
              <path d="M12 18.5h.01" />
            </svg>
          </button>

          {menuOpen ? (
            <div className="absolute right-0 top-[calc(100%+0.35rem)] z-30 min-w-[9rem] overflow-hidden rounded-[0.9rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-1 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.55)] backdrop-blur-xl">
              {menuItems.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={item.disabled}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    item.onClick?.()
                  }}
                  className={clsx(
                    'flex w-full items-center rounded-[0.75rem] px-3 py-2 text-left text-sm transition-colors disabled:opacity-60',
                    item.tone === 'danger'
                      ? 'text-rose-300 hover:bg-rose-500/12 hover:text-rose-200'
                      : 'text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-2)]',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </MotionDiv>
  )
}
