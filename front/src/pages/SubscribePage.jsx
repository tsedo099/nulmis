import { useEffect, useMemo, useRef, useState } from 'react'
import { loadStripe } from '@stripe/stripe-js'
import { Link } from 'react-router-dom'
import { clsx } from 'clsx'
import { motion } from 'framer-motion'
import { useAuthStore } from '../stores/authStore'
import { useLanguageStore } from '../stores/languageStore'
import { createCheckoutSession, getBillingPlans } from '../lib/authApi'
import {
  DEFAULT_PROFILE_PREVIEW_CUSTOM_ACCENT_ID,
  DEFAULT_PROFILE_PREVIEW_THEME_ID,
  PROFILE_PREVIEW_CUSTOM_ACCENTS,
  PROFILE_PREVIEW_THEMES,
  resolveProfilePreviewTheme,
} from '../lib/premiumThemes'
import { isSubscriptionActive } from '../lib/subscription'
import MagicRings from '../components/effects/MagicRings'
import { PremiumAvatar } from '../components/profile/PremiumAvatar'

const stripePromise = loadStripe(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || '')
const MotionDiv = motion.div

function formatPlanAmount(plan) {
  if (!plan?.unitAmount || !plan?.currency) return ''
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: String(plan.currency).toUpperCase(),
  }).format(plan.unitAmount / 100)
}

function formatPlanInterval(plan) {
  if (!plan?.interval) return 'Subscription'
  const count = plan.intervalCount || 1
  const unit = count === 1 ? plan.interval : `${plan.interval}s`
  return count === 1 ? `per ${unit}` : `every ${count} ${unit}`
}

function formatPlanLabel(plan) {
  if (!plan?.interval) return 'Subscription'
  if (plan.interval === 'year') return 'Annual'
  if (plan.interval === 'month') return 'Monthly'
  if (plan.interval === 'day') return 'Daily'
  if (plan.interval === 'week') return 'Weekly'
  return plan.interval
}

