import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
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
  Menu,
  Moon,
  Search,
  Settings,
  Sparkles,
  Sun,
  Target,
  UserRound,
  X,
} from "lucide-react";
import { cachedApiGet, fetchCachedPdfBlob, getCachedQuery, revokeAuthSession } from "../api";
import { readSession, type NotificationDocument } from "../shared";

export function Logo() {
  return (
    <div className="brand"><img className="brand-image" src="/yukgen-neon-logo.png" alt="Yukgen: Learn, Plan, Achieve" decoding="async" /></div>
  );
}

export function Sidebar({ mobileOpen = false, onClose }: { mobileOpen?: boolean; onClose?: () => void }) {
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
    <aside className={`sidebar${mobileOpen ? " open" : ""}`} aria-label="Main sidebar">
      <div className="sidebar-top-row">
        <Logo />
        {onClose && (
          <button type="button" className="mobile-drawer-close" onClick={onClose} aria-label="Close navigation menu">
            <X size={20} />
          </button>
        )}
      </div>
      <nav className="main-nav" aria-label="Main navigation">
        {links.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} end={to === "/"} onClick={onClose} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
            <Icon size={18} strokeWidth={1.8} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <NavLink to="/profile" onClick={onClose} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}><Settings size={18} /><span>Settings</span></NavLink>
        <NavLink to="/help" onClick={onClose} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}><CircleHelp size={18} /><span>Help & Support</span></NavLink>
      </div>
    </aside>
  );
}

