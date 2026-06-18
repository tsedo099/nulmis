import { useEffect, useState } from "react";

const API_BASE_URL = (import.meta.env.VITE_AUTH_API_BASE_URL || "http://localhost:3001").replace(/\/$/, "");

const initialRegisterForm = {
  name: "",
  email: "",
  password: "",
};

const initialSignInForm = {
  email: "",
  password: "",
};

export default function App() {
  const [mode, setMode] = useState("create");
  const [showPassword, setShowPassword] = useState(false);
  const [showSignInPassword, setShowSignInPassword] = useState(false);
  const [registerForm, setRegisterForm] = useState(initialRegisterForm);
  const [signInForm, setSignInForm] = useState(initialSignInForm);
  const [submitState, setSubmitState] = useState({
    type: "",
    text: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cursorPosition, setCursorPosition] = useState({
    x: 0,
    y: 0,
    active: false,
  });
  const [cardTilt, setCardTilt] = useState({
    rotateX: 0,
    rotateY: 0,
    glowX: 50,
    glowY: 50,
    active: false,
  });

  const isCreateMode = mode === "create";

  useEffect(() => {
    function handlePointerMove(event) {
      setCursorPosition({
        x: event.clientX,
        y: event.clientY,
        active: true,
      });
    }

    function handlePointerLeave() {
      setCursorPosition((current) => ({
        ...current,
        active: false,
      }));
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerleave", handlePointerLeave);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, []);

  function handleRegisterChange(event) {
    const { name, value } = event.target;
    setSubmitState({ type: "", text: "" });
    setRegisterForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  function handleSignInChange(event) {
    const { name, value } = event.target;
    setSubmitState({ type: "", text: "" });
    setSignInForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function handleRegisterSubmit(event) {
    event.preventDefault();

    const trimmedName = registerForm.name.trim();
    const trimmedEmail = registerForm.email.trim();

    if (!trimmedName || !trimmedEmail || !registerForm.password.trim()) {
      setSubmitState({
        type: "error",
        text: "Name, email, and password are required.",
      });
      return;
    }

    try {
      setIsSubmitting(true);
      setSubmitState({ type: "", text: "" });

      const response = await fetch(`${API_BASE_URL}/auth/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: trimmedName,
          email: trimmedEmail,
          password: registerForm.password,
        }),
      });

      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (!response.ok) {
        throw new Error(
          payload?.message || "Register request failed."
        );
      }

      setSubmitState({
        type: "success",
        text: payload?.message || "Account created successfully.",
      });
      setRegisterForm(initialRegisterForm);
      setShowPassword(false);
    } catch (error) {
      setSubmitState({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not connect to the server.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSignInSubmit(event) {
    event.preventDefault();

    const trimmedEmail = signInForm.email.trim();

    if (!trimmedEmail || !signInForm.password.trim()) {
      setSubmitState({
        type: "error",
        text: "Email and password are required.",
      });
      return;
    }

    try {
      setIsSubmitting(true);
      setSubmitState({ type: "", text: "" });

      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: trimmedEmail,
          password: signInForm.password,
        }),
      });

      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (!response.ok) {
        throw new Error(
          payload?.message || payload?.error || "Login request failed."
        );
      }

      setSubmitState({
        type: "success",
        text: `Welcome back${payload?.user?.username ? `, ${payload.user.username}` : ""}.`,
      });
      setSignInForm(initialSignInForm);
      setShowSignInPassword(false);
    } catch (error) {
      setSubmitState({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not connect to the server.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleCardPointerMove(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const offsetX = event.clientX - bounds.left;
    const offsetY = event.clientY - bounds.top;
    const percentX = offsetX / bounds.width;
    const percentY = offsetY / bounds.height;

    setCardTilt({
      rotateX: (0.5 - percentY) * 10,
      rotateY: (percentX - 0.5) * 12,
      glowX: percentX * 100,
      glowY: percentY * 100,
      active: true,
    });
  }

  function handleCardPointerLeave() {
    setCardTilt({
      rotateX: 0,
      rotateY: 0,
      glowX: 50,
      glowY: 50,
      active: false,
    });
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
        className={`cursor-follower${cursorPosition.active ? " active" : ""}`}
        aria-hidden="true"
        style={{
          "--cursor-x": `${cursorPosition.x}px`,
          "--cursor-y": `${cursorPosition.y}px`,
        }}
      />
      <div className="grid-perspective" aria-hidden="true" />
      <div className="grid-overlay" aria-hidden="true" />

      <div className="card-float-wrap">
        <div
          className={`card-tilt-wrap${cardTilt.active ? " tilt-active" : ""}`}
          onPointerMove={handleCardPointerMove}
          onPointerLeave={handleCardPointerLeave}
          style={{
            "--rotate-x": `${cardTilt.rotateX}deg`,
            "--rotate-y": `${cardTilt.rotateY}deg`,
            "--glow-x": `${cardTilt.glowX}%`,
            "--glow-y": `${cardTilt.glowY}%`,
          }}
        >
          <section className="login-card">
          <div className="card-header">
            <p className="eyebrow">Secure Access</p>
            <h1>{isCreateMode ? "CREATE ACCOUNT" : "SIGN IN"}</h1>
            <p className="subtitle">
              {isCreateMode
                ? "Enter name, email, and password to create an account."
                : "Enter your credentials to access your dashboard."}
            </p>
          </div>

          <div className="mode-switch" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              className={`mode-button${!isCreateMode ? " active" : ""}`}
              onClick={() => setMode("signin")}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`mode-button${isCreateMode ? " active" : ""}`}
              onClick={() => setMode("create")}
            >
              Create Account
            </button>
          </div>

          {isCreateMode ? (
            <form className="login-form" onSubmit={handleRegisterSubmit}>
              <label className="input-group">
                <input
                  type="text"
                  name="name"
                  placeholder="Full Name"
                  value={registerForm.name}
                  onChange={handleRegisterChange}
                />
              </label>

              <label className="input-group">
                <input
                  type="email"
                  name="email"
                  placeholder="Email Address"
                  value={registerForm.email}
                  onChange={handleRegisterChange}
                />
              </label>

              <label className="input-group">
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  placeholder="Password"
                  value={registerForm.password}
                  onChange={handleRegisterChange}
                />
                <button
                  type="button"
                  className="toggle-icon"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? "HIDE" : "SHOW"}
                </button>
              </label>

              <button className="login-button" type="submit" disabled={isSubmitting}>
                {isSubmitting ? "CREATING..." : "CREATE ACCOUNT"}
              </button>
            </form>
          ) : (
            <form className="login-form" onSubmit={handleSignInSubmit}>
              <label className="input-group">
                <input
                  type="email"
                  name="email"
                  placeholder="Email Address"
                  value={signInForm.email}
                  onChange={handleSignInChange}
                />
              </label>

              <label className="input-group">
                <input
                  type={showSignInPassword ? "text" : "password"}
                  name="password"
                  placeholder="Password"
                  value={signInForm.password}
                  onChange={handleSignInChange}
                />
                <button
                  type="button"
                  className="toggle-icon"
                  onClick={() => setShowSignInPassword((value) => !value)}
                  aria-label="Toggle sign in password visibility"
                >
                  {showSignInPassword ? "HIDE" : "SHOW"}
                </button>
              </label>

              <a className="forgot-link" href="/">
                Forgot Password
              </a>

              <button className="login-button" type="submit" disabled={isSubmitting}>
                {isSubmitting ? "SIGNING IN..." : "LOGIN"}
              </button>
            </form>
          )}

          {submitState.text && (
            <p className={`status-message ${submitState.type}`}>
              {submitState.text}
            </p>
          )}

          <p className="helper-text">
            Auth API: <span>{API_BASE_URL}</span>
          </p>
          </section>
        </div>
      </div>
    </main>
  );
}
