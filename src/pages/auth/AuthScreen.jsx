import { Floor } from "../../scene/Floor";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { BladeRingsCanvas } from "./BladeRingsCanvas";

export const AuthCard = ({ children }) => (
  <div style={{
    width:"100%", maxWidth:420, position:"relative", zIndex:1,
    background:"linear-gradient(155deg,rgba(0,14,8,0.98),rgba(0,5,3,1))",
    border:"1px solid rgba(6,51,34,0.9)", borderRadius:"var(--window)", padding:34, overflow:"hidden",
    boxSizing:"border-box",
  }}>
    <div style={{position:"absolute",top:0,left:0,right:0,height:1,
      background:"linear-gradient(90deg,#88ff00,#aaff44,#88ff00,#88ff00)",
      backgroundSize:"300% 100%",opacity:0.8,animation:"sheen 2.5s var(--soft-steps) infinite"}} />
    <div style={{position:"absolute",top:0,left:0,width:26,height:26,borderTopLeftRadius:"calc(var(--window) - 1px)",borderTop:"1px solid rgba(136,255,0,0.6)",borderLeft:"1px solid rgba(136,255,0,0.6)"}} />
    <div style={{position:"absolute",bottom:0,right:0,width:26,height:26,borderBottomRightRadius:"calc(var(--window) - 1px)",borderBottom:"1px solid rgba(170,255,30,0.5)",borderRight:"1px solid rgba(170,255,30,0.5)"}} />
    {children}
  </div>
);

export const AuthTitle = ({ text }) => (
  <div style={{
    fontFamily:"'Orbitron',sans-serif", fontSize:15, fontWeight:900,
    letterSpacing:5, marginBottom:6, textTransform:"uppercase",
    background:"linear-gradient(155deg,#ffffff,#aaffee,#88ff00)",
    WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent",
    filter:"drop-shadow(0 0 10px rgba(136,255,0,0.6))"
  }}>{text}</div>
);

export const AuthField = ({ label, type, value, onChange, onEnter }) => (
  <div style={{marginBottom:12}}>
    <div className="form-label" style={{marginBottom:5}}>{label}</div>
    <input
      type={type || "text"} value={value}
      onChange={e => onChange(e.target.value)}
      onKeyDown={e => e.key === "Enter" && onEnter && onEnter()}
      style={{width:"100%", boxSizing:"border-box"}}
    />
  </div>
);

