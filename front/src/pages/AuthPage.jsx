import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { RequestStateCard } from '../components/feedback/RequestStateCard'
import { AUTH_API_BASE_URL } from '../lib/authApi'
import { forgotPassword, resendVerificationCode, resetPassword, verifyEmailCode } from '../lib/authApi'
import { normalizeAppError } from '../lib/apiClient'
import { friendlyErrorMessage, useTranslation } from '../lib/i18n'
import { useAuthStore } from '../stores/authStore'
import { applyThemeClass, useThemeStore } from '../stores/themeStore'
import './AuthPage.css'

const GOOGLE_CALLBACK_ATTEMPT_KEY = 'google-oauth-attempt-key'

const defaultRegisterForm = {
  name: '',
  email: '',
  password: '',
  confirmPassword: '',
}

const defaultLoginForm = {
  email: '',
  password: '',
}

const defaultForgotForm = {
  email: '',
}

const defaultVerifyForm = {
  email: '',
  code: '',
}

const defaultResetForm = {
  token: '',
  newPassword: '',
  confirmPassword: '',
}

function countMatches(value, pattern) {
  return (value.match(pattern) || []).length
}

function getPasswordChecks(password) {
  return [
    { id: 'length', ok: password.length >= 8, label: '8+ characters' },
    { id: 'upper', ok: countMatches(password, /[A-Z]/g) >= 1, label: '1 uppercase letter' },
    { id: 'lower', ok: countMatches(password, /[a-z]/g) >= 1, label: '1 lowercase letter' },
    { id: 'number', ok: countMatches(password, /[0-9]/g) >= 1, label: '1 number' },
    { id: 'special', ok: countMatches(password, /[^A-Za-z0-9]/g) >= 1, label: '1 special character' },
  ]
}

