import { useEffect, useState } from "react";
import { Bell, Settings, UserRound } from "lucide-react";
import { apiRequest, cachedApiGet, getCachedQuery, invalidateCachedQuery } from "../api";
import { Shell } from "../components/Layout";
import { getSubjectRequestError, readSession, type ProfileDocument } from "../shared";

export default function ProfilePage() {
  const cachedProfile = getCachedQuery<ProfileDocument>("/profile");
  const [activeTab, setActiveTab] = useState<"Profile" | "Notifications" | "Preferences">("Profile");
  const [notifications, setNotifications] = useState(cachedProfile?.notificationPreferences ?? {
    taskReminders: true,
    studyPlanUpdates: true,
    weeklyProgress: false,
  });
  const [preferences, setPreferences] = useState({
    dailyGoal: String(cachedProfile?.dailyStudyGoalHours ?? 1),
    timezone: cachedProfile?.timezone ?? readSession()?.user.timezone ?? "UTC",
    weekStartsOn: cachedProfile?.weekStartsOn ?? "Monday",
  });
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(!cachedProfile);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const session = readSession();
  const userName = session?.user.name ?? "Student";
  const initials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

  useEffect(() => {
    let active = true;
    void cachedApiGet<ProfileDocument>("/profile")
      .then((profile) => {
        if (!active) return;
        setNotifications(profile.notificationPreferences);
        setPreferences({
          dailyGoal: String(profile.dailyStudyGoalHours),
          timezone: profile.timezone,
          weekStartsOn: profile.weekStartsOn,
        });
      })
      .catch((requestError: unknown) => {
        if (active && !cachedProfile) setError(getSubjectRequestError(requestError, "Could not load your saved profile settings."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function saveSettings() {
    if (activeTab === "Profile" || saving) return;
    setSaving(true);
    setSaved(false);
    setError("");
    const body = activeTab === "Notifications"
      ? { notificationPreferences: notifications }
      : {
          dailyStudyGoalHours: Number(preferences.dailyGoal),
          timezone: preferences.timezone,
          weekStartsOn: preferences.weekStartsOn,
        };
    try {
      await apiRequest<ProfileDocument>("/profile", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      invalidateCachedQuery("/profile");
      setSaved(true);
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not save your settings."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Shell title="Profile & Settings">
      <section className="feature-heading"><div><p className="eyebrow">ACCOUNT</p><h2>Profile & Settings</h2><p className="muted">Manage your personal information and preferences.</p></div></section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="settings-layout">
        <aside className="panel settings-nav">
          {[["Profile", UserRound], ["Notifications", Bell], ["Preferences", Settings]].map(([label, Icon]) => {
            const TabIcon = Icon as typeof UserRound;
            return <button key={String(label)} className={activeTab === label ? "active" : ""} onClick={() => { setActiveTab(label as typeof activeTab); setSaved(false); }}><TabIcon size={16} /> {String(label)}</button>;
          })}
        </aside>
        {activeTab === "Profile" && (
          <article className="panel profile-form settings-panel">
            <div className="settings-panel-heading"><div><p className="section-kicker">ACCOUNT DETAILS</p><h3>Your profile</h3></div><div className="avatar large">{initials}</div></div>
            <div className="profile-detail-list">
              <div><span>Full name</span><strong>{userName}</strong></div>
              <div><span>Email address</span><strong>{session?.user.email ?? "Not available"}</strong></div>
              <div><span>Account type</span><strong>{session?.user.role === "admin" ? "Administrator" : "Student"}</strong></div>
              <div><span>Account ID</span><code>{session?.user.id ?? "Not signed in"}</code></div>
            </div>
          </article>
        )}
        {activeTab === "Notifications" && (
          <article className="panel profile-form settings-panel">
            {loading ? <p className="subject-empty" role="status">Loading notification settings...</p> : <>
            <div className="settings-panel-heading"><div><p className="section-kicker">STAY INFORMED</p><h3>Notification settings</h3><p className="muted">Choose which updates you want to see in Yukgen.</p></div><Bell size={20} /></div>
            <div className="setting-options">
              {([
                ["taskReminders", "Task reminders", "Get a reminder when a task deadline is coming up."],
                ["studyPlanUpdates", "Study plan updates", "See updates when a study plan is created or changed."],
                ["weeklyProgress", "Weekly progress", "Receive a weekly summary of your study activity."],
              ] as const).map(([key, title, description]) => (
                <label className="setting-toggle-row" key={key}>
                  <span><strong>{title}</strong><small>{description}</small></span>
                  <input type="checkbox" checked={notifications[key]} onChange={(event) => { setNotifications((current) => ({ ...current, [key]: event.target.checked })); setSaved(false); }} />
                </label>
              ))}
            </div>
            <button className="primary-button settings-save-button" onClick={() => void saveSettings()} disabled={saving}>{saving ? "Saving..." : "Save notification settings"}</button>
            {saved && <p className="save-confirmation" role="status">Notification settings saved.</p>}
            </>}
          </article>
        )}
        {activeTab === "Preferences" && (
          <article className="panel profile-form settings-panel">
            {loading ? <p className="subject-empty" role="status">Loading study preferences...</p> : <>
            <div className="settings-panel-heading"><div><p className="section-kicker">YOUR WORKSPACE</p><h3>Study preferences</h3><p className="muted">Set defaults for your weekly study routine.</p></div><Settings size={20} /></div>
            <div className="settings-preference-grid">
              <label>Daily study goal<select value={preferences.dailyGoal} onChange={(event) => { setPreferences((current) => ({ ...current, dailyGoal: event.target.value })); setSaved(false); }}><option value="1">1 hour</option><option value="2">2 hours</option><option value="3">3 hours</option></select></label>
              <label>Time zone<select value={preferences.timezone} onChange={(event) => { setPreferences((current) => ({ ...current, timezone: event.target.value })); setSaved(false); }}><option>UTC</option><option>Asia/Kolkata</option><option>America/New_York</option><option>Europe/London</option></select></label>
              <label>Week starts on<select value={preferences.weekStartsOn} onChange={(event) => { setPreferences((current) => ({ ...current, weekStartsOn: event.target.value as "Monday" | "Sunday" })); setSaved(false); }}><option>Monday</option><option>Sunday</option></select></label>
            </div>
            <button className="primary-button settings-save-button" onClick={() => void saveSettings()} disabled={saving}>{saving ? "Saving..." : "Save preferences"}</button>
            {saved && <p className="save-confirmation" role="status">Study preferences saved.</p>}
            </>}
          </article>
        )}
      </section>
    </Shell>
  );
}