function formatDate(value, language) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(language === 'mn' ? 'mn-MN' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function ProfilePreviewShowcase({ preset, displayName, email, subscribed, avatarSrc, nameColor = '' }) {
  return (
    <div
      className="relative overflow-hidden rounded-[1.6rem] border"
      style={preset.shellStyle}
    >
      <div className="pointer-events-none absolute inset-0 opacity-95" style={preset.haloStyle} />
      <div className="relative z-[1]">
        <div className="h-20 border-b border-white/10" style={preset.bannerStyle} />
        <div className="px-4 pb-4">
          <div className="-mt-8 flex items-start justify-between gap-3">
            <div className={clsx('relative', subscribed ? 'z-[4]' : 'z-[2]')}>
              <PremiumAvatar
                src={avatarSrc}
                label={displayName}
                size="md"
                palette={subscribed ? 'gold' : 'cyanPink'}
                active={subscribed}
                hoverable={false}
                frameClassName="border-[4px] border-[#1f2029]"
              />
            </div>
            <span
              className="mt-3 rounded-full border px-2.5 py-1 text-[0.58rem] font-black uppercase tracking-[0.16em]"
              style={preset.badgeStyle}
            >
              Preview
            </span>
          </div>

          <div className="mt-3 min-w-0">
            <p className="truncate text-sm font-black uppercase tracking-[0.18em] text-white/60">{preset.label}</p>
            <p className="truncate text-[1.15rem] font-semibold" style={nameColor ? { ...preset.usernameStyle, color: nameColor } : preset.usernameStyle}>
              {displayName}
            </p>
            <p className="mt-1 text-sm text-white/74">{email}</p>
          </div>

          <div className="mt-4 rounded-[1rem] border border-white/10 p-4" style={preset.fieldStyle}>
            <p className="text-sm leading-6 text-white/68">This is the compact card people see when they tap your avatar.</p>
          </div>
        </div>
      </div>
    </div>
  )
}

export function SubscribePage() {
  const user = useAuthStore((s) => s.user)
  const setProfilePreviewTheme = useAuthStore((s) => s.setProfilePreviewTheme)
  const setProfilePreviewAccent = useAuthStore((s) => s.setProfilePreviewAccent)
  const uploadProfilePreviewBackground = useAuthStore((s) => s.uploadProfilePreviewBackground)
  const clearProfilePreviewBackground = useAuthStore((s) => s.clearProfilePreviewBackground)
  const isUploadingProfilePreviewBackground = useAuthStore((s) => s.isUploadingProfilePreviewBackground)
  const language = useLanguageStore((s) => s.language)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [themeSavingId, setThemeSavingId] = useState('')
  const [accentSavingId, setAccentSavingId] = useState('')
  const [backgroundClearing, setBackgroundClearing] = useState(false)
  const [plans, setPlans] = useState([])
  const [plansLoading, setPlansLoading] = useState(true)
  const [selectedPriceId, setSelectedPriceId] = useState('')
  const backgroundInputRef = useRef(null)

  const hasActiveSubscription = isSubscriptionActive(user)
  const displayName = user?.username || user?.email || 'Guest'
  const email = user?.email || 'No email'
  const subscriptionDate = formatDate(user?.subscription?.expiresAt, language)
  const activePreviewTheme = resolveProfilePreviewTheme(user?.profilePreviewTheme || DEFAULT_PROFILE_PREVIEW_THEME_ID, {
    accentId: user?.profilePreviewAccent || DEFAULT_PROFILE_PREVIEW_CUSTOM_ACCENT_ID,
    backgroundUrl: user?.profilePreviewBackgroundUrl || '',
  })
  const activeCustomAccentId = user?.profilePreviewAccent || DEFAULT_PROFILE_PREVIEW_CUSTOM_ACCENT_ID

  const publishableKeyOk = useMemo(() => {
    const key = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY
    return typeof key === 'string' && key.startsWith('pk_')
  }, [])

  useEffect(() => {
    let cancelled = false
    setPlansLoading(true)

    void getBillingPlans()
      .then((payload) => payload?.plans || [])
      .then((nextPlans) => {
        if (cancelled) return
        setPlans(nextPlans)
        setSelectedPriceId(nextPlans[0]?.id || '')
      })
      .catch((err) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Could not load Stripe plans')
      })
      .finally(() => {
        if (!cancelled) setPlansLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  async function handleSubscribe(priceId = selectedPriceId) {
    setLoading(true)
    setError('')
    try {
      if (!publishableKeyOk) throw new Error('MISSING_PUBLISHABLE_KEY')
      const stripe = await stripePromise
      if (!stripe) throw new Error('STRIPE_INIT')
      if (!priceId) throw new Error('MISSING_PRICE')

      const payload = await createCheckoutSession({ successPath: '/subscribe', cancelPath: '/subscribe', priceId })
      if (payload?.url) {
        window.location.assign(payload.url)
        return
      }
      if (!payload?.sessionId) throw new Error('MISSING_SESSION')
      const result = await stripe.redirectToCheckout({ sessionId: payload.sessionId })
      if (result?.error) throw new Error(result.error.message || 'Subscription failed')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Subscription failed'
      if (message === 'MISSING_PUBLISHABLE_KEY') setError('VITE_STRIPE_PUBLISHABLE_KEY is not configured yet.')
      else if (message === 'STRIPE_INIT') setError('Stripe failed to initialize.')
      else if (message === 'MISSING_PRICE') setError('No Stripe price selected yet.')
      else if (message === 'MISSING_SESSION') setError('Missing checkout session.')
      else setError(message)
    } finally {
      setLoading(false)
    }
  }

  async function handleThemeSelect(themeId) {
    if (!hasActiveSubscription) return
    setThemeSavingId(themeId)
    setError('')
    const result = await setProfilePreviewTheme(themeId)
    if (!result?.ok) {
      setError(result?.error?.message || 'Could not update preview theme.')
    }
    setThemeSavingId('')
  }

  const features = [
    {
      title: 'Speech to text',
      description: 'Voice-to-text preview lane for turning spoken moments into readable notes.',
      state: 'Preview',
      href: '',
    },
    {
      title: 'AI semantic search',
      description: 'Open the meaning-aware search deck and jump to relevant threads fast.',
      state: hasActiveSubscription ? 'Unlocked' : 'Locked',
      href: hasActiveSubscription ? '/search' : '',
    },
    {
      title: 'AI chatbot',
      description:
        'Free users get 3 AI questions per 24 hours starting from the first sent question. Subscription users get unlimited AI requests.',
      state: 'Live',
      href: '/chatbot',
    },
    {
      title: 'Customize name color',
      description: 'Subscribers can customize their profile name color and premium preview look.',
      state: hasActiveSubscription ? 'Unlocked' : 'Locked',
      href: '',
    },
  ]

  return (
    <div className="min-h-full min-w-0 flex-1 px-4 py-5 md:px-6">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
        <section className="relative overflow-hidden rounded-[2rem] border border-cyan-300/18 bg-[linear-gradient(145deg,#0b1025_0%,#10183d_42%,#250f33_100%)] p-6 shadow-[0_34px_70px_-36px_rgba(0,0,0,0.88)] md:p-8">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(66,252,255,0.18),transparent_32%),radial-gradient(circle_at_bottom_right,rgba(252,66,255,0.2),transparent_34%),linear-gradient(120deg,transparent_0%,rgba(255,255,255,0.04)_38%,transparent_62%)]" />
          <div className="pointer-events-none absolute right-[-4rem] top-[-2rem] h-[22rem] w-[22rem] opacity-90">
            <MagicRings
              color="#fc42ff"
              colorTwo="#42fcff"
              ringCount={8}
              speed={1}
              attenuation={10}
              lineThickness={2}
              baseRadius={0.35}
              radiusStep={0.1}
              scaleRate={0.1}
              opacity={1}
              blur={0}
              noiseAmount={0.1}
              rotation={0}
              ringGap={1.5}
              fadeIn={0.7}
              fadeOut={0.5}
              followMouse={false}
              mouseInfluence={0.55}
              hoverScale={1.2}
              parallax={0.05}
              clickBurst={false}
            />
          </div>

          <div className="relative z-[1] grid gap-6 lg:grid-cols-[1.18fr_0.82fr]">
            <div>
              <div className="inline-flex rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1 text-[0.68rem] font-black uppercase tracking-[0.22em] text-cyan-100">
                Subscription
              </div>
              <h1 className="mt-4 max-w-2xl bg-[linear-gradient(135deg,#42fcff_0%,#ff4fd8_100%)] bg-clip-text text-3xl font-black tracking-[-0.04em] text-transparent md:text-[3.2rem]">
                Profile Preview Lab
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-7 text-cyan-50/78 md:text-base">
                Unlock the cyan x pink premium layer, launch AI tools, and customize how your profile preview card looks when people tap your avatar.
              </p>
              <p className="mt-3 max-w-2xl text-sm leading-7 text-cyan-100/74">
                AI chat free trial is limited to 3 questions per 24 hours for each user, starting from their first sent question. Subscription users can send unlimited AI requests.
              </p>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {features.map((feature, index) => (
                  <MotionDiv
                    key={feature.title}
                    initial={{ opacity: 0, y: 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.08 * index, duration: 0.35, ease: 'easeOut' }}
                    className="relative overflow-hidden rounded-[1.4rem] border border-white/10 bg-white/[0.04] p-4 backdrop-blur-xl"
                  >
                    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(66,252,255,0.12),transparent_36%),radial-gradient(circle_at_bottom_right,rgba(252,66,255,0.1),transparent_34%)] opacity-80" />
                    <div className="relative z-[1]">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-white">{feature.title}</p>
                          <p className="mt-2 text-sm leading-6 text-white/66">{feature.description}</p>
                        </div>
                        <span
                          className={clsx(
                            'rounded-full border px-2.5 py-1 text-[0.58rem] font-black uppercase tracking-[0.18em]',
                            feature.state === 'Live' || feature.state === 'Unlocked'
                              ? 'border-cyan-300/24 bg-cyan-300/12 text-cyan-100'
                              : 'border-pink-300/20 bg-pink-300/12 text-pink-100',
                          )}
                        >
                          {feature.state}
                        </span>
                      </div>
                      {feature.href ? (
                        <Link
                          to={feature.href}
                          className="mt-4 inline-flex rounded-full border border-white/12 bg-black/20 px-3 py-1.5 text-[0.66rem] font-black uppercase tracking-[0.16em] text-white/88 transition hover:border-cyan-300/26 hover:text-cyan-50"
                        >
                          Open
                        </Link>
                      ) : (
                        <span className="mt-4 inline-flex rounded-full border border-white/12 bg-black/20 px-3 py-1.5 text-[0.66rem] font-black uppercase tracking-[0.16em] text-white/68">
                          {feature.state === 'Locked' ? 'Buy now' : 'Soon'}
                        </span>
                      )}
                    </div>
                  </MotionDiv>
                ))}
              </div>
            </div>

            <div className="rounded-[1.8rem] border border-cyan-300/18 bg-[linear-gradient(180deg,rgba(5,9,24,0.88),rgba(16,14,30,0.92))] p-5 shadow-[0_24px_54px_-28px_rgba(66,252,255,0.34)] backdrop-blur-2xl">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[0.68rem] font-black uppercase tracking-[0.22em] text-cyan-100/72">
                    {hasActiveSubscription ? 'Active now' : 'Premium plan'}
                  </p>
                  <h2 className="mt-2 text-2xl font-bold text-white">
                    {hasActiveSubscription ? 'Subscription unlocked' : 'Subscription access'}
                  </h2>
                  <p className="mt-2 max-w-sm text-sm leading-6 text-white/68">
                    {hasActiveSubscription
                      ? 'Your premium layer is live. Profile preview customization is now unlocked.'
                      : 'Stripe checkout returns here and unlocks the premium visual layer instantly.'}
                  </p>
                </div>
                <PremiumAvatar
                  src={user?.profileImageUrl}
                  label={displayName}
                  size="lg"
                  palette="gold"
                  active={hasActiveSubscription}
                  hoverable
                />
              </div>

              <div className="mt-5 rounded-[1.35rem] border border-white/10 bg-white/[0.04] p-4">
                <p className="text-[0.62rem] font-black uppercase tracking-[0.18em] text-white/54">
                  Current profile
                </p>
                <p className="mt-2 text-lg font-semibold text-white">{displayName}</p>
                <p className="mt-1 text-sm leading-6 text-white/64">
                  {hasActiveSubscription
                    ? subscriptionDate
                      ? `Active until ${subscriptionDate}`
                      : 'Active subscription detected.'
                    : 'Gold halo appears here after subscription activation.'}
                </p>
              </div>

              {!hasActiveSubscription ? (
                <div className="mt-5 space-y-3">
                  {plansLoading ? (
                    <div className="rounded-[1.2rem] border border-white/10 bg-white/[0.04] px-4 py-4 text-sm text-white/68">
                      Loading plans...
                    </div>
                  ) : (
                    plans.map((plan) => {
                      const selected = selectedPriceId === plan.id
                      return (
                        <button
                          key={plan.id}
                          type="button"
                          onClick={() => setSelectedPriceId(plan.id)}
                          className={clsx(
                            'w-full rounded-[1.2rem] border px-4 py-4 text-left transition',
                            selected
                              ? 'border-cyan-300/28 bg-[linear-gradient(135deg,rgba(66,252,255,0.16),rgba(252,66,255,0.18))]'
                              : 'border-white/10 bg-white/[0.04]',
                          )}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <p className="text-sm font-black uppercase tracking-[0.18em] text-white/74">{formatPlanLabel(plan)}</p>
                              <p className="mt-1 text-2xl font-black text-white">{formatPlanAmount(plan)}</p>
                              <p className="mt-1 text-sm text-white/62">{formatPlanInterval(plan)}</p>
                            </div>
                            <span
                              className={clsx(
                                'rounded-full border px-3 py-1 text-[0.58rem] font-black uppercase tracking-[0.18em]',
                                selected
                                  ? 'border-cyan-300/24 bg-cyan-300/12 text-cyan-100'
                                  : 'border-white/10 bg-black/20 text-white/64',
                              )}
                            >
                              {selected ? 'Selected' : 'Choose'}
                            </span>
                          </div>
                        </button>
                      )
                    })
                  )}

                  <button
                    type="button"
                    onClick={() => void handleSubscribe()}
                    disabled={loading || !selectedPriceId || plansLoading}
                    className="inline-flex w-full items-center justify-center rounded-[1.2rem] border border-cyan-300/28 bg-[linear-gradient(135deg,rgba(66,252,255,0.26),rgba(252,66,255,0.28))] px-4 py-3 text-sm font-black uppercase tracking-[0.18em] text-white transition hover:scale-[1.01] hover:border-cyan-200/36 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {loading ? 'Redirecting...' : 'Buy now'}
                  </button>
                </div>
              ) : (
                <div className="mt-5 rounded-[1.2rem] border border-cyan-300/18 bg-cyan-300/10 px-4 py-3 text-sm text-cyan-50">
                  Your preview theme is saved to your profile and used across preview modal/page surfaces.
                </div>
              )}

              {!publishableKeyOk ? (
                <p className="mt-3 text-xs text-amber-100/84">VITE_STRIPE_PUBLISHABLE_KEY is not configured yet.</p>
              ) : null}

              {error ? (
                <div className="mt-4 rounded-[1.1rem] border border-rose-300/24 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
                  {error}
                </div>
              ) : null}
            </div>
          </div>
        </section>

        <section className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="rounded-[1.8rem] border border-cyan-300/14 bg-[linear-gradient(180deg,rgba(10,15,34,0.95),rgba(14,12,28,0.96))] p-5 shadow-[0_28px_54px_-36px_rgba(0,0,0,0.82)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[0.68rem] font-black uppercase tracking-[0.18em] text-cyan-100/64">
                  Preview Lab
                </p>
                <h2 className="mt-2 text-2xl font-bold text-white">Current preview style</h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-white/68">
                  {hasActiveSubscription
                    ? 'Pick how your avatar preview card looks when someone opens your profile.'
                    : 'Unlock subscription to apply these preview styles to your profile card.'}
                </p>
              </div>
              <span
                className={clsx(
                  'rounded-full border px-3 py-1 text-[0.62rem] font-black uppercase tracking-[0.16em]',
                  hasActiveSubscription
                    ? 'border-cyan-300/24 bg-cyan-300/10 text-cyan-100'
                    : 'border-pink-300/20 bg-pink-300/12 text-pink-100',
                )}
              >
                {hasActiveSubscription ? 'Unlocked' : 'Locked'}
              </span>
            </div>

            <div className="mt-5">
              <ProfilePreviewShowcase
                preset={activePreviewTheme}
                displayName={displayName}
                email={email}
                subscribed={hasActiveSubscription}
                nameColor={user?.profileNameColor || ''}
              />
            </div>
          </div>

          <div className="rounded-[1.8rem] border border-pink-300/14 bg-[linear-gradient(180deg,rgba(13,12,30,0.96),rgba(12,16,34,0.96))] p-5 shadow-[0_28px_54px_-36px_rgba(0,0,0,0.82)]">
            <div className="grid gap-3">
              {PROFILE_PREVIEW_THEMES.map((preset) => {
                const selected = preset.id === (user?.profilePreviewTheme || DEFAULT_PROFILE_PREVIEW_THEME_ID)
                const saving = themeSavingId === preset.id

                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => void handleThemeSelect(preset.id)}
                    aria-pressed={selected}
                    disabled={!hasActiveSubscription || saving}
                    className={clsx(
                      'text-left rounded-[1.4rem] border p-4 transition-all',
                      selected
                        ? 'border-cyan-300/26 bg-[linear-gradient(135deg,rgba(66,252,255,0.12),rgba(252,66,255,0.12))] shadow-[0_16px_28px_-24px_rgba(66,252,255,0.48)]'
                        : 'border-white/10 bg-white/[0.03]',
                      !hasActiveSubscription && 'cursor-not-allowed opacity-70',
                    )}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">{preset.label}</p>
                        <p className="mt-1 text-[0.72rem] font-black uppercase tracking-[0.16em] text-cyan-100/62">
                          {preset.accent}
                        </p>
                        <p className="mt-3 text-sm leading-6 text-white/66">{preset.description}</p>
                      </div>
                      <span
                        className={clsx(
                          'shrink-0 rounded-full border px-2.5 py-1 text-[0.58rem] font-black uppercase tracking-[0.16em]',
                          selected
                            ? 'border-cyan-300/24 bg-cyan-300/12 text-cyan-100'
                            : 'border-white/10 bg-black/20 text-white/72',
                        )}
                      >
                        {saving ? 'Saving...' : selected ? 'Active' : 'Use style'}
                      </span>
                    </div>

                    <div className="mt-4">
                      <ProfilePreviewShowcase
                        preset={preset}
                        displayName={displayName}
                        email={email}
                        subscribed={hasActiveSubscription}
                        nameColor={preset.id === (user?.profilePreviewTheme || DEFAULT_PROFILE_PREVIEW_THEME_ID) ? user?.profileNameColor || '' : ''}
                      />
                    </div>
                  </button>
                )
              })}
            </div>

            {!hasActiveSubscription ? (
              <div className="mt-4 rounded-[1.2rem] border border-pink-300/18 bg-pink-300/10 px-4 py-3 text-sm text-pink-100">
                Premium required to apply preview themes.
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  )
}
