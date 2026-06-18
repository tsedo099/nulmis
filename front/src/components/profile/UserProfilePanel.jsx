import { clsx } from 'clsx'
import { PremiumAvatar } from './PremiumAvatar'
import {
  DEFAULT_PROFILE_PREVIEW_CUSTOM_ACCENT_ID,
  DEFAULT_PROFILE_PREVIEW_THEME_ID,
  resolveProfilePreviewTheme,
} from '../../lib/premiumThemes'
import { DEFAULT_PROFILE_BANNER_ID, getProfileBannerStyle } from '../../lib/profileBannerPresets'

function getRelationshipLabel(friendship) {
  if (!friendship) return 'Not connected'
  if (friendship.status === 'blocked') return 'Blocked'
  if (friendship.status === 'accepted') return 'Friend'
  return friendship.direction === 'incoming' ? 'Incoming request' : 'Pending request'
}

function getPreviewPalette(theme, subscriptionActive) {
  if (subscriptionActive) {
    return {
      glow: 'rgba(255, 196, 83, 0.22)',
      card: 'linear-gradient(180deg, #1d1f27 0%, #181a22 100%)',
    }
  }

  return {
    glow: 'rgba(88, 101, 242, 0.18)',
    card: 'linear-gradient(180deg, #1f2028 0%, #181a22 100%)',
  }
}

function getUsernameStyle(theme, user) {
  if (user?.subscription?.active && user?.profileNameColor) {
    return {
      ...theme.usernameStyle,
      color: user.profileNameColor,
    }
  }
  return theme.usernameStyle
}

