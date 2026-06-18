import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/layout/AppShell'
import { ChatPage } from './pages/ChatPage'
import { ChatbotPage } from './pages/ChatbotPage'
import { CallsPage } from './pages/CallsPage'
import { MapPage } from './pages/MapPage'
import { SearchPage } from './pages/SearchPage'
import { FriendsPage } from './pages/FriendsPage'
import { UserProfilePage } from './pages/UserProfilePage'
import { AuthPage } from './pages/AuthPage'
import { AdminPage } from './pages/AdminPage'
import { SubscribePage } from './pages/SubscribePage'
import { setAuthFailureHandler } from './lib/apiClient'
import { ensureAuthCsrf, ensureChatCsrf } from './lib/csrfClient'
import { useAuthStore } from './stores/authStore'
import { useChatStore } from './stores/chatStore'

function AuthBootScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[color:var(--app-bg)] px-6 text-center text-sm text-[color:var(--app-muted)]">
      Restoring your session...
    </div>
  )
}

function ProtectedRoute({ children }) {
  const user = useAuthStore((s) => s.user)
  const isHydratingSession = useAuthStore((s) => s.isHydratingSession)
  if (isHydratingSession) return <AuthBootScreen />
  if (!user) return <Navigate to="/auth" replace />
  return children
}

function AdminRoute({ children }) {
  const user = useAuthStore((s) => s.user)
  const isHydratingSession = useAuthStore((s) => s.isHydratingSession)
  const hasPermission = useAuthStore((s) => s.hasPermission)
  if (isHydratingSession) return <AuthBootScreen />
  if (!user) return <Navigate to="/auth" replace />
  const canAccessAdmin =
    hasPermission('manage', 'all') ||
    hasPermission('read', 'AuditLog') ||
    hasPermission('manage', 'AuditLog')

  if (!canAccessAdmin) return <Navigate to="/chat" replace />
  return children
}

export default function App() {
  const bootstrapAuth = useAuthStore((s) => s.bootstrapAuth)

  useEffect(() => {
    setAuthFailureHandler((normalized) => {
      useChatStore.getState().clearChatState()
      useAuthStore.getState().endSessionNeedReauth(normalized?.message)
    })

    return () => setAuthFailureHandler(null)
  }, [])

  useEffect(() => {
    void ensureAuthCsrf().catch(() => {})
    void ensureChatCsrf().catch(() => {})
  }, [])

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      (window.location.pathname === '/auth/google/callback' ||
        (window.location.pathname === '/auth' && new URLSearchParams(window.location.search).get('google') === 'success'))
    ) {
      return
    }
    void bootstrapAuth()
  }, [bootstrapAuth])

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/auth" replace />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/auth/google/callback" element={<AuthPage />} />
        <Route path="/profile" element={<Navigate to="/chat" replace />} />
        <Route
          path="/admin"
          element={
            <ProtectedRoute>
              <AdminRoute>
                <AdminPage />
              </AdminRoute>
            </ProtectedRoute>
          }
        />
        <Route
          element={
            <ProtectedRoute>
              <AppShell />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="/auth" replace />} />
          <Route path="chat" element={<ChatPage />} />
          <Route path="chatbot" element={<ChatbotPage />} />
          <Route path="calls" element={<CallsPage />} />
          <Route path="map" element={<MapPage />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="friends" element={<FriendsPage />} />
          <Route path="profile/:userId" element={<UserProfilePage />} />
          <Route path="subscribe" element={<SubscribePage />} />
          <Route path="*" element={<Navigate to="/chat" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/auth" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
