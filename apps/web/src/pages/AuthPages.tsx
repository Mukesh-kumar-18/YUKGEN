import { useEffect, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { BookOpen, CalendarDays, Check, Clock3, Moon, Sparkles, Sun, Target } from "lucide-react";
import { ApiError, apiBaseUrl, clearAppCaches, ensureAccessToken, setAccessToken, type AuthUser } from "../api";
import { Logo } from "../components/Layout";
import { seedStudySessions, seedSubjects, seedTasks } from "../data/demoSeed";
import { dateKey, type UserSession } from "../shared";

const chartData = Array.from({ length: 7 }, (_, index) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - 6 + index);
  const key = dateKey(date);
  const minutes = seedStudySessions
    .filter((session) => session.completed && dateKey(new Date(session.startAt)) === key)
    .reduce((total, session) => total + session.durationMinutes, 0);
  return { day: date.toLocaleDateString(undefined, { weekday: "short" }), hours: Math.round(minutes / 6) / 10 };
});

export function Login() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("yukgen-theme") === "dark");

  useEffect(() => {
    let active = true;
    void ensureAccessToken()
      .then(() => {
        if (active) navigate("/", { replace: true });
      })
      .catch((error: unknown) => {
        if (active && !(error instanceof ApiError && error.status === 401)) {
          setErrorMessage("Could not verify your saved session. You can still sign in below.");
        }
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    localStorage.setItem("yukgen-theme", next ? "dark" : "light");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setErrorMessage("");
    try {
      let response: Response;
      try {
        response = await fetch(`${apiBaseUrl}/auth/${mode === "signup" ? "register" : "login"}`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(mode === "signup" ? { name, email, password } : { email, password }),
        });
      } catch {
        throw new Error("Cannot reach Yukgen's API. Start the API server and MongoDB, then try again.");
      }
      const result = await response.json() as {
        token?: string;
        user?: AuthUser;
        error?: { message?: string };
      };
      if (!response.ok) {
        if (mode === "login" && response.status === 401) {
          throw new Error("Email or password is incorrect. If this account came from the earlier demo login, it was saved only in this browser. Choose Create an account and register with the same email and a new password.");
        }
        throw new Error(result.error?.message ?? "Could not authenticate your account.");
      }
      if (!result.token || !result.user?.id) throw new Error("The server returned an invalid account response.");
      clearAppCaches();
      setAccessToken(result.token);
      const session: UserSession = { user: result.user };
      localStorage.setItem("studysync-user", JSON.stringify(session));
      navigate("/");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not authenticate your account.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-brand"><Logo /></div>
      <button className="auth-theme-toggle" type="button" onClick={toggleTheme} aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}>{darkMode ? <Sun size={19} /> : <Moon size={19} />}</button>
      <section className="auth-story">
        <div className="auth-kicker"><Sparkles size={15} /> YOUR STUDY SPACE</div>
        <h2>Make room for <span>big ideas.</span></h2>
        <p>Keep your tasks, notes, and study plans together, so you can focus on what matters next.</p>
        <div className="auth-visual" aria-hidden="true">
          <div className="auth-visual-glow" />
          <div className="auth-visual-main">
            <div className="auth-visual-icon"><BookOpen size={29} /></div>
            <strong>One step at a time</strong>
            <span>Your next great study session starts here.</span>
            <div className="auth-visual-progress"><i /></div>
          </div>
          <div className="auth-float-card auth-float-task"><span><Check size={14} /></span><div><strong>Task complete</strong><small>Chapter review</small></div></div>
          <div className="auth-float-card auth-float-plan"><span><CalendarDays size={15} /></span><div><strong>Study plan</strong><small>Ready when you are</small></div></div>
          <div className="auth-sparkle auth-sparkle-one"><Sparkles size={19} /></div>
          <div className="auth-sparkle auth-sparkle-two"><Sparkles size={13} /></div>
        </div>
      </section>
      <section className="auth-form-side">
        <form className="auth-card" onSubmit={(event) => void submit(event)}>
          <h1>{mode === "signup" ? "Create your account" : "Welcome back"}</h1>
          <p>{mode === "signup" ? "Start organizing your studies in one calm place." : "Sign in to pick up where you left off."}</p>
          {mode === "signup" && <label>Full name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Alex Morgan" required /></label>}
          <label className="auth-email-label">Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="alex@example.com" autoComplete="email" required /></label>
          <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Minimum 10 characters" minLength={mode === "signup" ? 10 : 1} required /></label>
          {errorMessage && <p className="auth-error" role="alert">{errorMessage}</p>}
          <button type="submit" className="primary-button auth-submit" disabled={loading}>{loading ? "Signing in..." : mode === "signup" ? "Create account" : "Sign in"}</button>
          <p className="auth-switch">{mode === "signup" ? "Already have an account?" : "New to Yukgen?"} <button type="button" onClick={() => setMode(mode === "signup" ? "login" : "signup")}>{mode === "signup" ? "Sign in" : "Create an account"}</button></p>
        </form>
      </section>
    </main>
  );
}

export function WelcomePage() {
  const maxActivity = Math.max(...chartData.map((item) => item.hours), 1);
  const completedMinutes = seedStudySessions.filter((item) => item.completed).reduce((total, item) => total + item.durationMinutes, 0);
  const studyHours = `${Math.floor(completedMinutes / 60)}h ${completedMinutes % 60}m`;
  const completedTasks = seedTasks.filter((task) => task.done).length;
  return (
    <main className="welcome-page">
      <header className="welcome-nav"><Logo /><div className="welcome-nav-actions"><NavLink to="/login" className="text-button">Sign in</NavLink><NavLink to="/login" className="primary-button">Get started</NavLink></div></header>
      <section className="welcome-hero">
        <div className="welcome-copy">
          <p className="eyebrow">YUKGEN WORKSPACE</p>
          <h1>Plan clearly. Learn steadily. <span>Stay calm.</span></h1>
          <p className="muted">Plan assignments, prepare for exams, organize notes, and turn study sessions into measurable progress.</p>
          <div className="welcome-actions"><NavLink to="/login" className="primary-button">Start studying</NavLink><NavLink to="/login" className="secondary-button">Open workspace</NavLink></div>
        </div>
        <div className="welcome-preview">
          <div className="panel preview-card">
            <p className="preview-label">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }).toUpperCase()}</p>
            <h2>{seedSubjects.length} subjects, one study space</h2>
            <div className="preview-cards">
              <div><Clock3 size={16} /><span>Recorded study time</span><strong>{studyHours}</strong></div>
              <div><Target size={16} /><span>Tasks completed</span><strong>{completedTasks} / {seedTasks.length}</strong></div>
              <div><CalendarDays size={16} /><span>Study subjects</span><strong>{seedSubjects.length}</strong></div>
            </div>
            <div className="preview-chart">
              <span>Study activity</span>
              <div className="preview-bars">
                {chartData.map((item) => (
                  <i key={item.day} style={{ height: `${Math.max(8, item.hours / maxActivity * 100)}%` }} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