export function Header({ title, onOpenMenu }: { title: string; onOpenMenu?: () => void }) {
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileQuery, setMobileQuery] = useState("");
  const [recentNotifications, setRecentNotifications] = useState<NotificationDocument[]>(
    () => getCachedQuery<{ data: NotificationDocument[] }>("/notifications")?.data.slice(0, 4) ?? [],
  );
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const actionsRef = useRef<HTMLDivElement>(null);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("yukgen-theme") === "dark");
  const session = readSession();
  const userName = session?.user.name ?? "Student";
  const initials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
  const hasUnread = recentNotifications.some((item) => !item.readAt);

  useEffect(() => {
    setProfileOpen(false);
    setNotificationsOpen(false);
    setMobileSearchOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (actionsRef.current && !actionsRef.current.contains(event.target as Node)) {
        setProfileOpen(false);
        setNotificationsOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setProfileOpen(false);
        setNotificationsOpen(false);
        setMobileSearchOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    localStorage.setItem("yukgen-theme", next ? "dark" : "light");
  }

  function handleSearchAction() {
    if (window.matchMedia("(max-width: 768px)").matches) {
      setNotificationsOpen(false);
      setProfileOpen(false);
      setMobileSearchOpen((current) => !current);
      return;
    }
    navigate("/search");
  }

  function submitMobileSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = mobileQuery.trim();
    setMobileSearchOpen(false);
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : "/search");
  }

  function toggleNotifications() {
    const next = !notificationsOpen;
    setProfileOpen(false);
    setMobileSearchOpen(false);
    setNotificationsOpen(next);
    if (next && recentNotifications.length === 0) {
      setNotificationsLoading(true);
      void cachedApiGet<{ data: NotificationDocument[] }>("/notifications")
        .then((result) => setRecentNotifications(result.data.slice(0, 4)))
        .catch(() => undefined)
        .finally(() => setNotificationsLoading(false));
    }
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
      <div className="topbar-left">
        {onOpenMenu && (
          <button
            type="button"
            className="icon-button mobile-menu-button"
            aria-label="Open navigation menu"
            onClick={onOpenMenu}
          >
            <Menu size={20} />
          </button>
        )}
        <h1 className="topbar-title">{title}</h1>
        <NavLink to="/" className="mobile-brand" aria-label="Yukgen Home">Yukgen</NavLink>
      </div>
      <div className="topbar-wordmark" aria-label="Yukgen">Yukgen</div>
      <div className="topbar-actions" ref={actionsRef}>
        <button
          type="button"
          className="icon-button theme-toggle-button"
          aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
          onClick={toggleTheme}
        >
          {darkMode ? <Sun size={19} /> : <Moon size={19} />}
        </button>
        <button
          type="button"
          className="icon-button search-trigger-button"
          aria-label="Search"
          aria-expanded={mobileSearchOpen}
          onClick={handleSearchAction}
        >
          <Search size={19} />
        </button>
        <button
          type="button"
          className="icon-button notification-button"
          aria-label="Notifications"
          aria-expanded={notificationsOpen}
          onClick={toggleNotifications}
        >
          <Bell size={19} />
          {(hasUnread || recentNotifications.length === 0) && <span />}
        </button>
        {notificationsOpen && (
          <div className="header-popover notifications-popover" role="dialog" aria-label="Recent notifications">
            <div className="notifications-popover-head">
              <strong>Notifications</strong>
              <button type="button" className="text-button" onClick={() => { setNotificationsOpen(false); navigate("/notifications"); }}>
                View all
              </button>
            </div>
            {notificationsLoading ? (
              <p className="popover-empty">Loading updates...</p>
            ) : recentNotifications.length === 0 ? (
              <p className="popover-empty">No recent notifications.</p>
            ) : (
              recentNotifications.map((item) => (
                <button
                  type="button"
                  key={item._id}
                  className={item.readAt ? "" : "unread"}
                  onClick={() => {
                    setNotificationsOpen(false);
                    navigate("/notifications");
                  }}
                >
                  {item.title}
                </button>
              ))
            )}
          </div>
        )}
        <div className="profile-wrap">
          <button
            type="button"
            className="profile-button"
            onClick={() => { setNotificationsOpen(false); setProfileOpen((current) => !current); }}
            aria-expanded={profileOpen}
            aria-label="Account menu"
          >
            <div className="avatar">{initials}</div>
            <div className="profile-copy"><strong>{userName}</strong><small>{session?.user.role === "admin" ? "Administrator" : "Student"}</small></div>
            <ChevronDown size={15} className="profile-chevron" />
          </button>
          {profileOpen && (
            <div className="profile-menu" role="menu">
              <div className="profile-menu-user">
                <strong>{userName}</strong>
                <small>{session?.user.email ?? ""}</small>
              </div>
              <button type="button" onClick={() => { setProfileOpen(false); navigate("/profile"); }}><UserRound size={16} /> Profile & Settings</button>
              <button type="button" onClick={() => { toggleTheme(); setProfileOpen(false); }}>
                {darkMode ? <Sun size={16} /> : <Moon size={16} />} {darkMode ? "Light mode" : "Dark mode"}
              </button>
              <button type="button" onClick={() => { setProfileOpen(false); navigate("/help"); }}><CircleHelp size={16} /> Help</button>
              <button type="button" onClick={() => void logout()}><X size={16} /> Sign out</button>
              {logoutError && <p className="auth-error" role="alert">{logoutError}</p>}
            </div>
          )}
        </div>
      </div>
      {mobileSearchOpen && (
        <form className="mobile-search-overlay" onSubmit={submitMobileSearch} role="search">
          <Search size={17} />
          <input
            autoFocus
            type="search"
            value={mobileQuery}
            onChange={(event) => setMobileQuery(event.target.value)}
            placeholder="Search tasks, notes, plans..."
            aria-label="Search Yukgen"
          />
          <button type="button" className="mobile-search-close" onClick={() => setMobileSearchOpen(false)} aria-label="Close search">
            <X size={17} />
          </button>
        </form>
      )}
    </header>
  );
}

export function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileNavOpen(false);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [mobileNavOpen]);

  return (
    <div className="app-shell">
      <Sidebar mobileOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
      {mobileNavOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}
      <main className="main-area">
        <Header title={title} onOpenMenu={() => setMobileNavOpen(true)} />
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
