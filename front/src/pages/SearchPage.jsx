import { AISearchPanel } from '../components/search/AISearchPanel'
import { useAuthStore } from '../stores/authStore'
import { isSubscriptionActive } from '../lib/subscription'
import { Link } from 'react-router-dom'

export function SearchPage() {
  const user = useAuthStore((s) => s.user)
  const hasActiveSubscription = isSubscriptionActive(user)

  if (!hasActiveSubscription) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <div className="w-full max-w-xl rounded-[1.8rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface)]/95 p-6 text-center shadow-[0_30px_80px_-40px_rgba(0,0,0,0.75)]">
          <p className="text-[0.68rem] font-black uppercase tracking-[0.2em] text-[color:var(--app-accent)]">
            Subscription feature
          </p>
          <h1 className="mt-3 text-2xl font-bold text-[color:var(--app-text)]">AI Semantic Search</h1>
          <p className="mt-3 text-sm leading-7 text-[color:var(--app-muted)]">
            This feature is available only for users with an active subscription.
          </p>
          <Link
            to="/subscribe"
            className="mt-5 inline-flex rounded-full border border-[color:var(--app-accent)]/24 bg-[color:var(--app-accent)]/10 px-4 py-2 text-sm font-semibold text-[color:var(--app-text)]"
          >
            Open subscription
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AISearchPanel />
    </div>
  )
}