// ─── ADMIN PANEL ─────────────────────────────────────────────────────────────
export function AuthScreen({ onAuth }) {
  const [mode, setMode]           = useState(() => {
    // If URL has ?reset=TOKEN, go straight to reset mode
    const params = new URLSearchParams(window.location.search);
    if (params.get("verify")) return "verifying";
    return params.get("reset") ? "reset" : "welcome";
  });
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName]   = useState("");
  const [email, setEmail]         = useState("");
  const [password, setPassword]   = useState("");
  const [confirm, setConfirm]     = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileRef = useRef(null);
  const [error, setError]         = useState("");
  const [loading, setLoading]     = useState(false);
  const [forgotSent, setForgotSent] = useState(false);
  const [pendingEmail, setPendingEmail] = useState(""); // set after register
  const [resendSent, setResendSent] = useState(false);

  // Load Turnstile script when register mode is active
  useEffect(() => {
    if (mode !== "register") return;
    if (document.getElementById("turnstile-script")) return;
    const s = document.createElement("script");
    s.id = "turnstile-script";
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    s.async = true;
    document.head.appendChild(s);
  }, [mode]);

  // Render Turnstile widget when ref is available and script is loaded
  useEffect(() => {
    if (mode !== "register" || !turnstileRef.current) return;
    const render = () => {
      if (!window.turnstile || turnstileRef.current?.childElementCount > 0) return;
      window.turnstile.render(turnstileRef.current, {
        sitekey: "0x4AAAAAADdrJR1dx0gV2fwB",
        theme: "dark",
        callback: (token) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(""),
        "error-callback": () => setTurnstileToken(""),
      });
    };
    // Script may not be loaded yet — poll briefly
    const id = setInterval(() => { if (window.turnstile) { render(); clearInterval(id); } }, 200);
    return () => clearInterval(id);
  }, [mode, turnstileRef.current]);
  useEffect(() => {
    if (mode !== "verifying") return;
    const token = new URLSearchParams(window.location.search).get("verify");
    if (!token) { setMode("login"); return; }
    api.verifyEmail(token).then(data => {
      window.history.replaceState({}, "", window.location.pathname);
      if (data.error) { setError(data.error); setMode("login"); return; }
      api.setToken(data.token);
      onAuth(data.user);
    }).catch(() => { setError("Verification failed. Please try again."); setMode("login"); });
  }, []);

  const reset = () => {
    setFirstName(""); setLastName(""); setEmail("");
    setPassword(""); setConfirm(""); setTurnstileToken(""); setError(""); setForgotSent(false);
    setResendSent(false);
    if (window.turnstile && turnstileRef.current) window.turnstile.reset(turnstileRef.current);
  };

  const switchMode = (m) => { reset(); setMode(m); };

  const handleForgot = async () => {
    setError("");
    if (!email.trim()) { setError("Please enter your email address."); return; }
    setLoading(true);
    try {
      await api.forgotPassword({ email });
      setForgotSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    setError("");
    if (password.length < 8) { setError("Password must be at least 8 characters."); return; }
    if (password !== confirm) { setError("Passwords do not match."); return; }
    const token = new URLSearchParams(window.location.search).get("reset");
    if (!token) { setError("Invalid or expired reset link."); return; }
    setLoading(true);
    try {
      await api.resetPassword({ token, password });
      // Clear the token from URL and go to login
      window.history.replaceState({}, "", window.location.pathname);
      switchMode("login");
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async () => {
    setError("");
    if (!email.trim() || !password) { setError("Please enter your email and password."); return; }
    setLoading(true);
    try {
      const data = await api.login({ email, password });
      if (data.unverified) {
        setPendingEmail(data.email || email.trim());
        setMode("pending");
        return;
      }
      if (data.error) { setError(data.error); return; }
      api.setToken(data.token);
      onAuth(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    setError("");
    if (!firstName.trim() || !lastName.trim()) { setError("Please enter your first and last name."); return; }
    if (!email.trim()) { setError("Please enter your email address."); return; }
    if (password.length < 8) { setError("Password must be at least 8 characters."); return; }
    if (password !== confirm) { setError("Passwords do not match."); return; }
    if (!turnstileToken) { setError("Please complete the CAPTCHA."); return; }
    setLoading(true);
    try {
      const data = await api.register({ firstName, lastName, email, password, turnstileToken });
      if (data.error) { setError(data.error); return; }
      setPendingEmail(data.email || email.trim());
      setMode("pending");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResendSent(false);
    try {
      await api.resendVerification({ email: pendingEmail });
      setResendSent(true);
    } catch(e) {}
  };

  return (
    <div className="onboard-wrap">
      <BladeRingsCanvas />
      <Floor />
      <div className="onboard-grid-fog" />

      {/* Title fixed near top of screen — matches main app logo style */}
      <div className="onboard-title">
        <div style={{
          fontFamily:"'Orbitron',sans-serif", fontWeight:900, textTransform:"uppercase",
          background:"linear-gradient(155deg,#ffffff 0%,#eeffcc 30%,#aaff44 60%,#66dd00 85%,#338800 100%)",
          WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent", backgroundClip:"text",
          filter:"drop-shadow(0 0 14px rgba(136,255,0,0.5))",
          lineHeight:1.15,
        }}>
          <span style={{display:"block", fontSize:22, letterSpacing:5}}>BROS OF ST.</span>
          <span style={{display:"block", fontSize:22, letterSpacing:10.5}}>HYACINTH</span>
        </div>
      </div>

      {/* Fixed glowing bar at top of scroll zone */}
      <div className="onboard-scroll-bar" />

      {/* Scroll container starting 44% down */}
      <div className="onboard-scroll">
        <div style={{width:"100%",maxWidth:400}}>

        {/* VERIFYING */}
        {mode === "verifying" && (
          <AuthCard>
            <AuthTitle text="Verifying" />
            <div style={{color:"var(--muted)",fontSize:13,textAlign:"center",letterSpacing:1}}>
              {error || "Verifying your email address…"}
            </div>
          </AuthCard>
        )}

        {/* PENDING VERIFICATION */}
        {mode === "pending" && (
          <AuthCard>
            <AuthTitle text="Check Your Email" />
            <div style={{color:"var(--muted)",fontSize:13,marginBottom:20,textAlign:"center",lineHeight:1.7}}>
              We sent a verification link to<br/>
              <span style={{color:"var(--accent)",fontFamily:"'Orbitron',sans-serif",fontSize:12}}>{pendingEmail}</span>
              <br/><br/>
              Click the link in the email to activate your account.
            </div>
            {resendSent
              ? <div style={{color:"var(--accent)",fontSize:12,textAlign:"center",marginBottom:12}}>✓ Verification email resent.</div>
              : <button className="btn" style={{width:"100%",justifyContent:"center",marginBottom:10}} onClick={handleResend}>Resend Email</button>
            }
            <button className="btn" style={{width:"100%",justifyContent:"center"}} onClick={() => switchMode("login")}>Back to Login</button>
          </AuthCard>
        )}

        {/* WELCOME */}
        {mode === "welcome" && (
          <AuthCard>
            <AuthTitle text="Welcome" />
            <div style={{color:"var(--muted)",fontSize:12,marginBottom:28,letterSpacing:1,fontFamily:"'Orbitron',sans-serif",textTransform:"uppercase"}}>
              Choose an option to continue
            </div>
            <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",padding:"13px 20px",marginBottom:10}}
              onClick={() => switchMode("login")}>
              LOG IN ›
            </button>
            <button className="btn btn-ghost" style={{width:"100%",justifyContent:"center",padding:"13px 20px"}}
              onClick={() => switchMode("register")}>
              CREATE ACCOUNT ›
            </button>
          </AuthCard>
        )}

        {/* LOGIN */}
        {mode === "login" && (
          <AuthCard>
            <AuthTitle text="Log In" />
            <div style={{color:"var(--muted)",fontSize:11,marginBottom:22,letterSpacing:1,fontFamily:"'Orbitron',sans-serif",textTransform:"uppercase"}}>
              Enter your credentials
            </div>
            <AuthField label="Email" type="email" value={email} onChange={setEmail} />
            <AuthField label="Password" type="password" value={password} onChange={setPassword} onEnter={handleLogin} />
            {error && <div style={{color:"#ff4455",fontSize:12,marginBottom:12,fontWeight:600}}>{error}</div>}
            <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",padding:"13px 20px",marginBottom:10}}
              disabled={loading} onClick={handleLogin}>
              {loading ? "LOGGING IN…" : "LOG IN ›"}
            </button>
            <button className="btn btn-ghost" style={{width:"100%",justifyContent:"center",padding:"10px 20px",fontSize:10,marginBottom:6}}
              onClick={() => switchMode("welcome")}>← BACK</button>
            <button className="btn btn-ghost" style={{width:"100%",justifyContent:"center",padding:"8px 20px",fontSize:10,opacity:0.6}}
              onClick={() => switchMode("forgot")}>Forgot password?</button>
          </AuthCard>
        )}

        {/* FORGOT PASSWORD */}
        {mode === "forgot" && (
          <AuthCard>
            <AuthTitle text="Reset Password" />
            <div style={{color:"var(--muted)",fontSize:11,marginBottom:22,letterSpacing:1,fontFamily:"'Orbitron',sans-serif",textTransform:"uppercase"}}>
              Enter your email address
            </div>
            <AuthField label="Email" type="email" value={email} onChange={setEmail} onEnter={handleForgot} />
            {error && <div style={{color:"#ff4455",fontSize:12,marginBottom:12,fontWeight:600}}>{error}</div>}
            {forgotSent && <div style={{color:"var(--accent)",fontSize:12,marginBottom:12,fontWeight:600}}>
              Reset link sent — check your email.
            </div>}
            <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",padding:"13px 20px",marginBottom:10}}
              disabled={loading || forgotSent} onClick={handleForgot}>
              {loading ? "SENDING…" : forgotSent ? "EMAIL SENT ✓" : "SEND RESET LINK ›"}
            </button>
            <button className="btn btn-ghost" style={{width:"100%",justifyContent:"center",padding:"10px 20px",fontSize:10}}
              onClick={() => switchMode("login")}>← BACK</button>
          </AuthCard>
        )}

        {/* RESET PASSWORD (arrived via email link with ?reset=TOKEN) */}
        {mode === "reset" && (
          <AuthCard>
            <AuthTitle text="New Password" />
            <div style={{color:"var(--muted)",fontSize:11,marginBottom:22,letterSpacing:1,fontFamily:"'Orbitron',sans-serif",textTransform:"uppercase"}}>
              Choose a new password
            </div>
            <AuthField label="New Password (min. 8 characters)" type="password" value={password} onChange={setPassword} />
            <AuthField label="Confirm New Password" type="password" value={confirm} onChange={setConfirm} onEnter={handleReset} />
            {error && <div style={{color:"#ff4455",fontSize:12,marginBottom:12,fontWeight:600}}>{error}</div>}
            <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",padding:"13px 20px",marginBottom:10}}
              disabled={loading} onClick={handleReset}>
              {loading ? "SAVING…" : "SET NEW PASSWORD ›"}
            </button>
          </AuthCard>
        )}

        {/* REGISTER */}
        {mode === "register" && (
          <AuthCard>
            <AuthTitle text="Create Account" />
            <div style={{color:"var(--muted)",fontSize:11,marginBottom:22,letterSpacing:1,fontFamily:"'Orbitron',sans-serif",textTransform:"uppercase"}}>
              Join the brotherhood
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:0}}>
              <AuthField label="First Name" value={firstName} onChange={setFirstName} />
              <AuthField label="Last Name" value={lastName} onChange={setLastName} />
            </div>
            <AuthField label="Email" type="email" value={email} onChange={setEmail} />
            <AuthField label="Password (min. 8 characters)" type="password" value={password} onChange={setPassword} />
            <AuthField label="Confirm Password" type="password" value={confirm} onChange={setConfirm} />

            {/* Cloudflare Turnstile CAPTCHA */}
            <div ref={turnstileRef} style={{marginBottom:18}} />

            {error && <div style={{color:"#ff4455",fontSize:12,marginBottom:12,fontWeight:600}}>{error}</div>}
            <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",padding:"13px 20px",marginBottom:10}}
              disabled={loading} onClick={handleRegister}>
              {loading ? "CREATING ACCOUNT…" : "CREATE ACCOUNT ›"}
            </button>
            <button className="btn btn-ghost" style={{width:"100%",justifyContent:"center",padding:"10px 20px",fontSize:10}}
              onClick={() => switchMode("welcome")}>← BACK</button>
          </AuthCard>
        )}
        </div>
      </div>
    </div>
  );
}
