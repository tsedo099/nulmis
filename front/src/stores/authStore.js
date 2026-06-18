import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  changePassword as changePasswordRequest,
  getPermissions as getPermissionsRequest,
  getMe,
  loginUser,
  logoutUser,
  refreshSession,
  registerUser,
  completeGoogleLogin as completeGoogleLoginRequest,
  setProfileBannerColor as setProfileBannerColorRequest,
  setProfileNameColor as setProfileNameColorRequest,
  clearProfilePreviewBackground as clearProfilePreviewBackgroundRequest,
  setProfilePreviewAccent as setProfilePreviewAccentRequest,
  setProfilePreviewTheme as setProfilePreviewThemeRequest,
  uploadProfilePreviewBackground as uploadProfilePreviewBackgroundRequest,
  uploadProfileImage as uploadProfileImageRequest,
} from '../lib/authApi'
import { normalizeAppError } from '../lib/apiClient'
import { tSync } from '../lib/i18n'
import { clearCsrfTokens, setAuthCsrfToken } from '../lib/csrfClient'
import { useProfileStore } from './profileStore'

const AUTH_HYDRATE_TIMEOUT_MS = 12000

function withTimeout(promise, timeoutMs) {
  let timeoutId = null

  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = window.setTimeout(() => {
      reject(new Error('AUTH_HYDRATE_TIMEOUT'))
    }, timeoutMs)
  })

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timeoutId != null) window.clearTimeout(timeoutId)
  })
}