export function AuthPage() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const user = useAuthStore((s) => s.user)
  const register = useAuthStore((s) => s.register)
  const login = useAuthStore((s) => s.login)
  const hydrateProfile = useAuthStore((s) => s.hydrateProfile)
  const themeMode = useThemeStore((s) => s.mode)
  const isHydratingSession = useAuthStore((s) => s.isHydratingSession)
  const isAuthenticating = useAuthStore((s) => s.isAuthenticating)
  const error = useAuthStore((s) => s.error)
  const errorMeta = useAuthStore((s) => s.errorMeta)
  const clearError = useAuthStore((s) => s.clearError)
  const reauthMessage = useAuthStore((s) => s.reauthMessage)
  const clearReauthMessage = useAuthStore((s) => s.clearReauthMessage)

  const [mode, setMode] = useState(searchParams.get('token') ? 'reset' : 'login')
  const [registerForm, setRegisterForm] = useState(defaultRegisterForm)
  const [loginForm, setLoginForm] = useState(defaultLoginForm)
  const [forgotForm, setForgotForm] = useState(defaultForgotForm)
  const [verifyForm, setVerifyForm] = useState(defaultVerifyForm)
  const [resetForm, setResetForm] = useState({
    ...defaultResetForm,
    token: searchParams.get('token') || '',
  })
  const [success, setSuccess] = useState('')
  const [recoveryInfo, setRecoveryInfo] = useState(null)
  const [verificationInfo, setVerificationInfo] = useState(null)
  const [copiedResetLink, setCopiedResetLink] = useState(false)
  const [showRegisterPassword, setShowRegisterPassword] = useState(false)
  const [showLoginPassword, setShowLoginPassword] = useState(false)
  const [showResetPassword, setShowResetPassword] = useState(false)
  const [isCompletingGoogleLogin, setIsCompletingGoogleLogin] = useState(false)
  const [cursorPosition, setCursorPosition] = useState({
    x: 0,
    y: 0,
    active: false,
  })
  const [cardTilt, setCardTilt] = useState({
    rotateX: 0,
    rotateY: 0,
    glowX: 50,
    glowY: 50,
    active: false,
  })

  const isLogin = mode === 'login'
  const isRegister = mode === 'register'
  const isForgot = mode === 'forgot'
  const isVerify = mode === 'verify'
  const isReset = mode === 'reset'
  const registerPasswordChecks = getPasswordChecks(registerForm.password)
  const resetPasswordChecks = getPasswordChecks(resetForm.newPassword)

  useEffect(() => {
    applyThemeClass(themeMode)
  }, [themeMode])

  useEffect(() => {
    function handlePointerMove(event) {
      setCursorPosition({
        x: event.clientX,
        y: event.clientY,
        active: true,
      })
    }

    function handlePointerLeave() {
      setCursorPosition((current) => ({
        ...current,
        active: false,
      }))
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerleave', handlePointerLeave)

    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerleave', handlePointerLeave)
    }
  }, [])

  useEffect(() => {
    const token = searchParams.get('token') || ''
    if (!token) return
    const timeoutId = window.setTimeout(() => {
      setMode('reset')
      setResetForm((state) => ({ ...state, token }))
    }, 0)
    return () => window.clearTimeout(timeoutId)
  }, [searchParams])

  useEffect(() => {
    const googleError = searchParams.get('google_error')
    if (!googleError) return

    const normalized = googleError
      .split('_')
      .filter(Boolean)
      .join(' ')

    useAuthStore.setState((state) => ({
      ...state,
      error: normalized ? `Google sign in failed: ${normalized}.` : 'Google sign in failed.',
      errorMeta: null,
    }))
    setMode('login')
  }, [searchParams])

  useEffect(() => {
    if (searchParams.get('google') !== 'success') return

    let cancelled = false
    let attempt = 0
    setIsCompletingGoogleLogin(true)
    clearError()
    setSuccess('Finishing Google sign in...')
    useAuthStore.setState((current) => ({ ...current, isHydratingSession: false }))

    const run = async () => {
      while (!cancelled && attempt < 6) {
        attempt += 1
        try {
          await hydrateProfile()
          if (cancelled) return
          if (useAuthStore.getState().user) {
            navigate('/chat', { replace: true })
            return
          }
        } catch {
          // hydrateProfile handles its own fallback state
        }
        await new Promise((resolve) => window.setTimeout(resolve, 350))
      }

      if (!cancelled && !useAuthStore.getState().user) {
        useAuthStore.setState((current) => ({
          ...current,
          error: 'Google sign in failed.',
          errorMeta: null,
        }))
        setSuccess('')
      }
      if (!cancelled) {
        setIsCompletingGoogleLogin(false)
      }
    }

    void run()

    return () => {
      cancelled = true
    }
  }, [clearError, hydrateProfile, navigate, searchParams])

  useEffect(() => {
    if (location.pathname !== '/auth/google/callback') return

    const code = searchParams.get('code') || ''
    const state = searchParams.get('state') || ''
    const googleError = searchParams.get('google_error') || ''
    const attemptKey = code && state ? `${code}:${state}` : ''

    if (googleError || !code || !state) return
    if (typeof window !== 'undefined' && window.sessionStorage.getItem(GOOGLE_CALLBACK_ATTEMPT_KEY) === attemptKey) {
      return
    }

    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(GOOGLE_CALLBACK_ATTEMPT_KEY, attemptKey)
    }
    useAuthStore.setState((current) => ({ ...current, isHydratingSession: false }))
    setIsCompletingGoogleLogin(true)
    clearError()
    setSuccess('')
    window.location.replace(
      `${AUTH_API_BASE_URL}/auth/google/complete?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    )
  }, [clearError, location.pathname, searchParams])

  async function handleRegister(event) {
    event.preventDefault()
    setSuccess('')
    clearError()
    setVerificationInfo(null)
    const trimmedName = registerForm.name.trim()
    const trimmedEmail = registerForm.email.trim()
    const password = registerForm.password
    const registerPasswordFailed = registerPasswordChecks.filter((check) => !check.ok)

    if (registerPasswordFailed.length > 0) {
      useAuthStore.setState((state) => ({
        ...state,
        error: 'Password does not meet requirements',
        errorMeta: null,
      }))
      return
    }

    if (registerForm.password !== registerForm.confirmPassword) {
      useAuthStore.setState((state) => ({
        ...state,
        error: 'Password confirmation mismatch',
        errorMeta: null,
      }))
      return
    }

    const result = await register({
      username: trimmedName,
      email: trimmedEmail,
      password,
    })
    if (!result.ok) return

    setRegisterForm(defaultRegisterForm)
    setShowRegisterPassword(false)
    setVerificationInfo(result.payload ?? null)
    setVerifyForm({
      email: trimmedEmail,
      code: '',
    })
    setMode('verify')
    setSuccess(result.payload?.emailSent ? 'Verification code sent to your email.' : 'Verification code generated for local development.')
  }

  async function handleLogin(event) {
    event.preventDefault()
    setSuccess('')
    clearError()
    setVerificationInfo(null)
    const result = await login({
      email: loginForm.email.trim(),
      password: loginForm.password,
    })
    if (result.ok) {
      navigate('/chat', { replace: true })
      return
    }

    if (result.error?.code === 'EMAIL_NOT_VERIFIED') {
      clearError()
      setVerificationInfo(result.error.details ?? null)
      setVerifyForm({
        email: loginForm.email.trim(),
        code: '',
      })
      setMode('verify')
      setSuccess(
        result.error.details?.emailSent
          ? 'Your account is not verified yet. We sent a fresh code to your email.'
          : 'Your account is not verified yet. Use the verification code below.',
      )
    }
  }

  async function handleVerifyEmail(event) {
    event.preventDefault()
    setSuccess('')
    clearError()

    try {
      const payload = await verifyEmailCode({
        email: verifyForm.email.trim(),
        code: verifyForm.code.trim(),
      })
      setVerificationInfo(null)
      setVerifyForm(defaultVerifyForm)
      setLoginForm((state) => ({
        ...state,
        email: payload?.email || verifyForm.email.trim(),
      }))
      setMode('login')
      setSuccess('Email verified successfully. You can sign in now.')
    } catch (err) {
      const normalized = normalizeAppError(err, 'Verify email request failed')
      useAuthStore.setState((state) => ({
        ...state,
        error: normalized.message,
        errorMeta: normalized,
      }))
    }
  }

  async function handleResendVerification() {
    setSuccess('')
    clearError()

    const email = verifyForm.email.trim()
    if (!email) {
      useAuthStore.setState((state) => ({
        ...state,
        error: 'Email address is required',
        errorMeta: null,
      }))
      return
    }

    try {
      const payload = await resendVerificationCode(email)
      if (payload?.alreadyVerified) {
        setVerificationInfo(null)
        setMode('login')
        setLoginForm((state) => ({
          ...state,
          email,
        }))
        setSuccess('Email is already verified. You can sign in now.')
        return
      }
      setVerificationInfo(payload ?? null)
      setSuccess(payload?.emailSent ? 'A new verification code was sent.' : 'A new verification code was generated for local development.')
    } catch (err) {
      const normalized = normalizeAppError(err, 'Resend verification request failed')
      useAuthStore.setState((state) => ({
        ...state,
        error: normalized.message,
        errorMeta: normalized,
      }))
    }
  }

  async function handleForgotPassword(event) {
    event.preventDefault()
    setSuccess('')
    setRecoveryInfo(null)
    setVerificationInfo(null)
    clearError()

    try {
      const payload = await forgotPassword(forgotForm.email.trim())
      setSuccess(payload?.emailSent ? 'Reset link sent.' : 'Dev reset link generated.')
      setRecoveryInfo(payload ?? null)
      setCopiedResetLink(false)
    } catch (err) {
      const normalized = normalizeAppError(err, 'Forgot password request failed')
      useAuthStore.setState((state) => ({
        ...state,
        error: normalized.message,
        errorMeta: normalized,
      }))
      setRecoveryInfo(null)
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault()
    setSuccess('')
    setRecoveryInfo(null)
    setVerificationInfo(null)
    clearError()
    const resetPasswordFailed = resetPasswordChecks.filter((check) => !check.ok)

    if (resetPasswordFailed.length > 0) {
      useAuthStore.setState((state) => ({
        ...state,
        error: 'Password does not meet requirements',
        errorMeta: null,
      }))
      return
    }

    if (resetForm.newPassword !== resetForm.confirmPassword) {
      useAuthStore.setState((state) => ({
        ...state,
        error: 'New password confirmation mismatch',
        errorMeta: null,
      }))
      return
    }

    try {
      await resetPassword(resetForm.token.trim(), resetForm.newPassword)
      setSuccess('Password reset successful. Sign in with the new password.')
      setResetForm(defaultResetForm)
      setMode('login')
      setSearchParams({})
    } catch (err) {
      const normalized = normalizeAppError(err, 'Reset password request failed')
      useAuthStore.setState((state) => ({
        ...state,
        error: normalized.message,
        errorMeta: normalized,
      }))
    }
  }

  function handleCardPointerMove(event) {
    const bounds = event.currentTarget.getBoundingClientRect()
    const offsetX = event.clientX - bounds.left
    const offsetY = event.clientY - bounds.top
    const percentX = offsetX / bounds.width
    const percentY = offsetY / bounds.height

    setCardTilt({
      rotateX: (0.5 - percentY) * 10,
      rotateY: (percentX - 0.5) * 12,
      glowX: percentX * 100,
      glowY: percentY * 100,
      active: true,
    })
  }

  function handleCardPointerLeave() {
    setCardTilt({
      rotateX: 0,
      rotateY: 0,
      glowX: 50,
      glowY: 50,
      active: false,
    })
  }

  async function handleCopyResetLink() {
    if (!recoveryInfo?.resetUrl) return
    try {
      await navigator.clipboard.writeText(recoveryInfo.resetUrl)
      setCopiedResetLink(true)
      window.setTimeout(() => setCopiedResetLink(false), 1200)
    } catch {
      setCopiedResetLink(false)
    }
  }

  function handleGoogleLogin() {
    clearError()
    setSuccess('')
    window.location.assign(`${AUTH_API_BASE_URL}/auth/google/start`)
  }

  if (user) {
    return <Navigate to="/chat" replace />
  }

  if (isHydratingSession && location.pathname !== '/auth/google/callback') {
    return (
      <main className="screen">
        <div className="mx-auto flex min-h-screen w-full max-w-md items-center px-6">
          <RequestStateCard
            title="Signing you back in"
            message="Checking your saved session and restoring your account."
            variant="loading"
          />
        </div>
      </main>
    )
  }

  return (
    <main className="screen">
      <div className="particle-field" aria-hidden="true">
        <span className="particle particle-1" />
        <span className="particle particle-2" />
        <span className="particle particle-3" />
        <span className="particle particle-4" />
        <span className="particle particle-5" />
        <span className="particle particle-6" />
        <span className="particle particle-7" />
        <span className="particle particle-8" />
      </div>
      <div
        className={`cursor-follower${cursorPosition.active ? ' active' : ''}`}
        aria-hidden="true"
        style={{
          '--cursor-x': `${cursorPosition.x}px`,
          '--cursor-y': `${cursorPosition.y}px`,
        }}
      />
      <div className="grid-perspective" aria-hidden="true" />
      <div className="grid-overlay" aria-hidden="true" />

      <div className="card-float-wrap">
        <div
          className={`card-tilt-wrap${cardTilt.active ? ' tilt-active' : ''}`}
          onPointerMove={handleCardPointerMove}
          onPointerLeave={handleCardPointerLeave}
          style={{
            '--rotate-x': `${cardTilt.rotateX}deg`,
            '--rotate-y': `${cardTilt.rotateY}deg`,
            '--glow-x': `${cardTilt.glowX}%`,
            '--glow-y': `${cardTilt.glowY}%`,
          }}
        >
          <section className="login-card">
            {reauthMessage ? (
              <div className="reauth-banner" role="status">
                <div className="reauth-banner-text">
                  <p className="reauth-banner-title">Дахин нэвтэрнэ үү</p>
                  <p className="reauth-banner-detail">{reauthMessage}</p>
                </div>
                <button
                  type="button"
                  className="reauth-banner-dismiss"
                  onClick={() => clearReauthMessage()}
                  aria-label="Хаах"
                >
                  Хаах
                </button>
              </div>
            ) : null}
            <div className="card-header">
              <h1>
                {isLogin
                  ? 'SIGN IN'
                  : isRegister
                    ? 'CREATE ACCOUNT'
                    : isForgot
                      ? 'RESET LINK'
                      : isVerify
                        ? 'VERIFY EMAIL'
                        : 'RESET PASSWORD'}
              </h1>
            </div>

            <div className="mode-switch" role="tablist" aria-label="Authentication mode">
              <button
                type="button"
                className={`mode-button${isLogin ? ' active' : ''}`}
                onClick={() => {
                  setMode('login')
                  setSuccess('')
                  clearError()
                  setRecoveryInfo(null)
                  setVerificationInfo(null)
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                className={`mode-button${isRegister ? ' active' : ''}`}
                onClick={() => {
                  setMode('register')
                  setSuccess('')
                  clearError()
                  setRecoveryInfo(null)
                  setVerificationInfo(null)
                }}
              >
                Create Account
              </button>
            </div>

            {isLogin ? (
              <form className="login-form" onSubmit={handleLogin}>
                <label className="input-group">
                  <input
                    type="email"
                    placeholder="Email Address"
                    value={loginForm.email}
                    onChange={(e) => {
                      clearError()
                      setSuccess('')
                      setLoginForm((state) => ({ ...state, email: e.target.value }))
                    }}
                    required
                  />
                </label>

                <label className="input-group">
                  <input
                    type={showLoginPassword ? 'text' : 'password'}
                    placeholder="Password"
                    value={loginForm.password}
                    onChange={(e) => {
                      clearError()
                      setSuccess('')
                      setLoginForm((state) => ({ ...state, password: e.target.value }))
                    }}
                    required
                  />
                  <button
                    type="button"
                    className="toggle-icon"
                    onClick={() => setShowLoginPassword((value) => !value)}
                    aria-label="Toggle sign in password visibility"
                  >
                    {showLoginPassword ? 'HIDE' : 'SHOW'}
                  </button>
                </label>

                <button className="login-button" type="submit" disabled={isAuthenticating}>
                  {isAuthenticating ? 'SIGNING IN...' : 'LOGIN'}
                </button>
                <button className="google-login-button" type="button" onClick={handleGoogleLogin}>
                  <span className="google-login-icon" aria-hidden="true">
                    G
                  </span>
                  <span>Google-ээр нэвтрэх</span>
                </button>
                <button
                  type="button"
                  className="auth-link-button"
                  onClick={() => {
                    setMode('forgot')
                    setSuccess('')
                    clearError()
                    setRecoveryInfo(null)
                    setVerificationInfo(null)
                    setForgotForm({ email: loginForm.email.trim() })
                  }}
                >
                  Forgot password?
                </button>
              </form>
            ) : isRegister ? (
              <>
                <form className="login-form" onSubmit={handleRegister}>
                  <label className="input-group">
                    <input
                      type="text"
                      placeholder="Full Name"
                      value={registerForm.name}
                      onChange={(e) => {
                        clearError()
                        setSuccess('')
                        setRegisterForm((state) => ({ ...state, name: e.target.value }))
                      }}
                      required
                    />
                  </label>

                  <label className="input-group">
                    <input
                      type="email"
                      placeholder="Email Address"
                      value={registerForm.email}
                      onChange={(e) => {
                        clearError()
                        setSuccess('')
                        setRegisterForm((state) => ({ ...state, email: e.target.value }))
                      }}
                      required
                    />
                  </label>

                  <label className="input-group">
                    <input
                      type={showRegisterPassword ? 'text' : 'password'}
                      placeholder="Password"
                      value={registerForm.password}
                      onChange={(e) => {
                        clearError()
                        setSuccess('')
                        setRegisterForm((state) => ({ ...state, password: e.target.value }))
                      }}
                      required
                      minLength={8}
                    />
                    <button
                      type="button"
                      className="toggle-icon"
                      onClick={() => setShowRegisterPassword((value) => !value)}
                      aria-label="Toggle register password visibility"
                    >
                      {showRegisterPassword ? 'HIDE' : 'SHOW'}
                    </button>
                  </label>

                  <div className="password-checklist" aria-live="polite">
                    <p className="password-checklist-title">Password must include</p>
                    <ul className="password-checklist-list">
                      {registerPasswordChecks.map((check) => (
                        <li
                          key={check.id}
                          className={`password-checklist-item${check.ok ? ' met' : ''}`}
                        >
                          <span className="password-checklist-icon" aria-hidden="true">
                            {check.ok ? '✓' : '•'}
                          </span>
                          <span>{check.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <label className="input-group">
                    <input
                      type={showRegisterPassword ? 'text' : 'password'}
                      placeholder="Verify Password"
                      value={registerForm.confirmPassword}
                      onChange={(e) => {
                        clearError()
                        setSuccess('')
                        setRegisterForm((state) => ({ ...state, confirmPassword: e.target.value }))
                      }}
                      required
                      minLength={8}
                    />
                  </label>

                  <button className="login-button" type="submit" disabled={isAuthenticating}>
                    {isAuthenticating ? 'CREATING...' : 'CREATE ACCOUNT'}
                  </button>
                </form>
              </>
            ) : isForgot ? (
              <>
                <form className="login-form" onSubmit={handleForgotPassword}>
                  <label className="input-group">
                    <input
                      type="email"
                      placeholder="Email Address"
                      value={forgotForm.email}
                      onChange={(e) => {
                        clearError()
                        setSuccess('')
                        setRecoveryInfo(null)
                        setForgotForm({ email: e.target.value })
                      }}
                      required
                    />
                  </label>
                  <button className="login-button" type="submit" disabled={isAuthenticating}>
                    Send Reset Link
                  </button>
                  <button
                    type="button"
                    className="auth-link-button"
                    onClick={() => {
                      setMode('login')
                      setSuccess('')
                      clearError()
                      setRecoveryInfo(null)
                      setVerificationInfo(null)
                    }}
                  >
                    Back to sign in
                  </button>
                </form>
                {recoveryInfo?.resetUrl && (
                  <div className="status-message success">
                    <p>Dev reset link:</p>
                    <a href={recoveryInfo.resetUrl} className="recovery-link">
                      {recoveryInfo.resetUrl}
                    </a>
                    <div className="mt-2 flex justify-center">
                      <button type="button" className="auth-link-button" onClick={handleCopyResetLink}>
                        {copiedResetLink ? 'Copied' : 'Copy token link'}
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : isVerify ? (
              <>
                <form className="login-form" onSubmit={handleVerifyEmail}>
                  <label className="input-group">
                    <input
                      type="email"
                      placeholder="Email Address"
                      value={verifyForm.email}
                      onChange={(e) => {
                        clearError()
                        setSuccess('')
                        setVerifyForm((state) => ({ ...state, email: e.target.value }))
                      }}
                      required
                    />
                  </label>

                  <label className="input-group">
                    <input
                      type="text"
                      placeholder="Verification Code"
                      value={verifyForm.code}
                      onChange={(e) => {
                        clearError()
                        setSuccess('')
                        setVerifyForm((state) => ({ ...state, code: e.target.value }))
                      }}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                    />
                  </label>

                  <button className="login-button" type="submit">
                    VERIFY EMAIL
                  </button>
                  <button
                    className="google-login-button"
                    type="button"
                    onClick={handleResendVerification}
                  >
                    <span className="google-login-icon" aria-hidden="true">
                      R
                    </span>
                    <span>Resend Code</span>
                  </button>
                  <button
                    type="button"
                    className="auth-link-button"
                    onClick={() => {
                      setMode('login')
                      setSuccess('')
                      clearError()
                      setVerificationInfo(null)
                    }}
                  >
                    Back to sign in
                  </button>
                </form>

                {verificationInfo?.verificationCode ? (
                  <div className="status-message success">
                    <p>Development code:</p>
                    <p>
                      <strong>{verificationInfo.verificationCode}</strong>
                    </p>
                  </div>
                ) : null}
              </>
            ) : (
              <form className="login-form" onSubmit={handleResetPassword}>
                <label className="input-group">
                  <input
                    type="text"
                    placeholder="Reset Token"
                    value={resetForm.token}
                    onChange={(e) => {
                      clearError()
                      setSuccess('')
                      setResetForm((state) => ({ ...state, token: e.target.value }))
                    }}
                    required
                  />
                </label>

                <label className="input-group">
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    placeholder="New Password"
                    value={resetForm.newPassword}
                    onChange={(e) => {
                      clearError()
                      setSuccess('')
                      setResetForm((state) => ({ ...state, newPassword: e.target.value }))
                    }}
                    required
                    minLength={8}
                  />
                </label>

                <div className="password-checklist" aria-live="polite">
                  <p className="password-checklist-title">Password must include</p>
                  <ul className="password-checklist-list">
                    {resetPasswordChecks.map((check) => (
                      <li
                        key={check.id}
                        className={`password-checklist-item${check.ok ? ' met' : ''}`}
                      >
                        <span className="password-checklist-icon" aria-hidden="true">
                          {check.ok ? '✓' : '•'}
                        </span>
                        <span>{check.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <label className="input-group">
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    placeholder="Confirm New Password"
                    value={resetForm.confirmPassword}
                    onChange={(e) => {
                      clearError()
                      setSuccess('')
                      setResetForm((state) => ({ ...state, confirmPassword: e.target.value }))
                    }}
                    required
                    minLength={8}
                  />
                  <button
                    type="button"
                    className="toggle-icon"
                    onClick={() => setShowResetPassword((value) => !value)}
                    aria-label="Toggle reset password visibility"
                  >
                    {showResetPassword ? 'HIDE' : 'SHOW'}
                  </button>
                </label>

                <button className="login-button" type="submit" disabled={isAuthenticating}>
                  Reset Password
                </button>
                <button
                  type="button"
                  className="auth-link-button"
                  onClick={() => {
                    setMode('login')
                    setSuccess('')
                    clearError()
                    setVerificationInfo(null)
                    setSearchParams({})
                  }}
                >
                  Back to sign in
                </button>
              </form>
            )}

            {error && (
              <div className="mt-3">
                <RequestStateCard
                  title={t('errorFriendly.title')}
                  message={friendlyErrorMessage(t, errorMeta || { message: error })}
                  variant="error"
                />
              </div>
            )}
            {success && <p className="status-message success">{success}</p>}
            {location.pathname === '/auth/google/callback' && isCompletingGoogleLogin && !error ? (
              <p className="status-message success">Finishing Google sign in...</p>
            ) : null}
          </section>
        </div>
      </div>
    </main>
  )
}

