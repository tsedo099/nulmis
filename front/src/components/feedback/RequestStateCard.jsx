export function RequestStateCard({
  title,
  message,
  variant = 'neutral',
  actionLabel = '',
  onAction,
}) {
  const tone =
    variant === 'error'
      ? 'border-rose-400/24 bg-rose-500/10 text-rose-100'
      : variant === 'loading'
        ? 'border-sky-400/24 bg-sky-500/10 text-sky-100'
        : 'border-white/10 bg-white/[0.04] text-slate-200'

  return (
    <div className={`rounded-[1.4rem] border px-5 py-4 shadow-[0_22px_44px_-30px_rgba(0,0,0,0.82)] ${tone}`}>
      <p className="text-sm font-semibold">{title}</p>
      {message && <p className="mt-1 text-sm leading-relaxed text-inherit/85">{message}</p>}
      {onAction && actionLabel ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onAction}
            className="rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-white"
          >
            {actionLabel}
          </button>
        </div>
      ) : null}
    </div>
  )
}
