import { useEffect, useRef, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  LayoutDashboard,
  Library,
  Moon,
  Search,
  Settings,
  Sparkles,
  Sun,
  Target,
  UserRound,
  X,
} from "lucide-react";
import { fetchCachedPdfBlob, revokeAuthSession } from "../api";
import { readSession } from "../shared";

export function Logo() {
  return (
    <div className="brand"><img className="brand-image" src="/yukgen-neon-logo.png" alt="Yukgen: Learn, Plan, Achieve" decoding="async" /></div>
  );
}

export function Sidebar() {
  const links = [
    ["/", "Dashboard", LayoutDashboard],
    ["/tasks", "Tasks", Check],
    ["/calendar", "Calendar", CalendarDays],
    ["/exams", "Exams", Target],
    ["/planner", "AI Planner", Sparkles],
    ["/focus", "Focus Mode", Clock3],
    ["/subjects", "Subjects", Library],
    ["/notes", "Notes", BookOpen],
    ["/analytics", "Analytics", BarChart3],
  ] as const;

  return (
    <aside className="sidebar">
      <Logo />
      <nav className="main-nav" aria-label="Main navigation">
        {links.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
            <Icon size={18} strokeWidth={1.8} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <NavLink to="/profile" className="nav-link"><Settings size={18} /><span>Settings</span></NavLink>
        <NavLink to="/help" className="nav-link"><CircleHelp size={18} /><span>Help & Support</span></NavLink>
      </div>
    </aside>
  );
}

export function Header({ title }: { title: string }) {
  const [open, setOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const navigate = useNavigate();
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("yukgen-theme") === "dark");
  const session = readSession();
  const userName = session?.user.name ?? "Student";
  const initials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    localStorage.setItem("yukgen-theme", next ? "dark" : "light");
  }

  async function logout() {
    setLogoutError("");
    try {
      await revokeAuthSession();
      navigate("/login", { replace: true });
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : "Could not sign out. Please try again.");
    }
  }

  return (
    <header className="topbar">
      <h1>{title}</h1>
      <div className="topbar-wordmark" aria-label="Yukgen">Yukgen</div>
      <div className="topbar-actions">
        <button className="icon-button" aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleTheme}>{darkMode ? <Sun size={19} /> : <Moon size={19} />}</button>
        <button className="icon-button" aria-label="Search" onClick={() => navigate("/search")}><Search size={19} /></button>
        <button className="icon-button notification-button" aria-label="Notifications" onClick={() => navigate("/notifications")}><Bell size={19} /><span /></button>
        <div className="profile-wrap">
          <button className="profile-button" onClick={() => setOpen(!open)} aria-expanded={open}>
            <div className="avatar">{initials}</div>
            <div className="profile-copy"><strong>{userName}</strong><small>{session?.user.role === "admin" ? "Administrator" : "Student"}</small></div>
            <ChevronDown size={15} />
          </button>
          {open && (
            <div className="profile-menu">
              <button onClick={() => navigate("/profile")}><UserRound size={16} /> Profile</button>
              <button onClick={() => void logout()}><X size={16} /> Sign out</button>
              {logoutError && <p className="auth-error" role="alert">{logoutError}</p>}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main-area">
        <Header title={title} />
        <div className="page-content">{children}</div>
      </main>
    </div>
  );
}

export function PageSkeleton({ title = "Loading" }: { title?: string }) {
  return (
    <Shell title={title}>
      <div className="skeleton-stack" aria-busy="true" aria-label="Loading page content">
        <div className="skeleton-bar skeleton-heading" />
        <div className="skeleton-grid">
          <div className="skeleton-card" />
          <div className="skeleton-card" />
          <div className="skeleton-card" />
        </div>
        <div className="skeleton-panel" />
      </div>
    </Shell>
  );
}

export function CardSkeletonGrid({ count = 3 }: { count?: number }) {
  return (
    <div className="skeleton-grid" aria-busy="true" aria-label="Loading items">
      {Array.from({ length: count }, (_, idx) => (
        <div className="skeleton-card" key={idx} />
      ))}
    </div>
  );
}

export function PdfThumbnail({ pdfId }: { pdfId: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    let objectUrl: string | null = null;
    void fetchCachedPdfBlob(pdfId)
      .then((file) => {
        if (file && active) {
          objectUrl = URL.createObjectURL(file);
          setUrl(objectUrl);
        }
      })
      .catch((error: unknown) => console.error("Could not load PDF thumbnail", error));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [pdfId, visible]);

  return (
    <div ref={containerRef} className="pdf-thumbnail-wrap">
      {url
        ? <iframe className="pdf-thumbnail-frame" loading="lazy" title="PDF first page preview" src={`${url}#page=1&toolbar=0&navpanes=0`} tabIndex={-1} />
        : <div className="note-preview"><BookOpen size={25} /><span>PDF document</span></div>}
    </div>
  );
}
