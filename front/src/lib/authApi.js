import { APP_CONFIG, getRequiredConfigValue } from './appConfig'
import { ensureAuthCsrf, getAuthCsrfToken } from './csrfClient'
import { createApiClient } from './apiClient'

const AUTH_API_BASE_URL = getRequiredConfigValue(APP_CONFIG.authApiBaseUrl, 'Auth API base URL')
const request = createApiClient({
  baseUrl: AUTH_API_BASE_URL,
  targetLabel: 'Auth API',
  ensureCsrf: ensureAuthCsrf,
  getCsrfToken: getAuthCsrfToken,
  refreshOn401: false,
})

export function registerUser({ username, email, password }) {
  return request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, email, password }),
  })
}

export function loginUser({ email, password }) {
  return request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

export function completeGoogleLogin({ code, state }) {
  return request('/auth/google/complete', {
    method: 'POST',
    body: JSON.stringify({ code, state }),
  })
}

export function verifyEmailCode({ email, code }) {
  return request('/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ email, code }),
  })
}

export function resendVerificationCode(email) {
  return request('/auth/resend-verification-code', {
    method: 'POST',
    body: JSON.stringify({ email }),
  })
}

export function getMe() {
  return request('/auth/me')
}

export function refreshSession() {
  return request('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export function logoutUser() {
  return request('/auth/logout', {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export function uploadProfileImage(file) {
  const formData = new FormData()
  formData.set('file', file)

  return request('/auth/profile-image', {
    method: 'POST',
    body: formData,
  })
}

export function setProfilePreviewTheme(themeId) {
  return request('/auth/profile-preview-theme', {
    method: 'POST',
    body: JSON.stringify({ themeId }),
  })
}

export function setProfilePreviewAccent(accentId) {
  return request('/auth/profile-preview-accent', {
    method: 'POST',
    body: JSON.stringify({ accentId }),
  })
}

export function uploadProfilePreviewBackground(file) {
  const formData = new FormData()
  formData.set('file', file)

  return request('/auth/profile-preview-background', {
    method: 'POST',
    body: formData,
  })
}

export function clearProfilePreviewBackground() {
  return request('/auth/profile-preview-background', {
    method: 'DELETE',
  })
}

export function setProfileBannerColor(bannerColorId) {
  return request('/auth/profile-banner-color', {
    method: 'POST',
    body: JSON.stringify({ bannerColorId }),
  })
}

export function setProfileNameColor(nameColor) {
  return request('/auth/profile-name-color', {
    method: 'POST',
    body: JSON.stringify({ nameColor }),
  })
}

export function getBillingPlans() {
  return request('/billing/plans')
}

export function createCheckoutSession({ successPath, cancelPath, priceId }) {
  return request('/billing/checkout-session', {
    method: 'POST',
    body: JSON.stringify({ successPath, cancelPath, priceId }),
  })
}

export function changePassword({ currentPassword, newPassword }) {
  return request('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  })
}

export function forgotPassword(email) {
  return request('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  })
}

export function getPermissions() {
  return request('/auth/permissions')
}

export function getSocketToken() {
  return request('/auth/socket-token')
}

export function resetPassword(token, newPassword) {
  return request('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, newPassword }),
  })
}

export { AUTH_API_BASE_URL }
