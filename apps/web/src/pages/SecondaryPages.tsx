import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { BookOpen, CalendarDays, Check, ChevronRight, CircleHelp, Search, Sparkles, X } from "lucide-react";
import { apiRequest, cachedApiGet, getCachedQuery, invalidateCachedQuery } from "../api";
import { CardSkeletonGrid, Shell } from "../components/Layout";
import {
  getSubjectRequestError,
  type EventDocument,
  type ExamDocument,
  type NoteDocument,
  type NotificationDocument,
  type StudyPlanDocument,
  type SubjectDocument,
  type TaskDocument,
} from "../shared";

export function HelpPage() {
  const questions = ["How do I create a study plan?", "How are my tasks organized?", "Can I upload PDF notes?", "How do I change my daily goal?"];
  const [openQuestion, setOpenQuestion] = useState<string | null>(null);
  const [contacted, setContacted] = useState(false);
  return (
    <Shell title="Help & Support">
      <section className="feature-heading"><div><p className="eyebrow">SUPPORT CENTER</p><h2>How can we help?</h2><p className="muted">Find answers or reach out to the Yukgen team.</p></div></section>
      <section className="help-layout"><article className="panel faq-panel"><h3>Frequently asked questions</h3>{questions.map((question) => <div className="faq-item" key={question}><button className="faq-row" onClick={() => setOpenQuestion(openQuestion === question ? null : question)}><span>{question}</span><ChevronRight size={16} /></button>{openQuestion === question && <p>This is handled from your Yukgen workspace. Open the relevant page from the left navigation to manage it.</p>}</div>)}</article><article className="panel support-card"><div className="support-icon"><CircleHelp size={24} /></div><h3>Need more help?</h3><p>{contacted ? "Support request submitted. We will reply soon." : "Our support team typically replies within one business day."}</p><button className="primary-button" onClick={() => setContacted(true)}>{contacted ? "Request sent" : "Contact support"}</button></article></section>
    </Shell>
  );
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [category, setCategory] = useState("All");
  const [records, setRecords] = useState<Array<{ id: string; title: string; type: string; subject: string; to: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      cachedApiGet<{ data: TaskDocument[] }>("/tasks?limit=100"),
      cachedApiGet<{ data: NoteDocument[] }>("/notes?limit=100"),
      cachedApiGet<{ data: EventDocument[] }>("/events?limit=100"),
      cachedApiGet<{ data: ExamDocument[] }>("/exams?limit=100"),
      cachedApiGet<{ data: StudyPlanDocument[] }>("/study-plans?limit=100"),
      cachedApiGet<{ data: SubjectDocument[] }>("/subjects?limit=100"),
    ])
      .then(([taskResult, noteResult, eventResult, examResult, planResult, subjectResult]) => {
        if (!active) return;
        const subjectsById = new Map(subjectResult.data.map((subject) => [subject._id, subject.name]));
        setRecords([
          ...taskResult.data.map((task) => ({ id: task._id, title: task.title, type: "Task", subject: subjectsById.get(task.subjectId ?? "") ?? "General", to: "/tasks" })),
          ...noteResult.data.map((note) => ({ id: note._id, title: note.title, type: "Note", subject: subjectsById.get(note.subjectId ?? "") ?? "General", to: "/notes" })),
          ...eventResult.data.map((event) => ({ id: event._id, title: event.title, type: "Event", subject: subjectsById.get(event.subjectId ?? "") ?? "General", to: "/calendar" })),
          ...examResult.data.map((exam) => ({ id: exam._id, title: exam.title, type: "Exam", subject: subjectsById.get(exam.subjectId) ?? "General", to: "/exams" })),
          ...planResult.data.map((plan) => ({ id: plan._id, title: `Study plan · ${plan.title}`, type: "Study plan", subject: plan.sessions.map((item) => item.subject ?? "").filter(Boolean).join(", "), to: "/planner" })),
        ]);
      })
      .catch((requestError: unknown) => {
        if (active) setError(getSubjectRequestError(requestError, "Could not load saved items for search."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const results = records.filter((record) => {
    const matchesText = !normalizedQuery
      || `${record.title} ${record.type} ${record.subject}`.toLowerCase().includes(normalizedQuery);
    const matchesCategory = category === "All" || record.type === category;
    return matchesText && matchesCategory;
  });

  function updateQuery(value: string) {
    setQuery(value);
    setParams(value ? { q: value } : {});
  }

  return (
    <Shell title="Search">
      <section className="feature-heading">
        <div><p className="eyebrow">WORKSPACE SEARCH</p><h2>Search</h2><p className="muted">Find tasks, notes, study plans, and calendar events.</p></div>
      </section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="search-page-panel panel">
        <div className="search-page-input">
          <Search size={20} />
          <input
            autoFocus
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            placeholder="Search Yukgen..."
          />
          {query && <button onClick={() => updateQuery("")} aria-label="Clear search"><X size={16} /></button>}
        </div>
        <div className="search-filters">
          {["All", "Task", "Note", "Study plan", "Event", "Exam"].map((item) => (
            <button key={item} className={category === item ? "active" : ""} onClick={() => setCategory(item)}>{item}</button>
          ))}
        </div>
      </section>
      <section className="panel search-results">
        <div className="search-results-heading">
          <strong>{normalizedQuery ? `Results for "${query}"` : "Recent items"}</strong>
          <span>{results.length} found</span>
        </div>
        {loading ? <CardSkeletonGrid count={2} /> : results.length === 0 ? (
          <div className="search-empty"><CircleHelp size={28} /><h3>No results found</h3><p>Try a different search term or category.</p></div>
        ) : results.map((result) => (
          <button className="search-result-row" key={`${result.type}-${result.id}`} onClick={() => navigate(result.to)}>
            <div className="search-result-icon">
              {result.type === "Task" ? <Check size={17} /> : result.type === "Note" ? <BookOpen size={17} /> : result.type === "Event" || result.type === "Exam" ? <CalendarDays size={17} /> : <Sparkles size={17} />}
            </div>
            <div><strong>{result.title}</strong><span>{result.type} · {result.subject}</span></div>
            <ChevronRight size={16} />
          </button>
        ))}
      </section>
    </Shell>
  );
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const cachedNotifications = getCachedQuery<{ data: NotificationDocument[] }>("/notifications");
  const [notifications, setNotifications] = useState<NotificationDocument[]>(cachedNotifications?.data ?? []);
  const [loading, setLoading] = useState(!cachedNotifications);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void cachedApiGet<{ data: NotificationDocument[] }>("/notifications")
      .then((result) => {
        if (active) setNotifications(result.data);
      })
      .catch((requestError: unknown) => {
        if (active && !cachedNotifications) setError(getSubjectRequestError(requestError, "Could not load notifications."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function openNotification(item: NotificationDocument) {
    if (!item.readAt) {
      try {
        const updated = await apiRequest<NotificationDocument>(`/notifications/${item._id}/read`, { method: "PATCH" });
        invalidateCachedQuery("/notifications");
        setNotifications((current) => current.map((notification) => notification._id === item._id ? updated : notification));
      } catch (requestError) {
        setError(getSubjectRequestError(requestError, "Could not mark this notification as read."));
        return;
      }
    }
    const title = item.title.toLowerCase();
    navigate(title.includes("exam") ? "/exams" : title.includes("plan") ? "/planner" : "/tasks");
  }

  async function markAllAsRead() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest<{ updated: number }>("/notifications/read-all", { method: "PATCH" });
      invalidateCachedQuery("/notifications");
      const readAt = new Date().toISOString();
      setNotifications((current) => current.map((item) => item.readAt ? item : { ...item, readAt }));
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not mark notifications as read."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Shell title="Notifications">
      <section className="feature-heading">
        <div><p className="eyebrow">UPDATES</p><h2>Notifications</h2><p className="muted">Stay informed about assignments and study sessions.</p></div>
        <button className="secondary-button" onClick={() => void markAllAsRead()} disabled={saving}>{saving ? "Saving..." : "Mark all as read"}</button>
      </section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="panel notifications-page">
        {loading ? <CardSkeletonGrid count={2} />
          : notifications.length === 0 ? <p className="subject-empty">No saved notifications.</p>
            : notifications.map((item) => (
            <button className={`notification-row${item.readAt ? "" : " unread"}`} key={item._id} onClick={() => void openNotification(item)}>
              <div className="notification-icon">
                {item.title.toLowerCase().includes("task") ? <Check size={18} /> : item.title.toLowerCase().includes("exam") ? <CalendarDays size={18} /> : <Sparkles size={18} />}
              </div>
              <div className="notification-copy"><strong>{item.title}</strong><span>{item.message}</span></div>
              <time>{new Date(item.createdAt).toLocaleDateString()}</time>
              {!item.readAt && <i aria-label="Unread" />}
              <ChevronRight size={16} />
            </button>
          ))}
      </section>
    </Shell>
  );
}