function PageProfilePanel({
  user,
  theme,
  friendship,
  isCurrentUser,
  isOnline,
  messageDraft,
  onMessageDraftChange,
  onSendMessage,
  onAddFriend,
  onBlockUser,
  onOpenProfile,
  sendingMessage,
  addingFriend,
  addFriendLabel,
  blockingUser,
}) {
  return (
    <div className="relative overflow-hidden rounded-[2rem] border p-6 md:p-7 backdrop-blur-2xl" style={theme.shellStyle}>
      <div className="pointer-events-none absolute inset-0 opacity-95" style={theme.haloStyle} />
      <div className="pointer-events-none absolute inset-x-6 top-4 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.16),transparent)]" />

      <div className="relative z-[1]">
        <div className="flex items-start gap-4">
          <div className={clsx('relative', user.subscription?.active ? 'z-[4]' : 'z-[2]')}>
            <PremiumAvatar
              src={user.profileImageUrl}
              label={user.username || user.email || 'User'}
              size="lg"
              palette={user.subscription?.active ? 'gold' : 'cyanPink'}
              active={Boolean(user.subscription?.active)}
              hoverable={false}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {onOpenProfile ? (
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="truncate text-left text-xl font-black tracking-[-0.03em] transition-opacity hover:opacity-85"
                  style={getUsernameStyle(theme, user)}
                >
                  {user.username || 'Unknown'}
                </button>
              ) : (
                <h1 className="truncate text-left text-xl font-black tracking-[-0.03em]" style={getUsernameStyle(theme, user)}>
                  {user.username || 'Unknown'}
                </h1>
              )}
            </div>

            <p className="mt-2 break-all text-sm text-white/70">{user.email || 'No email available'}</p>

            <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.7rem]">
              <span
                className={clsx(
                  'rounded-full border px-2.5 py-1 font-semibold uppercase tracking-[0.14em]',
                  isOnline
                    ? 'border-emerald-300/26 bg-emerald-300/12 text-emerald-100'
                    : 'border-white/18 bg-white/10 text-white',
                )}
              >
                {isOnline ? 'Online' : 'Offline'}
              </span>
              {!isCurrentUser ? (
                <span
                  className="rounded-full border px-2.5 py-1 font-semibold uppercase tracking-[0.14em]"
                  style={theme.badgeStyle}
                >
                  {getRelationshipLabel(friendship)}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {!isCurrentUser ? (
          <div className="mt-5 space-y-3">
            <label className="block">
              <span className="text-[0.64rem] font-black uppercase tracking-[0.18em] text-white/54">Message</span>
              <textarea
                value={messageDraft}
                onChange={(event) => onMessageDraftChange?.(event.target.value)}
                rows={4}
                placeholder="Write a quick message..."
                className="mt-2 w-full resize-none rounded-[1.2rem] border px-4 py-3 text-sm outline-none transition focus:scale-[1.002] focus:border-white/18"
                style={theme.fieldStyle}
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {onAddFriend ? (
                  <button
                    type="button"
                    onClick={() => void onAddFriend?.()}
                    disabled={addingFriend}
                    className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-4 py-2 text-xs font-black uppercase tracking-[0.18em] text-emerald-100 transition hover:bg-emerald-400/16 disabled:opacity-60"
                  >
                    {addingFriend ? 'Working...' : addFriendLabel || 'Add friend'}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void onBlockUser?.()}
                  disabled={blockingUser}
                  className="rounded-full border border-rose-300/20 bg-rose-400/10 px-4 py-2 text-xs font-black uppercase tracking-[0.18em] text-rose-100 transition hover:bg-rose-400/16 disabled:opacity-60"
                >
                  {blockingUser ? 'Blocking...' : 'Block'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => void onSendMessage?.()}
                disabled={sendingMessage || !messageDraft.trim()}
                className="rounded-full border px-4 py-2 text-xs font-black uppercase tracking-[0.18em] text-white transition disabled:opacity-50"
                style={theme.badgeStyle}
              >
                {sendingMessage ? 'Sending...' : 'Send message'}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 rounded-[1.2rem] border border-white/10 bg-black/16 px-4 py-3 text-sm leading-6 text-white/74">
            This is your public profile preview. Your selected premium style appears here for everyone who opens it.
          </div>
        )}
      </div>
    </div>
  )
}

function PopoverProfilePanel({
  user,
  theme,
  friendship,
  isCurrentUser,
  isOnline,
  messageDraft,
  onMessageDraftChange,
  onSendMessage,
  onAddFriend,
  onBlockUser,
  onOpenProfile,
  sendingMessage,
  addingFriend,
  addFriendLabel,
  blockingUser,
}) {
  const subscriptionActive = Boolean(user.subscription?.active)
  const palette = getPreviewPalette(theme, subscriptionActive)
  const bannerStyle = getProfileBannerStyle(user.profileBannerColor || DEFAULT_PROFILE_BANNER_ID)

  return (
    <div
      className="relative overflow-hidden rounded-[1.1rem] border bg-[#1f2026]"
      style={{
        background: palette.card,
        borderColor: 'rgba(255,255,255,0.08)',
        boxShadow: `0 14px 34px rgba(0,0,0,0.24), 0 0 0 1px rgba(255,255,255,0.02), 0 0 34px ${palette.glow}`,
      }}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-20 opacity-80"
        style={{
          background: 'linear-gradient(180deg, rgba(255,255,255,0.06), transparent)',
        }}
      />
      <div className="relative z-[1]">
        <div className="h-[4.8rem] border-b border-white/10" style={bannerStyle} />

        <div className="px-4 pb-3">
          <div className="-mt-[3.15rem] flex items-start justify-between gap-2.5">
            <div className={clsx('relative shrink-0', subscriptionActive ? 'z-[4]' : 'z-[2]')}>
              <div className="relative">
                <PremiumAvatar
                  src={user.profileImageUrl}
                  label={user.username || user.email || 'User'}
                  size="md"
                  palette={subscriptionActive ? 'gold' : 'cyanPink'}
                  active={subscriptionActive}
                  hoverable={false}
                  frameClassName="border-[3px] border-[#1f2026]"
                />
              </div>
              <span
                className={clsx(
                  'absolute bottom-1 right-1 h-3.5 w-3.5 rounded-full border-[2px] border-[#1f2026]',
                  isOnline ? 'bg-emerald-400' : 'bg-white',
                )}
              />
            </div>

            {!isCurrentUser ? (
              <div className="mt-1.5 flex items-center gap-1.5">
                {onAddFriend ? (
                  <button
                    type="button"
                    onClick={() => void onAddFriend?.()}
                    disabled={addingFriend}
                    className="rounded-full border border-emerald-300/18 bg-emerald-400/10 px-2.5 py-1 text-[0.58rem] font-black uppercase tracking-[0.16em] text-emerald-100 transition hover:bg-emerald-400/16 disabled:opacity-55"
                  >
                    {addingFriend ? 'Working...' : addFriendLabel || 'Add friend'}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void onBlockUser?.()}
                  disabled={blockingUser}
                  className="rounded-full border border-white/10 bg-black/12 px-2.5 py-1 text-[0.58rem] font-black uppercase tracking-[0.16em] text-white/78 transition hover:bg-black/18 disabled:opacity-55"
                >
                  {blockingUser ? 'Blocking...' : 'Block'}
                </button>
              </div>
            ) : null}
          </div>

          <div className="mt-3 min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-1.5">
                <span
                  className="rounded-full border px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-[0.18em]"
                  style={{
                    borderColor: 'rgba(255,255,255,0.08)',
                    background: 'rgba(255,255,255,0.04)',
                    color: 'rgba(255,255,255,0.72)',
                  }}
              >
                Preview
              </span>
              {subscriptionActive ? (
                <span
                  className="rounded-full border px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-[0.18em]"
                  style={{
                    borderColor: 'rgba(255,214,102,0.28)',
                    background: 'rgba(255,214,102,0.12)',
                    color: '#fff0bf',
                  }}
                >
                  Premium
                </span>
              ) : null}
            </div>
            {onOpenProfile ? (
              <button
                type="button"
                onClick={onOpenProfile}
                className="max-w-full truncate text-left text-[1.1rem] font-black tracking-[-0.03em] transition-opacity hover:opacity-85"
                style={{ ...getUsernameStyle(theme, user), textShadow: 'none' }}
              >
                {user.username || 'Unknown'}
              </button>
            ) : (
              <h2 className="truncate text-[1.1rem] font-black tracking-[-0.03em]" style={{ ...getUsernameStyle(theme, user), textShadow: 'none' }}>
                {user.username || 'Unknown'}
              </h2>
            )}

            <p className="mt-0.5 break-all text-[0.78rem] text-white/72">{user.email || 'No email available'}</p>
            <div className="mt-1 flex items-center gap-2">
              <p className={clsx('text-[0.68rem] font-medium', isOnline ? 'text-emerald-300' : 'text-white')}>
                {isOnline ? 'Online now' : 'Offline'}
              </p>
              {!isCurrentUser ? (
                <span
                  className="rounded-full border px-2 py-0.5 text-[0.52rem] font-black uppercase tracking-[0.18em]"
                  style={{
                    borderColor: 'rgba(255,255,255,0.08)',
                    background: 'rgba(255,255,255,0.04)',
                    color: 'rgba(255,255,255,0.56)',
                  }}
                >
                  {getRelationshipLabel(friendship)}
                </span>
              ) : null}
            </div>
          </div>

          {!isCurrentUser ? (
            <div className="mt-2">
              <label className="block">
                <textarea
                  value={messageDraft}
                  onChange={(event) => onMessageDraftChange?.(event.target.value)}
                  rows={1}
                  placeholder={`Message @${user.username || 'member'}`}
                  className="w-full resize-none rounded-[0.85rem] border px-3 py-2 text-[0.8rem] outline-none transition focus:border-white/18"
                  style={{
                    ...theme.fieldStyle,
                    background: '#2a2d37',
                    borderColor: 'rgba(255,255,255,0.08)',
                    boxShadow: `inset 0 0 0 1px rgba(255,255,255,0.02), 0 0 0 1px transparent`,
                  }}
                />
              </label>

              <div className="mt-1.5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void onSendMessage?.()}
                  disabled={sendingMessage || !messageDraft.trim()}
                  className="inline-flex items-center justify-center rounded-full border px-3 py-1 text-[0.58rem] font-black uppercase tracking-[0.16em] text-white transition disabled:opacity-50"
                  style={{
                    ...theme.badgeStyle,
                    borderColor: 'rgba(255,255,255,0.1)',
                    boxShadow: `0 8px 18px -14px ${palette.glow}`,
                  }}
                >
                  {sendingMessage ? 'Sending...' : 'Send message'}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-2 rounded-[0.85rem] border border-white/10 bg-black/10 px-3 py-2 text-[0.78rem] leading-5 text-white/74">
              This is how your compact preview appears when someone taps your avatar.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function UserProfilePanel({
  profileData,
  isOnline = false,
  mode = 'popover',
  messageDraft = '',
  onMessageDraftChange,
  onSendMessage,
  onAddFriend,
  onBlockUser,
  onOpenProfile,
  sendingMessage = false,
  addingFriend = false,
  addFriendLabel = 'Add friend',
  blockingUser = false,
}) {
  const user = profileData?.user ?? null
  const friendship = profileData?.friendship ?? null
  const isCurrentUser = Boolean(profileData?.isCurrentUser)
  const subscriptionActive = Boolean(user?.subscription?.active)
  const theme = resolveProfilePreviewTheme(
    subscriptionActive ? user?.profilePreviewTheme || DEFAULT_PROFILE_PREVIEW_THEME_ID : DEFAULT_PROFILE_PREVIEW_THEME_ID,
    {
      accentId: user?.profilePreviewAccent || DEFAULT_PROFILE_PREVIEW_CUSTOM_ACCENT_ID,
      backgroundUrl: user?.profilePreviewBackgroundUrl || '',
    },
  )

  if (!user) return null

  if (mode === 'page') {
    return (
      <PageProfilePanel
        user={user}
        theme={theme}
        friendship={friendship}
        isCurrentUser={isCurrentUser}
        isOnline={isOnline}
        messageDraft={messageDraft}
        onMessageDraftChange={onMessageDraftChange}
        onSendMessage={onSendMessage}
        onAddFriend={onAddFriend}
        onBlockUser={onBlockUser}
        onOpenProfile={onOpenProfile}
        sendingMessage={sendingMessage}
        addingFriend={addingFriend}
        addFriendLabel={addFriendLabel}
        blockingUser={blockingUser}
      />
    )
  }

  return (
    <PopoverProfilePanel
      user={user}
      theme={theme}
      friendship={friendship}
      isCurrentUser={isCurrentUser}
      isOnline={isOnline}
      messageDraft={messageDraft}
      onMessageDraftChange={onMessageDraftChange}
      onSendMessage={onSendMessage}
      onAddFriend={onAddFriend}
      onBlockUser={onBlockUser}
      onOpenProfile={onOpenProfile}
      sendingMessage={sendingMessage}
      addingFriend={addingFriend}
      addFriendLabel={addFriendLabel}
      blockingUser={blockingUser}
    />
  )
}
