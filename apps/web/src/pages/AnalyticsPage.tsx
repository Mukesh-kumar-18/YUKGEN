import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, Clock3, Target } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cachedApiGet, getCachedQuery } from "../api";
import { CardSkeletonGrid, Shell } from "../components/Layout";
import { getSubjectRequestError, type AnalyticsReport } from "../shared";

export default function AnalyticsPage() {
  const [range, setRange] = useState("Last 30 days");
  const ranges = ["Last 7 days", "Last 30 days", "Last 90 days"];
  const days = Number(range.match(/\d+/)?.[0] ?? 30);
  const queryPath = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - days + 1);
    return `/analytics/productivity?start=${encodeURIComponent(start.toISOString())}`;
  }, [days]);

  const [report, setReport] = useState<AnalyticsReport | null>(() => getCachedQuery<AnalyticsReport>(queryPath) ?? null);
  const [loading, setLoading] = useState(!report);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const cached = getCachedQuery<AnalyticsReport>(queryPath);
    if (cached) {
      setReport(cached);
      setLoading(false);
    } else {
      setReport(null);
      setLoading(true);
    }
    setError("");
    void cachedApiGet<AnalyticsReport>(queryPath)
      .then((result) => {
        if (active) setReport(result);
      })
      .catch((requestError: unknown) => {
        if (active && !cached) setError(getSubjectRequestError(requestError, "Could not load analytics."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [queryPath]);

  const analyticsData = useMemo(() => report?.activity.map((day) => ({
    day: new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    hours: Math.round(day.minutes / 6) / 10,
  })) ?? [], [report?.activity]);
  const formatMinutes = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  const activityTickInterval = Math.max(0, Math.ceil(analyticsData.length / 8) - 1);

  return (
    <Shell title="Analytics">
      <section className="feature-heading"><div><p className="eyebrow">PERFORMANCE</p><h2>Analytics</h2><p className="muted">Based on your saved tasks, study sessions, and quiz attempts.</p></div><button className="secondary-button" onClick={() => setRange((current) => ranges[(ranges.indexOf(current) + 1) % ranges.length])}>{range} <ChevronDown size={14} /></button></section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      {loading && !report && <CardSkeletonGrid count={3} />}
      {!loading && !report && !error && <p className="subject-empty">No analytics data is available yet.</p>}
      {report && (
        <>
          <section className="stats-grid">
            <article className="stat-card lavender"><div className="stat-icon"><Clock3 size={20} /></div><div><span>Study time</span><strong>{formatMinutes(report.summary.studyMinutes)}</strong><small>{report.summary.completedSessions} sessions · {range}</small></div></article>
            <article className="stat-card peach"><div className="stat-icon"><Check size={20} /></div><div><span>Tasks completed</span><strong>{report.summary.completedTasks}/{report.summary.totalTasks}</strong><small>All-time completion: {report.summary.taskCompletionPercent}%</small></div></article>
            <article className="stat-card mint"><div className="stat-icon"><Target size={20} /></div><div><span>Average quiz score</span><strong>{report.summary.averageQuizScore === null ? "—" : `${report.summary.averageQuizScore}%`}</strong><small>{report.summary.quizAttempts ? `${report.summary.quizAttempts} attempts · ${range}` : "No quiz attempts in this range"}</small></div></article>
          </section>
          <section className="analytics-grid">
            <article className="panel chart-panel"><div className="panel-heading"><div><p className="section-kicker">PRODUCTIVITY · {range.toUpperCase()}</p><h3>Study time</h3></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={analyticsData}><defs><linearGradient id="analytics" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6366F1" stopOpacity={0.28}/><stop offset="100%" stopColor="#A78BFA" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="var(--border-subtle)" vertical={false}/><XAxis dataKey="day" interval={activityTickInterval} minTickGap={20} axisLine={false} tickLine={false}/><YAxis axisLine={false} tickLine={false}/><Tooltip/><Area type="monotone" dataKey="hours" stroke="#6366F1" strokeWidth={2.5} fill="url(#analytics)"/></AreaChart></ResponsiveContainer></div></article>
            <article className="panel subject-breakdown"><div className="panel-heading"><div><p className="section-kicker">BY SUBJECT</p><h3>Task progress</h3></div></div>
              {report.subjects.length === 0 ? <p className="subject-empty">No subjects saved yet.</p> : report.subjects.map((subject) => (
                <div className="breakdown-row" key={subject.id} title={`${subject.studyMinutes} study minutes`}>
                  <span>{subject.name}</span>
                  <div><i style={{ width: `${subject.taskCompletionPercent}%`, background: subject.color }} /></div>
                  <strong>{subject.tasksCompleted}/{subject.tasksTotal}</strong>
                </div>
              ))}
            </article>
          </section>
        </>
      )}
    </Shell>
  );
}
