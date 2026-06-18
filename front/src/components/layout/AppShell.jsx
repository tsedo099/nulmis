import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { clsx } from 'clsx'
import { IncomingCallOverlay } from '../calls/IncomingCallOverlay'
import { LocationShareBridge } from '../map/LocationShareBridge'
import { UserProfilePreviewDialog } from '../profile/UserProfilePreviewDialog'
import { AIChatWidget } from '../search/AIChatWidget'
import { resumeIncomingCallAudio } from '../../lib/incomingCallRing'
import { useThemeStore, applyThemeClass } from '../../stores/themeStore'
import { useLanguageStore } from '../../stores/languageStore'
import { CHAT_NOTIFICATION_CREATED_EVENT, useChatStore } from '../../stores/chatStore'
import { useAuthStore } from '../../stores/authStore'
import {
  getNotificationsPushConfig,
  listNotifications,
  markNotificationsRead,
  subscribePushNotification,
  unsubscribePushNotification,
} from '../../lib/chatApi'
import { normalizeAppError } from '../../lib/apiClient'
import { friendlyErrorMessage, useTranslation } from '../../lib/i18n'
import { APP_CONFIG } from '../../lib/appConfig'
import { copyTextToClipboard } from '../../lib/clipboard'
import { isSubscriptionActive } from '../../lib/subscription'
import {
  createPushSubscription,
  getExistingPushSubscription,
  isPushApiSupported,
  removeLocalPushSubscription,
} from '../../lib/webPushClient'

const nav = [
  {
    to: '/chat',
    label: 'Chat',
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 10h10" />
        <path d="M7 14h6" />
        <path d="M5 18.5V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-4 2.5Z" />
      </svg>
    ),
  },
  {
    to: '/map',
    label: 'Map',
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2V6Z" />
        <path d="M9 4v14" />
        <path d="M15 6v14" />
      </svg>
    ),
  },
  {
    to: '/search',
    label: 'AI Search',
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="6.5" />
        <path d="m20 20-3.5-3.5" />
      </svg>
    ),
  },
  {
    to: '/friends',
    label: 'Crew+',
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  {
    to: '/admin',
    label: 'Admin',
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 1.5 21 5v6c0 5-3.6 9.6-9 11-5.4-1.4-9-6-9-11V5l9-3.5Z" />
        <path d="M9.5 12.2 11 13.7 14.6 10.1" />
      </svg>
    ),
  },
]

const mobileAiNavItem = {
  to: '/chatbot',
  label: 'AI Chat',
  icon: (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.5 4.5h5" />
      <path d="M12 2v2.5" />
      <rect x="4" y="7" width="16" height="11" rx="4" />
      <path d="M9 12h.01" />
      <path d="M15 12h.01" />
      <path d="M9 15.5c.9.8 1.9 1.2 3 1.2s2.1-.4 3-1.2" />
    </svg>
  ),
}

const NOTIFICATION_PANEL_TYPES = new Set([
  'incoming_call',
  'friend_request',
  'group_request',
  'subscription_info',
  'crew_info',
  'new_dm',
  'channel_message',
  'live_location_invite',
])

const NOTIFICATION_TOAST_TYPES = new Set([
  'friend_request',
  'group_request',
  'subscription_info',
  'crew_info',
  'new_dm',
  'channel_message',
  'live_location_invite',
])

function getNotificationAvatarSource(notification) {
  const meta = notification?.meta && typeof notification.meta === 'object' ? notification.meta : {}
  if (notification?.type === 'channel_message') return meta.authorProfileImageUrl || null
  if (notification?.type === 'incoming_call') return meta.fromProfileImageUrl || null
  if (notification?.type === 'friend_request') return meta.fromProfileImageUrl || null
  return meta.authorProfileImageUrl || meta.fromProfileImageUrl || meta.profileImageUrl || null
}

function getNotificationAvatarInitial(notification) {
  const meta = notification?.meta && typeof notification.meta === 'object' ? notification.meta : {}
  const label =
    meta.authorName ||
    meta.fromUsername ||
    meta.peerUsername ||
    meta.channelLabel ||
    notification?.type ||
    'N'
  return label.trim().slice(0, 1).toUpperCase() || 'N'
}

function getNotificationTypeLabel(notification, language) {
  switch (notification?.type) {
    case 'incoming_call':
      return language === 'mn' ? 'Call' : 'Call'
    case 'friend_request':
      return language === 'mn' ? 'Friend request' : 'Friend request'
    case 'group_request':
      return language === 'mn' ? 'Group chat request' : 'Group chat request'
    case 'subscription_info':
      return 'Subscription'
    case 'crew_info':
      return language === 'mn' ? 'Crew+ info' : 'Crew+ info'
    case 'new_dm':
      return language === 'mn' ? 'New chat' : 'New chat'
    case 'channel_message':
      return language === 'mn' ? 'Message' : 'Message'
    case 'live_location_invite':
      return language === 'mn' ? 'Live location invite' : 'Live location invite'
    default:
      return notification?.type || 'Notification'
  }
}

function getNotificationBody(notification, language) {
  const meta = notification?.meta && typeof notification.meta === 'object' ? notification.meta : {}

  switch (notification?.type) {
    case 'incoming_call':
      return meta.roomName
        ? `${meta.mode === 'audio' ? 'Audio' : 'Video'} � ${meta.roomName}`
        : language === 'mn'
          ? 'Someone is calling you.'
          : 'Someone is calling you.'
    case 'friend_request':
      return meta.fromUsername
        ? language === 'mn'
          ? `${meta.fromUsername} sent you a friend request.`
          : `${meta.fromUsername} sent you a friend request.`
        : language === 'mn'
          ? 'You have a new friend request.'
          : 'You have a new friend request.'
    case 'group_request':
      return meta.channelName
        ? language === 'mn'
          ? `${meta.channelName} invited you to a group chat.`
          : `You were invited to join ${meta.channelName}.`
        : language === 'mn'
          ? 'You received a group chat invite.'
          : 'You received a group chat invite.'
    case 'subscription_info':
      return meta.message || (language === 'mn' ? 'You have a subscription update.' : 'You have a subscription update.')
    case 'crew_info':
      return meta.message || (language === 'mn' ? 'You have a Crew+ update.' : 'You have a Crew+ update.')
    case 'new_dm':
      return meta.peerUsername
        ? language === 'mn'
          ? `Start chatting with ${meta.peerUsername}.`
          : `Start chatting with ${meta.peerUsername}.`
        : language === 'mn'
          ? 'A new chat is ready.'
          : 'A new chat is ready.'
    case 'channel_message':
      return [meta.authorName, meta.preview].filter(Boolean).join(': ') || (language === 'mn' ? 'You received a new message.' : 'You received a new message.')
    case 'live_location_invite':
      return meta.inviterName
        ? language === 'mn'
          ? `${meta.inviterName} invited you to share your live location.`
          : `${meta.inviterName} invited you to share your live location.`
        : language === 'mn'
          ? 'You received a live location invite.'
          : 'You received a live location invite.'
    default:
      return ''
  }
}

