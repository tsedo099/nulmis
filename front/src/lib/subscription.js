export function isSubscriptionActive(user) {
  if (user?.subscription?.status !== 'active') return false

  if (!user?.subscription?.expiresAt) return true

  const expiresAt = new Date(user.subscription.expiresAt).getTime()
  if (Number.isNaN(expiresAt)) return true

  return expiresAt > Date.now()
}