export const useAuthStore = create(
  persist(
    (set, get) => ({
      user: null,
      isHydratingSession: true,
      isAuthenticating: false,
      isUploadingProfileImage: false,
      isUploadingProfilePreviewBackground: false,
      isChangingPassword: false,
      permissions: [],
      isLoadingPermissions: false,
      error: '',
      errorMeta: null,
      /** Session дуусахад AuthPage дээрх «Дахин нэвтэрнэ үү» баннерын нэмэлт текст */
      reauthMessage: '',
      clearError: () => set({ error: '', errorMeta: null }),
      clearReauthMessage: () => set({ reauthMessage: '' }),
      endSessionNeedReauth: (message) => {
        clearCsrfTokens()
        useProfileStore.getState().syncFromUser(null)
        set({
          user: null,
          isHydratingSession: false,
          isAuthenticating: false,
          isUploadingProfileImage: false,
          isUploadingProfilePreviewBackground: false,
          isChangingPassword: false,
          permissions: [],
          isLoadingPermissions: false,
          error: '',
          errorMeta: null,
          reauthMessage:
            typeof message === 'string' && message.trim().length > 0
              ? message.trim()
              : tSync('authPage.sessionExpired'),
        })
      },
      hasPermission: (action, subject) => {
        const permissions = get().permissions || []
        return permissions.some((permission) => {
          const actionMatches = permission.action === action || permission.action === 'manage'
          const subjectMatches = permission.subject === subject || permission.subject === 'all'
          return actionMatches && subjectMatches
        })
      },
      clearAuth: () => {
        clearCsrfTokens()
        useProfileStore.getState().syncFromUser(null)
        set({
          user: null,
          isHydratingSession: false,
          isAuthenticating: false,
          isUploadingProfileImage: false,
          isUploadingProfilePreviewBackground: false,
          isChangingPassword: false,
          permissions: [],
          isLoadingPermissions: false,
          error: '',
          errorMeta: null,
          reauthMessage: '',
        })
      },
      loadPermissions: async () => {
        set({ isLoadingPermissions: true })
        try {
          const payload = await getPermissionsRequest()
          set({ permissions: payload?.permissions || [] })
        } catch {
          set({ permissions: [] })
        } finally {
          set({ isLoadingPermissions: false })
        }
      },
      register: async ({ username, email, password }) => {
        set({ isAuthenticating: true, error: '', errorMeta: null })
        try {
          const payload = await registerUser({ username, email, password })
          return { ok: true, payload }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Register failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized }
        } finally {
          set({ isAuthenticating: false })
        }
      },
      login: async ({ email, password }) => {
        set({ isAuthenticating: true, error: '', errorMeta: null })
        try {
          const payload = await loginUser({ email, password })
          if (payload?.csrfToken) setAuthCsrfToken(payload.csrfToken)
          const user = payload?.user ?? null
          useProfileStore.getState().syncFromUser(user)
          set({ user, reauthMessage: '', isHydratingSession: false })
          await get().loadPermissions()
          return { ok: true, payload }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Login failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized }
        } finally {
          set({ isAuthenticating: false })
        }
      },
      completeGoogleLogin: async ({ code, state }) => {
        set({ isAuthenticating: true, error: '', errorMeta: null })
        try {
          const payload = await completeGoogleLoginRequest({ code, state })
          if (payload?.csrfToken) setAuthCsrfToken(payload.csrfToken)
          const user = payload?.user ?? null
          useProfileStore.getState().syncFromUser(user)
          set({ user, reauthMessage: '', isHydratingSession: false })
          await get().loadPermissions()
          return { ok: true, payload }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Google login failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized }
        } finally {
          set({ isAuthenticating: false })
        }
      },
      bootstrapAuth: async () => {
        if (get().isAuthenticating) return
        if (!get().user?.id) {
          get().clearAuth()
          return
        }
        set({ isHydratingSession: true })
        try {
          await withTimeout(get().hydrateProfile(), AUTH_HYDRATE_TIMEOUT_MS)
        } catch {
          get().endSessionNeedReauth('Session restore timed out. Sign in again.')
        } finally {
          set({ isHydratingSession: false })
        }
      },
      hydrateProfile: async () => {
        try {
          const payload = await getMe()
          const user = payload?.user ?? null
          useProfileStore.getState().syncFromUser(user)
          set({ user, reauthMessage: '' })
          await get().loadPermissions()
        } catch {
          try {
            const refreshed = await refreshSession()
            if (refreshed?.csrfToken) setAuthCsrfToken(refreshed.csrfToken)
            const payload = await getMe()
            const user = payload?.user ?? null
            useProfileStore.getState().syncFromUser(user)
            set({ user, reauthMessage: '' })
            await get().loadPermissions()
          } catch {
            get().endSessionNeedReauth()
          }
        }
      },
      uploadProfileImage: async (file) => {
        if (!file) return { ok: false, error: 'Upload failed' }

        set({ isUploadingProfileImage: true, error: '', errorMeta: null })
        try {
          const payload = await uploadProfileImageRequest(file)
          const user = payload?.user ?? null
          useProfileStore.getState().syncFromUser(user)
          set({ user })
          return { ok: true }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Upload failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        } finally {
          set({ isUploadingProfileImage: false })
        }
      },
      setProfilePreviewTheme: async (themeId) => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await setProfilePreviewThemeRequest(themeId)
          const user = payload?.user ?? null
          useProfileStore.getState().syncFromUser(user)
          set({ user })
          return { ok: true, user }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Profile preview theme update failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized }
        }
      },
      setProfilePreviewAccent: async (accentId) => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await setProfilePreviewAccentRequest(accentId)
          const user = payload?.user ?? null
          useProfileStore.getState().syncFromUser(user)
          set({ user })
          return { ok: true, user }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Profile preview accent update failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized }
        }
      },
      uploadProfilePreviewBackground: async (file) => {
        if (!file) return { ok: false, error: 'Upload failed' }

        set({ isUploadingProfilePreviewBackground: true, error: '', errorMeta: null })
        try {
          const payload = await uploadProfilePreviewBackgroundRequest(file)
          const user = payload?.user ?? null
          useProfileStore.getState().syncFromUser(user)
          set({ user })
          return { ok: true, user }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Profile preview background upload failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized }
        } finally {
          set({ isUploadingProfilePreviewBackground: false })
        }
      },
      clearProfilePreviewBackground: async () => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await clearProfilePreviewBackgroundRequest()
          const user = payload?.user ?? null
          useProfileStore.getState().syncFromUser(user)
          set({ user })
          return { ok: true, user }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Profile preview background clear failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized }
        }
      },
      setProfileBannerColor: async (bannerColorId) => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await setProfileBannerColorRequest(bannerColorId)
          const user = payload?.user ?? null
          useProfileStore.getState().syncFromUser(user)
          set({ user })
          return { ok: true, user }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Profile banner color update failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized }
        }
      },
      setProfileNameColor: async (nameColor) => {
        set({ error: '', errorMeta: null })
        try {
          const payload = await setProfileNameColorRequest(nameColor)
          const user = payload?.user ?? null
          useProfileStore.getState().syncFromUser(user)
          set({ user })
          return { ok: true, user }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Profile name color update failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized }
        }
      },
      changePassword: async ({ currentPassword, newPassword }) => {
        set({ isChangingPassword: true, error: '', errorMeta: null })
        try {
          const payload = await changePasswordRequest({ currentPassword, newPassword })
          return { ok: true, message: payload?.message || 'Password updated' }
        } catch (err) {
          const normalized = normalizeAppError(err, 'Password change failed')
          set({ error: normalized.message, errorMeta: normalized })
          return { ok: false, error: normalized.message }
        } finally {
          set({ isChangingPassword: false })
        }
      },
      logout: async () => {
        try {
          await logoutUser()
        } catch {
          // Best effort
        } finally {
          get().clearAuth()
        }
      },
    }),
    {
      name: 'connect-user-v3',
      partialize: (state) => ({
        user: state.user,
        permissions: state.permissions,
      }),
      onRehydrateStorage: () => (state) => {
        if (state?.user) {
          useProfileStore.getState().syncFromUser(state.user)
        }
      },
    },
  ),
)