function getNotificationHref(notification) {
  const meta = notification?.meta && typeof notification.meta === 'object' ? notification.meta : {}

  switch (notification?.type) {
    case 'incoming_call': {
      const query = new URLSearchParams()
      if (meta.mode === 'audio' || meta.mode === 'video') query.set('mode', meta.mode)
      if (typeof meta.roomName === 'string' && meta.roomName) query.set('room', meta.roomName)
      query.set('join', '1')
      return `/calls?${query.toString()}`
    }
    case 'friend_request':
      return '/friends'
    case 'group_request':
      return '/chat'
    case 'subscription_info':
    case 'crew_info':
      return '/subscribe'
    case 'new_dm':
    case 'channel_message':
      return '/chat'
    case 'live_location_invite': {
      const query = new URLSearchParams()
      if (typeof meta.shareId === 'string' && meta.shareId) query.set('invite', meta.shareId)
      query.set('promptShare', '1')
      return `/map?${query.toString()}`
    }
    default:
      return '/chat'
  }
}

export function AppShell() {
  const { t } = useTranslation()
  const mode = useThemeStore((s) => s.mode)
  const language = useLanguageStore((s) => s.language)
  const setLanguage = useLanguageStore((s) => s.setLanguage)
  const hasPermission = useAuthStore((s) => s.hasPermission)
  const user = useAuthStore((s) => s.user)
  const isHydratingSession = useAuthStore((s) => s.isHydratingSession)
  const hasActiveSubscription = isSubscriptionActive(user)
  const bootstrap = useChatStore((s) => s.bootstrap)
  const connectSocket = useChatStore((s) => s.connectSocket)
  const pendingCallEndNavigation = useChatStore((s) => s.pendingCallEndNavigation)
  const clearPendingCallEndNavigation = useChatStore((s) => s.clearPendingCallEndNavigation)
  const setCallEndedBanner = useChatStore((s) => s.setCallEndedBanner)
  const callEndedBanner = useChatStore((s) => s.callEndedBanner)
  const clearCallEndedBanner = useChatStore((s) => s.clearCallEndedBanner)
  const openDmWithPeerUserId = useChatStore((s) => s.openDmWithPeerUserId)
  const activateChannelById = useChatStore((s) => s.activateChannelById)
  const location = useLocation()
  const navigate = useNavigate()

  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notificationToast, setNotificationToast] = useState(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState('privacy')
  const [notificationsList, setNotificationsList] = useState([])
  const [notifLoading, setNotifLoading] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushError, setPushError] = useState('')
  const [pushOn, setPushOn] = useState(false)
  const [pushServerEnabled, setPushServerEnabled] = useState(false)
  const [supportCategory, setSupportCategory] = useState('bug')
  const [supportSummary, setSupportSummary] = useState('')
  const [supportSteps, setSupportSteps] = useState('')
  const [supportContact, setSupportContact] = useState('')
  const [supportCopied, setSupportCopied] = useState(false)

  const closeDockPanels = useCallback(() => {
    setNotificationsOpen(false)
    setSettingsOpen(false)
  }, [])

  const refreshNotificationPanel = useCallback(async () => {
    setNotifLoading(true)
    setPushError('')
    try {
      const cfg = await getNotificationsPushConfig()
      setPushServerEnabled(Boolean(cfg?.enabled && cfg?.publicKey))
      const sub = await getExistingPushSubscription()
      setPushOn(Boolean(sub))
      const payload = await listNotifications(50)
      setNotificationsList(payload.notifications || [])
    } catch (error) {
      setPushError(friendlyErrorMessage(t, normalizeAppError(error)))
    } finally {
      setNotifLoading(false)
    }
  }, [t])

  useEffect(() => {
    if (!settingsOpen || settingsTab !== 'support') return
    setSupportCopied(false)
  }, [settingsOpen, settingsTab])

  useEffect(() => {
    if (!notificationsOpen || !user?.id || isHydratingSession) return
    void refreshNotificationPanel()
    const intervalId = window.setInterval(() => {
      void refreshNotificationPanel()
    }, 10000)
    return () => window.clearInterval(intervalId)
  }, [notificationsOpen, user?.id, isHydratingSession, refreshNotificationPanel])

  useEffect(() => {
    if (!notificationToast?.id || typeof window === 'undefined') return undefined
    const timeoutId = window.setTimeout(() => setNotificationToast(null), 5200)
    return () => window.clearTimeout(timeoutId)
  }, [notificationToast?.id])

  useEffect(() => {
    if (!user?.id || typeof window === 'undefined') return undefined

    const handleNotificationCreated = (event) => {
      const incoming = event?.detail?.notification
      if (!incoming?.id) return
      const type = String(incoming.type || '')
      if (!NOTIFICATION_PANEL_TYPES.has(type)) return

      setNotificationsList((current) => {
        const next = [incoming, ...current.filter((item) => item.id !== incoming.id)]
        return next.slice(0, 25)
      })

      if (NOTIFICATION_TOAST_TYPES.has(type)) {
        setNotificationToast(incoming)
      }
    }

    window.addEventListener(CHAT_NOTIFICATION_CREATED_EVENT, handleNotificationCreated)
    return () => window.removeEventListener(CHAT_NOTIFICATION_CREATED_EVENT, handleNotificationCreated)
  }, [user?.id])

  useEffect(() => {
    if (!user?.id || isHydratingSession) return
    void bootstrap()
  }, [user?.id, isHydratingSession, bootstrap])

  useEffect(() => {
    if (!user?.id || isHydratingSession) return
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return
    if (Notification.permission !== 'default') return

    const key = `connect-chat-notification-permission:${user.id}`
    if (window.sessionStorage.getItem(key) === 'asked') return
    window.sessionStorage.setItem(key, 'asked')

    void Notification.requestPermission().catch(() => {})
  }, [user?.id, isHydratingSession])

  useEffect(() => {
    if (!user?.id || isHydratingSession || typeof window === 'undefined') return undefined

    const unlockIncomingCallAudio = () => {
      void resumeIncomingCallAudio()
    }

    window.addEventListener('pointerdown', unlockIncomingCallAudio, { once: true })
    window.addEventListener('keydown', unlockIncomingCallAudio, { once: true })

    return () => {
      window.removeEventListener('pointerdown', unlockIncomingCallAudio)
      window.removeEventListener('keydown', unlockIncomingCallAudio)
    }
  }, [user?.id, isHydratingSession])

  useEffect(() => {
    if (!user?.id || isHydratingSession) return undefined

    const ensureRealtime = () => {
      const state = useChatStore.getState()
      if (!state.socketConnected) void state.connectSocket()
    }

    ensureRealtime()

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        ensureRealtime()
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', ensureRealtime)
      window.addEventListener('online', ensureRealtime)
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    const intervalId = window.setInterval(ensureRealtime, 15000)

    return () => {
      window.clearInterval(intervalId)
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', ensureRealtime)
        window.removeEventListener('online', ensureRealtime)
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
    }
  }, [user?.id, isHydratingSession, connectSocket])

  useEffect(() => {
    const pending = pendingCallEndNavigation
    if (!pending) return

    let cancelled = false
    ;(async () => {
      let openedOk = false

      if (pending.targetChannelId) {
        let ok = await activateChannelById(pending.targetChannelId)
        if (!ok && !cancelled) {
          try {
            await bootstrap()
          } catch {
            // ignore
          }
          ok = await activateChannelById(pending.targetChannelId)
        }
        openedOk = ok
      } else if (pending.peerUserId) {
        let ok = await openDmWithPeerUserId(pending.peerUserId)
        if (!ok && !cancelled) {
          try {
            await bootstrap()
          } catch {
            // ignore
          }
          ok = await openDmWithPeerUserId(pending.peerUserId)
        }
        openedOk = ok
      } else if (pending.channelId) {
        let ok = await activateChannelById(pending.channelId)
        if (!ok && !cancelled) {
          try {
            await bootstrap()
          } catch {
            // ignore
          }
          ok = await activateChannelById(pending.channelId)
        }
        openedOk = ok
      }

      if (cancelled) return

      navigate('/chat')
      const channelId = (pending.targetChannelId && openedOk ? pending.targetChannelId : null) || useChatStore.getState().activeChannelId
      if (openedOk && channelId && pending.callSession) {
        useChatStore.getState().appendLocalCallLogToChannel({
          channelId,
          callSession: pending.callSession,
        })
      }
      if (pending.message) setCallEndedBanner(pending.message)
      clearPendingCallEndNavigation()
    })()

    return () => {
      cancelled = true
    }
  }, [
    pendingCallEndNavigation,
    navigate,
    openDmWithPeerUserId,
    activateChannelById,
    setCallEndedBanner,
    clearPendingCallEndNavigation,
    bootstrap,
  ])

  useLayoutEffect(() => {
    applyThemeClass(mode)
  }, [mode])

  const canAccessAdmin =
    hasPermission('manage', 'all') ||
    hasPermission('read', 'AuditLog') ||
    hasPermission('manage', 'AuditLog')
  const showPersistentAiDock = location.pathname !== '/chatbot'
  const isSubscribeRoute = location.pathname.startsWith('/subscribe')
  const visibleNavItems = useMemo(
    () =>
      nav.filter(
        (item) =>
          item.to !== '/friends' &&
          (item.to !== '/admin' || canAccessAdmin) &&
          (!canAccessAdmin || item.to !== '/search') &&
          (item.to !== '/search' || hasActiveSubscription),
      ),
    [canAccessAdmin, hasActiveSubscription],
  )
  const mobileNavItems = useMemo(
    () => {
      const items = nav
        .filter(
          (item) =>
            item.to !== '/friends' &&
            (item.to !== '/admin' || canAccessAdmin) &&
            (!canAccessAdmin || item.to !== '/search') &&
            (item.to !== '/search' || hasActiveSubscription),
        )
        .slice()

      items.splice(Math.min(2, items.length), 0, mobileAiNavItem)
      return items
    },
    [canAccessAdmin, hasActiveSubscription],
  )

  const visibleNotifications = useMemo(
    () => notificationsList.filter((notification) => NOTIFICATION_PANEL_TYPES.has(String(notification?.type || ''))),
    [notificationsList],
  )
  const unreadNotificationCount = useMemo(
    () => visibleNotifications.reduce((total, notification) => total + (notification?.read ? 0 : 1), 0),
    [visibleNotifications],
  )

  const supportEmail = APP_CONFIG.supportFeedbackEmail?.trim() || ''
  const supportCanSubmit = supportSummary.trim().length >= 3 && supportSteps.trim().length >= 8
  const supportReportBody = useMemo(() => {
    const lines = [
      'Feedback',
      `Category: ${supportCategory}`,
      `Summary: ${supportSummary.trim()}`,
      '',
      supportSteps.trim(),
    ]
    const contact = supportContact.trim()
    if (contact) {
      lines.push('')
      lines.push(`Contact: ${contact}`)
    }
    lines.push('')
    lines.push('---')
    lines.push(`URL: ${typeof window !== 'undefined' ? window.location.href : ''}`)
    lines.push(`User agent: ${typeof navigator !== 'undefined' ? navigator.userAgent : ''}`)
    if (user?.id) lines.push(`User id: ${user.id}`)
    if (user?.email) lines.push(`Account email: ${user.email}`)
    return lines.join('\n')
  }, [supportCategory, supportSummary, supportSteps, supportContact, user?.email, user?.id])

  const copy = language === 'mn'
    ? {
        close: 'Хаах',
        settings: 'Тохиргоо',
        settingsHint: 'Нууцлал, хэл, тусламжийн тохиргоог эндээс удирдана.',
        notifications: 'Мэдэгдэл',
        privacyPolicy: 'Нууцлал ба бодлого',
        privacyTitle: 'Нууцлал ба бодлого',
        privacyLead: 'Апп доторх AI хэрэгслийг ашиглахаас өмнө үүнийг анхааралтай уншина уу.',
        privacyPointAccount: 'Бүртгэлийн мэдээлэл, профайлын үндсэн өгөгдөл, апп доторх үйлдлийг зөвхөн үндсэн үйлчилгээг ажиллуулахад ашиглана.',
        privacyPointSupport: 'Тусламж хүсэлт болон алдааны мэдээлэлд асуудлыг шалгахад шаардлагатай мэдээллийг л оруулна уу.',
        privacyPointAiUse: 'Хэрэв та манай AI хэрэгсэлд prompt бичих, файл эсвэл хувийн мэдээлэл оруулах бол тэр мэдээлэл хариу болон холбогдох үйлчилгээний үр дүнг үүсгэхэд боловсруулагдаж болно.',
        privacyPointAiRisk: 'Нууц үг, OTP код, банкны мэдээлэл, регистрийн дугаар, эмнэлгийн мэдээлэл, гэрээ болон бусад нууц мэдээллийг AI-д бүү оруул.',
        privacyPointAiLiability: 'AI-д өөрөө оруулсан хувийн эсвэл эмзэг мэдээлэл ил болох, хуулбарлагдах, алдагдах, задрах, буруугаар ашиглагдах тохиолдолд манай тал хариуцлага хүлээхгүй.',
        privacyPointAiReview: 'AI-ийн хариу дутуу, буруу, эсвэл эрсдэлтэй байж болно. Өөрөө заавал нягталж, өндөр эрсдэлтэй шийдвэрт AI-д дангаар нь бүү найд.',
        appLanguage: 'Аппын хэл',
        appLanguageTitle: 'Аппын хэл',
        appLanguageHint: 'Интерфэйсийн хэлийг шууд сольж болно.',
        helpSupport: 'Тусламж ба дэмжлэг',
        helpSupportHint: 'Санал хүсэлт болон алдааны форм нээнэ.',
        backgroundPush: 'Фоны мэдэгдэл',
        backgroundPushHint: 'Browser tab хаалттай байсан ч найзын урилга, дуудлага, чухал мэдэгдэл авна.',
        pushNotConfigured: 'Сервер дээр Web Push (VAPID) тохируулагдаагүй байна.',
        pushUnsupported: 'Энэ browser web push дэмжихгүй байна.',
        pushDenied: 'Мэдэгдлийн зөвшөөрөл олгогдоогүй байна.',
        noNotifications: 'Одоогоор мэдэгдэл алга',
        loading: 'Ачаалж байна...',
        mongolian: 'Монгол',
        english: 'English',
        exit: 'Гарах',
      }
    : {
        close: 'Close',
        settings: 'Settings',
        settingsHint: 'Manage privacy, app language, and support tools from here.',
        notifications: 'Notifications',
        privacyPolicy: 'Privacy and Policy',
        privacyTitle: 'Privacy and Policy',
        privacyLead: 'Please read this carefully before using any AI feature inside the app.',
        privacyPointAccount: 'Account details, basic profile information, and chat activity are used only to provide the core messaging and account experience inside the platform.',
        privacyPointSupport: 'Support requests and issue reports should include only the details needed to investigate a problem, respond to feedback, or improve the service.',
        privacyPointAiUse: 'If you type prompts, upload content, or submit personal details into our AI tools, that information may be processed to generate responses and related service outputs.',
        privacyPointAiRisk: 'Do not enter passwords, OTP codes, bank details, ID numbers, medical records, legal documents, private contracts, or confidential third-party information into the AI.',
        privacyPointAiLiability: 'If personal, confidential, or sensitive information is exposed, copied, lost, leaked, or misused because you chose to submit it to our AI features, we do not accept responsibility or liability for that disclosure or loss.',
        privacyPointAiReview: 'AI output can be incomplete, incorrect, or unsafe. You must review responses yourself and should not rely on AI alone for legal, financial, medical, security, or other high-risk decisions.',
        appLanguage: 'App Language',
        appLanguageTitle: 'App Language',
        appLanguageHint: 'Switch the interface language instantly.',
        helpSupport: 'Help and Support',
        helpSupportHint: 'Open the feedback and issue report form.',
        backgroundPush: 'Background push',
        backgroundPushHint: 'Friend invites, calls, and chat alerts while the tab or browser is closed. Production requires HTTPS. On iOS, push works mainly when the app is installed to the Home Screen (PWA).',
        pushNotConfigured: 'Web Push (VAPID) is not configured on the server.',
        pushUnsupported: 'This browser does not support web push.',
        pushDenied: 'Notification permission was not granted.',
        noNotifications: 'No notifications yet',
        loading: 'Loading...',
        mongolian: 'Mongolian',
        english: 'English',
        exit: 'Exit',
      }

  const handleNotificationClick = useCallback(
    async (notification) => {
      if (!notification?.id) return
      setNotificationToast(null)
      const type = String(notification?.type || '')
      const meta = notification?.meta && typeof notification.meta === 'object' ? notification.meta : {}

      setNotificationsList((current) =>
        current.map((item) =>
          item.id === notification.id
            ? {
                ...item,
                read: true,
              }
            : item,
        ),
      )

      try {
        await markNotificationsRead({ ids: [notification.id] })
      } catch {
        setNotificationsList((current) =>
          current.map((item) =>
            item.id === notification.id
              ? {
                  ...item,
                  read: false,
                }
              : item,
          ),
        )
      }

      const href = getNotificationHref(notification)
      if (href) {
        setNotificationsOpen(false)

        if (type === 'channel_message' && typeof meta.channelId === 'string' && meta.channelId) {
          let opened = await activateChannelById(meta.channelId)
          if (!opened) {
            try {
              await bootstrap()
            } catch {
              // ignore
            }
            opened = await activateChannelById(meta.channelId)
          }
        } else if (type === 'new_dm' && typeof meta.peerUserId === 'string' && meta.peerUserId) {
          let opened = await openDmWithPeerUserId(meta.peerUserId)
          if (!opened) {
            try {
              await bootstrap()
            } catch {
              // ignore
            }
            opened = await openDmWithPeerUserId(meta.peerUserId)
          }
        }

        navigate(href)
      }
    },
    [activateChannelById, bootstrap, navigate, openDmWithPeerUserId],
  )

  async function handlePushToggle() {
    if (pushBusy) return
    setPushBusy(true)
    setPushError('')
    try {
      if (pushOn) {
        const endpoint = await removeLocalPushSubscription()
        if (endpoint) await unsubscribePushNotification({ endpoint })
        setPushOn(false)
        return
      }
      if (!isPushApiSupported()) {
        setPushError(copy.pushUnsupported)
        return
      }
      const cfg = await getNotificationsPushConfig()
      if (!cfg?.enabled || !cfg.publicKey) {
        setPushError(copy.pushNotConfigured)
        return
      }
      const body = await createPushSubscription(cfg.publicKey)
      await subscribePushNotification(body)
      setPushOn(true)
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (message === 'NOTIFICATION_DENIED') setPushError(copy.pushDenied)
      else if (message === 'PUSH_UNSUPPORTED') setPushError(copy.pushUnsupported)
      else setPushError(friendlyErrorMessage(t, normalizeAppError(error, 'Push failed')))
    } finally {
      setPushBusy(false)
    }
  }

  async function handleCopySupportReport() {
    if (!supportCanSubmit) return
    const copied = await copyTextToClipboard(supportReportBody)
    if (copied) {
      setSupportCopied(true)
      window.setTimeout(() => setSupportCopied(false), 1600)
    } else {
      setSupportCopied(false)
    }
  }

  function handleSupportMailto() {
    if (!supportEmail || !supportCanSubmit) return
    const subject = `[Dragon Tears] Feedback: ${supportSummary.trim().slice(0, 56)}`
    const body =
      supportReportBody.length > 1700
        ? `${supportReportBody.slice(0, 1700)}\n\n[Truncated - use Copy full report for the rest]`
        : supportReportBody
    window.location.href = `mailto:${supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  }

  return (
    <div
      className="relative flex h-svh overflow-hidden text-[color:var(--app-text)]"
      style={{ background: 'var(--app-bg)' }}
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.06),transparent_28%),linear-gradient(180deg,rgba(255,255,255,0.04),transparent_24%,rgba(0,0,0,0.08))]" />
      <div className="hud-world-grid pointer-events-none absolute inset-0 opacity-60" />
      <div className="hud-vignette pointer-events-none absolute inset-0" />

      <aside className="group/dock hud-panel hud-frame dock-shell absolute inset-y-0 left-0 z-[12] hidden w-[5.35rem] flex-col items-stretch overflow-hidden border-r border-[color:var(--app-border)] bg-[color:var(--app-surface)]/96 py-3 shadow-[0_18px_40px_rgba(0,0,0,0.18)] backdrop-blur-xl transition-[width,box-shadow,background-color,border-color] duration-300 ease-out hover:z-[30] hover:w-[12rem] hover:border-[color:var(--app-accent)]/18 hover:bg-[color:var(--app-surface)]/98 hover:shadow-[0_28px_70px_rgba(0,0,0,0.34)] md:flex">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.08),transparent_28%),linear-gradient(180deg,transparent,rgba(0,0,0,0.08))]" />
        <div className="pointer-events-none absolute inset-x-2 top-2.5 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.24),transparent)]" />

        <div className="mb-4 flex w-full flex-col items-center gap-0.5 px-1 text-center transition-all duration-300 group-hover/dock:items-start group-hover/dock:px-2.5">
          <span className="text-[0.65rem] font-black uppercase leading-tight tracking-[0.14em] text-[color:var(--app-text)]">Dragon</span>
          <span className="text-[0.65rem] font-black uppercase leading-tight tracking-[0.14em] text-[color:var(--app-muted)]">Tears</span>
        </div>

        <div className="relative flex w-full min-w-0 flex-1 flex-col items-stretch gap-2">
          {visibleNavItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={closeDockPanels}
                aria-label={item.label}
                title={item.label}
                className={({ isActive }) =>
                  clsx(
                    'dock-nav relative flex w-full min-w-0 items-center overflow-visible rounded-[1rem] border py-2.5',
                    isActive && 'neon-surface-sweep',
                    isActive
                      ? 'border-[color:var(--app-accent)]/18 bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)]'
                      : 'border-transparent bg-transparent text-[color:var(--app-muted)] hover:border-[color:var(--app-accent)]/30 hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
                  )
                }
                style={({ isActive }) => (isActive ? { boxShadow: '0 12px 22px -16px rgb(var(--app-accent-rgb) / 0.18)' } : undefined)}
              >
                {({ isActive }) => (
                  <>
                    <span className={clsx('dock-nav-grid', isActive && 'is-active')} />
                    <span className={clsx('dock-nav-beam', isActive && 'is-active')} />
                    <span className="relative z-[1] flex w-full min-w-0 items-center">
                      <span className="flex w-[5.35rem] shrink-0 justify-center">
                        <span className="flex h-7 w-7 items-center justify-center text-[color:var(--app-text)]/90">{item.icon}</span>
                      </span>
                      <span className="min-w-0 max-w-0 flex-1 translate-x-1 truncate pr-1.5 text-left text-[0.68rem] font-semibold uppercase tracking-[0.06em] opacity-0 overflow-hidden transition-[max-width,opacity,transform] duration-300 ease-out group-hover/dock:max-w-[9.5rem] group-hover/dock:translate-x-0 group-hover/dock:opacity-100">
                        {item.label}
                      </span>
                    </span>
                  </>
                )}
              </NavLink>
            ))}

          <div className="mt-1 flex w-full min-w-0 flex-col items-stretch gap-2 border-t border-white/10 pt-2">
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false)
                setNotificationsOpen((open) => !open)
              }}
              aria-label={copy.notifications}
              title={copy.notifications}
              aria-pressed={notificationsOpen}
              className={clsx(
                'dock-nav relative flex w-full min-w-0 items-center overflow-visible rounded-[1rem] border py-2.5',
                notificationsOpen
                  ? 'neon-surface-sweep border-[color:var(--app-accent)]/18 bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)]'
                  : 'border-transparent bg-transparent text-[color:var(--app-muted)] hover:border-[color:var(--app-accent)]/30 hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
              )}
            >
              <span className={clsx('dock-nav-grid', notificationsOpen && 'is-active')} />
              <span className={clsx('dock-nav-beam', notificationsOpen && 'is-active')} />
              <span className="relative z-[1] flex w-full min-w-0 items-center">
                <span className="flex w-[5.35rem] shrink-0 justify-center">
                  <span className="relative flex h-7 w-7 items-center justify-center text-[color:var(--app-text)]/90">
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                    {unreadNotificationCount > 0 ? (
                      <span className="absolute -right-1.5 -top-1.5 min-w-[1rem] rounded-full bg-rose-500 px-1 py-0.5 text-center text-[0.58rem] font-bold leading-none text-white shadow-[0_0_12px_rgba(244,63,94,0.4)]">
                        {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                      </span>
                    ) : null}
                  </span>
                </span>
                <span className="min-w-0 max-w-0 flex-1 translate-x-1 truncate pr-1.5 text-left text-[0.68rem] font-semibold uppercase tracking-[0.06em] opacity-0 overflow-hidden transition-[max-width,opacity,transform] duration-300 ease-out group-hover/dock:max-w-[9.5rem] group-hover/dock:translate-x-0 group-hover/dock:opacity-100">
                  {copy.notifications}
                </span>
              </span>
            </button>

          </div>
        </div>

        <div className="mt-auto flex justify-center px-2.5 pt-3">
          <button
            type="button"
            onClick={() => {
              setNotificationsOpen(false)
              if (settingsOpen) {
                setSettingsOpen(false)
                return
              }
              setSettingsTab('privacy')
              setSettingsOpen(true)
            }}
            aria-label={copy.settings}
            title={copy.settings}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-text)] transition hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)]"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1Z" />
            </svg>
          </button>
        </div>
      </aside>

      <div className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col pb-[5.5rem] md:pb-0 md:pl-[5.35rem]">
        {callEndedBanner ? (
          <div role="status" className="pointer-events-auto z-30 shrink-0 border-b border-white/10 bg-[rgba(8,12,20,0.92)] px-4 py-2.5 text-center text-sm text-slate-100 shadow-lg backdrop-blur-sm">
            <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
              <span className="min-w-0 flex-1">{callEndedBanner}</span>
              <button
                type="button"
                onClick={() => clearCallEndedBanner()}
                className="shrink-0 rounded-lg border border-[color:var(--app-accent)]/35 px-2 py-1 text-xs text-[color:var(--app-accent)] transition-colors hover:bg-[color:var(--app-accent-soft)]"
                aria-label={copy.close}
              >
                �
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <div className={clsx('min-h-0 min-w-0 flex-1', isSubscribeRoute ? 'overflow-y-auto' : 'overflow-hidden')}>
            <Outlet />
          </div>
          {showPersistentAiDock ? (
            <aside className="hidden min-h-0 w-[22.5rem] shrink-0 border-l border-[color:var(--app-border)] bg-[color:var(--app-surface)]/88 backdrop-blur-sm lg:flex">
              <AIChatWidget
                compact
                title="AI Chat Bot"
                description="Ask the built-in assistant from anywhere in the app."
                sessionId="connect-ai-chat-dock"
                className="min-h-0 flex-1 p-4"
              />
            </aside>
          ) : null}
        </div>
      </div>

      {notificationToast ? (
        <button
          type="button"
          onClick={() => void handleNotificationClick(notificationToast)}
          className="fixed right-4 top-4 z-[90] w-[min(22rem,calc(100vw-2rem))] rounded-[1.35rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface)]/96 p-4 text-left shadow-[0_24px_56px_-24px_rgba(0,0,0,0.6)] backdrop-blur-xl transition hover:border-[color:var(--app-accent)]/35"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] text-sm font-bold uppercase text-[color:var(--app-text)]">
              {getNotificationAvatarSource(notificationToast) ? (
                <img
                  src={getNotificationAvatarSource(notificationToast)}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                getNotificationAvatarInitial(notificationToast)
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[color:var(--app-text)]">
                {getNotificationTypeLabel(notificationToast, language)}
              </p>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-[color:var(--app-muted)]">
                {getNotificationBody(notificationToast, language)}
              </p>
            </div>
            {!notificationToast.read ? (
              <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-[color:var(--app-accent)] shadow-[0_0_8px_rgb(var(--app-accent-rgb)/0.45)]" />
            ) : null}
          </div>
        </button>
      ) : null}

      <IncomingCallOverlay />
      <LocationShareBridge />
      <UserProfilePreviewDialog />

      {notificationsOpen ? (
        <div className="absolute inset-x-0 top-0 bottom-[5.5rem] z-20 overflow-y-auto border-t border-[color:var(--app-border)] bg-[color:var(--app-surface)]/96 p-4 shadow-[-18px_0_40px_rgba(0,0,0,0.22)] backdrop-blur-md md:inset-y-0 md:left-[5.35rem] md:right-0 md:border-l md:border-t-0 md:p-6 lg:right-[22.5rem]">
          <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-4">
            <div className="flex shrink-0 items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-[color:var(--app-text)]">{copy.notifications}</p>
                <p className="mt-1 max-w-xl text-sm text-[color:var(--app-muted)]">{notifLoading ? copy.loading : copy.noNotifications}</p>
              </div>
              <button
                type="button"
                onClick={() => setNotificationsOpen(false)}
                className="rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-4 py-2 text-sm text-[color:var(--app-muted)] transition-colors hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]"
              >
                {copy.close}
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/45 p-2">
              {visibleNotifications.length === 0 && !notifLoading ? (
                <p className="px-2 py-6 text-center text-xs text-[color:var(--app-muted)]">{copy.noNotifications}</p>
              ) : (
                <ul className="space-y-1">
                  {visibleNotifications.map((notification) => {
                    const label = getNotificationTypeLabel(notification, language)
                    const body = getNotificationBody(notification, language)
                    const when = notification.createdAt
                      ? new Date(notification.createdAt).toLocaleString(language === 'mn' ? 'mn-MN' : undefined)
                      : ''
                    return (
                      <li key={notification.id}>
                        <button
                          type="button"
                          onClick={() => void handleNotificationClick(notification)}
                          className="flex w-full items-start justify-between gap-3 rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-3 py-2 text-left text-xs transition hover:border-[color:var(--app-accent)]/30 hover:bg-[color:var(--app-surface)]/80"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[color:var(--app-text)]">{label}</p>
                            {body ? <p className="mt-1 line-clamp-2 text-[0.72rem] text-[color:var(--app-muted)]">{body}</p> : null}
                            {when ? <p className="mt-1 text-[0.65rem] text-[color:var(--app-muted)]">{when}</p> : null}
                          </div>
                          {!notification.read ? (
                            <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-[color:var(--app-accent)] shadow-[0_0_8px_rgb(var(--app-accent-rgb)/0.45)]" />
                          ) : null}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {settingsOpen ? (
        <div className="absolute inset-x-0 top-0 bottom-[5.5rem] z-20 overflow-y-auto border-t border-[color:var(--app-border)] bg-[color:var(--app-surface)]/96 p-4 shadow-[-18px_0_40px_rgba(0,0,0,0.22)] backdrop-blur-md md:inset-y-0 md:left-[5.35rem] md:right-0 md:border-l md:border-t-0 md:p-6 lg:right-[22.5rem]">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 pb-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-[color:var(--app-text)]">{copy.settings}</p>
                <p className="mt-1 max-w-xl text-sm text-[color:var(--app-muted)]">{copy.settingsHint}</p>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] px-4 py-2 text-sm text-[color:var(--app-muted)] transition-colors hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]"
              >
                {copy.close}
              </button>
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <button
                type="button"
                onClick={() => setSettingsTab('privacy')}
                aria-pressed={settingsTab === 'privacy'}
                className={clsx(
                  'rounded-3xl border px-5 py-5 text-left transition-all',
                  settingsTab === 'privacy'
                    ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)] shadow-[0_14px_34px_-28px_rgb(var(--app-accent-rgb)/0.45)]'
                    : 'border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)]',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="block text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--app-muted)]">{copy.settings}</span>
                    <span className="mt-2 block text-base font-semibold text-[color:var(--app-text)]">{copy.privacyPolicy}</span>
                    <span className="mt-2 block text-sm text-[color:var(--app-muted)]">{copy.privacyLead}</span>
                  </div>
                  <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--app-accent)]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M12 3 5 6v6c0 4.6 2.8 8.8 7 10 4.2-1.2 7-5.4 7-10V6l-7-3Z" />
                    <path d="M9.5 12.2 11 13.7 14.6 10.1" />
                  </svg>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSettingsTab('language')}
                aria-pressed={settingsTab === 'language'}
                className={clsx(
                  'rounded-3xl border px-5 py-5 text-left transition-all',
                  settingsTab === 'language'
                    ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)] shadow-[0_14px_34px_-28px_rgb(var(--app-accent-rgb)/0.45)]'
                    : 'border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)]',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="block text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--app-muted)]">{copy.settings}</span>
                    <span className="mt-2 block text-base font-semibold text-[color:var(--app-text)]">{copy.appLanguage}</span>
                    <span className="mt-2 block text-sm text-[color:var(--app-muted)]">{copy.appLanguageHint}</span>
                  </div>
                  <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--app-accent)]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M4 5h9" />
                    <path d="M8.5 3v2" />
                    <path d="M7 9c1.1 2.4 3 4.5 5.4 6" />
                    <path d="M5.5 13.5c2.5-2 4.3-4.8 5.2-8" />
                    <path d="M13 17h7" />
                    <path d="m16.5 7 4 10" />
                    <path d="m20.5 7-4 10" />
                  </svg>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setSettingsTab('support')}
                aria-pressed={settingsTab === 'support'}
                className={clsx(
                  'rounded-3xl border px-5 py-5 text-left transition-all',
                  settingsTab === 'support'
                    ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)] shadow-[0_14px_34px_-28px_rgb(var(--app-accent-rgb)/0.45)]'
                    : 'border-[color:var(--app-border)] bg-[color:var(--app-surface-2)] hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)]',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="block text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--app-muted)]">{copy.settings}</span>
                    <span className="mt-2 block text-base font-semibold text-[color:var(--app-text)]">{copy.helpSupport}</span>
                    <span className="mt-2 block text-sm text-[color:var(--app-muted)]">{copy.helpSupportHint}</span>
                  </div>
                  <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--app-accent)]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <circle cx="12" cy="12" r="10" />
                    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                    <path d="M12 17h.01" />
                  </svg>
                </div>
              </button>
            </div>

            <div className="rounded-3xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/80 p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--app-muted)]">{copy.backgroundPush}</p>
              <p className="mt-2 text-sm text-[color:var(--app-muted)]">{copy.backgroundPushHint}</p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handlePushToggle()}
                  disabled={pushBusy || (!pushServerEnabled && !pushOn)}
                  className={clsx(
                    'rounded-full border px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] transition',
                    pushOn
                      ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)]'
                      : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-text)] hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)]',
                    (pushBusy || (!pushServerEnabled && !pushOn)) && 'cursor-not-allowed opacity-50',
                  )}
                >
                  {pushBusy ? copy.loading : pushOn ? 'Disable push' : 'Enable push'}
                </button>
                {pushError ? <span className="text-xs text-rose-300">{pushError}</span> : null}
              </div>
            </div>

            {settingsTab === 'privacy' ? (
              <div className="rounded-3xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/80 p-6">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--app-muted)]">{copy.privacyPolicy}</p>
                <h3 className="mt-2 text-lg font-semibold text-[color:var(--app-text)]">{copy.privacyTitle}</h3>
                <p className="mt-2 max-w-2xl text-sm text-[color:var(--app-muted)]">{copy.privacyLead}</p>
                <div className="mt-4 flex flex-col gap-3">
                  {[
                    copy.privacyPointAccount,
                    copy.privacyPointSupport,
                    copy.privacyPointAiUse,
                    copy.privacyPointAiRisk,
                    copy.privacyPointAiLiability,
                    copy.privacyPointAiReview,
                  ].map((point) => (
                    <div
                      key={point}
                      className="rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-4 py-4 text-sm leading-relaxed text-[color:var(--app-text)]"
                    >
                      {point}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {settingsTab === 'language' ? (
              <div className="rounded-3xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/80 p-6">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--app-muted)]">{copy.appLanguage}</p>
                <h3 className="mt-2 text-lg font-semibold text-[color:var(--app-text)]">{copy.appLanguageTitle}</h3>
                <p className="mt-2 text-sm text-[color:var(--app-muted)]">{copy.appLanguageHint}</p>
                <div className="mt-5 grid gap-4 md:max-w-3xl sm:grid-cols-2">
                  {[
                    { value: 'mn', label: copy.mongolian },
                    { value: 'en', label: copy.english },
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setLanguage(option.value)}
                      aria-pressed={language === option.value}
                      className={clsx(
                        'rounded-2xl border px-5 py-5 text-left transition-all',
                        language === option.value
                          ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)] shadow-[0_14px_34px_-28px_rgb(var(--app-accent-rgb)/0.45)]'
                          : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-text)] hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)]',
                      )}
                    >
                      <span className="block text-sm font-semibold">{option.label}</span>
                      <span className="mt-1 block text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                        {option.value === 'mn' ? 'MN' : 'EN'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {settingsTab === 'support' ? (
              <div className="rounded-3xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-2)]/80 p-6">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--app-muted)]">{copy.helpSupport}</p>
                <h3 className="mt-2 text-lg font-semibold text-[color:var(--app-text)]">{t('support.feedbackTitle')}</h3>
                <p className="mt-2 max-w-2xl text-sm text-[color:var(--app-muted)]">{t('support.leadFeedback')}</p>

                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <label className="block text-xs font-medium text-[color:var(--app-muted)]">
                    {t('support.category')}
                    <select
                      value={supportCategory}
                      onChange={(event) => setSupportCategory(event.target.value)}
                      className="mt-1.5 w-full rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-4 py-3 text-sm text-[color:var(--app-text)] outline-none focus:border-[color:var(--app-accent)]"
                    >
                      <option value="bug">{t('support.catBug')}</option>
                      <option value="ux">{t('support.catUx')}</option>
                      <option value="feature">{t('support.catFeature')}</option>
                      <option value="other">{t('support.catOther')}</option>
                    </select>
                  </label>

                  <label className="block text-xs font-medium text-[color:var(--app-muted)]">
                    {t('support.contact')}
                    <input
                      value={supportContact}
                      onChange={(event) => setSupportContact(event.target.value)}
                      placeholder={t('support.contactPh')}
                      type="email"
                      autoComplete="email"
                      className="mt-1.5 w-full rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-4 py-3 text-sm text-[color:var(--app-text)] outline-none placeholder:text-[color:var(--app-muted)] focus:border-[color:var(--app-accent)]"
                    />
                  </label>
                </div>

                <div className="mt-4 grid gap-4">
                  <label className="block text-xs font-medium text-[color:var(--app-muted)]">
                    {t('support.summary')}
                    <input
                      value={supportSummary}
                      onChange={(event) => setSupportSummary(event.target.value)}
                      placeholder={t('support.summaryPh')}
                      className="mt-1.5 w-full rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-4 py-3 text-sm text-[color:var(--app-text)] outline-none placeholder:text-[color:var(--app-muted)] focus:border-[color:var(--app-accent)]"
                    />
                  </label>

                  <label className="block text-xs font-medium text-[color:var(--app-muted)]">
                    {t('support.steps')}
                    <textarea
                      value={supportSteps}
                      onChange={(event) => setSupportSteps(event.target.value)}
                      placeholder={t('support.stepsPh')}
                      rows={6}
                      className="mt-1.5 w-full resize-y rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-4 py-3 text-sm text-[color:var(--app-text)] outline-none placeholder:text-[color:var(--app-muted)] focus:border-[color:var(--app-accent)]"
                    />
                  </label>
                </div>

                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    disabled={!supportCanSubmit}
                    onClick={() => void handleCopySupportReport()}
                    className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-[color:var(--app-text)] transition hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)] disabled:opacity-40"
                  >
                    {supportCopied ? t('support.copied') : t('support.copyReport')}
                  </button>
                  {supportEmail ? (
                    <button
                      type="button"
                      disabled={!supportCanSubmit}
                      onClick={handleSupportMailto}
                      className="rounded-full border border-[color:var(--app-accent)]/40 bg-[color:var(--app-accent-soft)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-[color:var(--app-accent)] disabled:opacity-40"
                    >
                      {t('support.openEmail')}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <nav
        className="fixed inset-x-0 bottom-0 z-[25] grid h-[5.5rem] border-t border-[color:var(--app-border)] bg-[color:var(--app-surface)]/96 px-2 py-2 shadow-[0_-18px_42px_rgba(0,0,0,0.3)] backdrop-blur-xl md:hidden"
        style={{ gridTemplateColumns: `repeat(${mobileNavItems.length}, minmax(0, 1fr)) auto auto` }}
      >
        {mobileNavItems.map((item) => (
          <NavLink
            key={`mobile-${item.to}`}
            to={item.to}
            onClick={closeDockPanels}
            aria-label={item.label}
            title={item.label}
            className={({ isActive }) =>
              clsx(
                'flex min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.06em] transition-colors',
                isActive
                  ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)]'
                  : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
              )
            }
          >
            <span className="flex h-5 w-5 items-center justify-center">{item.icon}</span>
            <span className="truncate">{item.label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => {
            setSettingsOpen(false)
            setNotificationsOpen((open) => !open)
          }}
          aria-label={copy.notifications}
          title={copy.notifications}
          className={clsx(
            'flex min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.06em] transition-colors',
            notificationsOpen
              ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)]'
              : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
          )}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          <span className="truncate">Alerts</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setNotificationsOpen(false)
            if (settingsOpen) {
              setSettingsOpen(false)
              return
            }
            setSettingsTab('privacy')
            setSettingsOpen(true)
          }}
          aria-label={copy.settings}
          title={copy.settings}
          className={clsx(
            'flex min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.06em] transition-colors',
            settingsOpen
              ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)]'
              : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)]',
          )}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1Z" />
          </svg>
          <span className="truncate">Settings</span>
        </button>
      </nav>
    </div>
  )
}
