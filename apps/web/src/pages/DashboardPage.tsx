import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarDays, Check, ChevronRight, Clock3, Plus, Sparkles, Target, X } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiRequest, cachedApiGet, getCachedQuery, invalidateCachedQuery } from "../api";
import { CardSkeletonGrid, Shell } from "../components/Layout";
import { getSubjectRequestError, readSession, type DashboardSummary, type DashboardTask, type TaskDocument } from "../shared";

export default function DashboardPage() {
  const initialSummary = useMemo(() => getCachedQuery<DashboardSummary>("/dashboard/summary") ?? null, []);
  const [summary, setSummary] = useState<DashboardSummary | null>(initialSummary);
  const [loading, setLoading] = useState(!initialSummary);
  const [error, setError] = useState("");
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);
  const [isPlannerOpen, setPlannerOpen] = useState(false);
  const navigate = useNavigate();
  const firstName = readSession()?.user.name.split(/\s+/)[0] ?? "there";

  useEffect(() => {
    let active = true;
    if (!summary) setLoading(true);
    setError("");
    void cachedApiGet<DashboardSummary>("/dashboard/summary")
      .then((result) => {
        if (active) setSummary(result);
      })
      .catch((requestError: unknown) => {
        if (active && !summary) setError(getSubjectRequestError(requestError, "Could not load your dashboard."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const hoursLabel = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  const dashboardChartData = useMemo(() => summary?.study.activity.map((day) => ({
    day: new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" }),
    hours: Math.round(day.minutes / 6) / 10,
  })) ?? [], [summary?.study.activity]);

  async function toggleTask(task: DashboardTask) {
    setSavingTaskId(task._id);
    setError("");
    try {
      const updated = await apiRequest<TaskDocument>(`/tasks/${task._id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: task.status === "done" ? "todo" : "done" }),
      });
      invalidateCachedQuery("/tasks");
      invalidateCachedQuery("/dashboard/summary");
      setSummary((current) => {
        if (!current) return current;
        const completedDelta = Number(updated.status === "done") - Number(task.status === "done");
        return {
          ...current,
          taskCounts: {
            ...current.taskCounts,
            completed: current.taskCounts.completed + completedDelta,
            open: current.taskCounts.open - completedDelta,
          },
          recentTasks: current.recentTasks.map((item) => item._id === task._id ? { ...item, status: updated.status } : item),
        };
      });
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not update this task."));
    } finally {
      setSavingTaskId(null);
    }
  }

  return (
    <Shell title="Dashboard">
      <section className="welcome-row">
        <div>
          <p className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
          <h2>Good morning, {firstName}</h2>
          <p className="muted">Ready to make progress on your goals today?</p>
        </div>
        <button className="primary-button" onClick={() => setPlannerOpen(true)}><Sparkles size={17} /> Create study plan</button>
      </section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      {loading && !summary && <CardSkeletonGrid count={3} />}
      {!loading && !summary && !error && <p className="subject-empty">No dashboard data is available yet.</p>}
      {summary && (
        <>
          <section className="stats-grid" aria-label="Study summary">
            <article className="stat-card lavender"><div className="stat-icon"><Clock3 size={20} /></div><div><span>Recorded study time</span><strong>{hoursLabel(summary.study.totalMinutes)}</strong><small>{summary.study.totalSessions} completed sessions</small></div></article>
            <article className="stat-card peach"><div className="stat-icon"><Target size={20} /></div><div><span>Tasks completed</span><strong>{summary.taskCounts.completed}/{summary.taskCounts.total}</strong><small>{summary.taskCounts.open} open tasks</small></div></article>
            <article className="stat-card mint"><div className="stat-icon"><CalendarDays size={20} /></div><div><span>Subjects</span><strong>{summary.subjectCount}</strong><small>{summary.upcomingExams.length} upcoming exams</small></div></article>
          </section>

          <section className="dashboard-grid">
            <article className="panel tasks-panel">
              <div className="panel-heading"><div><p className="section-kicker">MY WORK</p><h3>Tasks & assignments</h3></div><button className="text-button" onClick={() => navigate("/tasks")}>View all <ChevronRight size={15} /></button></div>
              <div className="task-list">
                {summary.recentTasks.map((task) => (
                  <div className={`task-row${task.status === "done" ? " done" : ""}`} key={task._id}>
                    <button className="task-check" disabled={savingTaskId === task._id} onClick={() => void toggleTask(task)} aria-label={`${task.status === "done" ? "Reopen" : "Mark"} ${task.title} ${task.status === "done" ? "" : "complete"}`}>{task.status === "done" && <Check size={13} />}</button>
                    <div className="task-accent" />
                    <div className="task-copy"><strong>{task.title}</strong><span>{task.subjectName}</span></div>
                    <span className="task-due">{task.dueDate ? new Date(`${task.dueDate.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "No due date"}</span>
                  </div>
                ))}
                {summary.recentTasks.length === 0 && <p className="subject-empty">No saved tasks yet.</p>}
              </div>
              <button className="add-button" onClick={() => navigate("/tasks")}><Plus size={16} /> Add new task</button>
            </article>

            <article className="panel schedule-panel">
              <div className="panel-heading"><div><p className="section-kicker">UP NEXT</p><h3>Upcoming exams</h3></div><button className="text-button" onClick={() => navigate("/exams")}>View all <ChevronRight size={15} /></button></div>
              <div className="timeline">
                {summary.upcomingExams.map((exam, index) => (
                  <div className="timeline-row" key={exam._id}>
                    <time>{new Date(exam.scheduledAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</time>
                    <div className={`timeline-card ${["purple", "orange", "blue"][index % 3]}`}><span>{exam.subjectName}</span><strong>{exam.title}</strong><small>{exam.preparationPercent}% prepared</small></div>
                  </div>
                ))}
                {summary.upcomingExams.length === 0 && <p className="muted">No upcoming exams saved.</p>}
              </div>
            </article>
          </section>

          <section className="bottom-grid">
            <article className="panel chart-panel">
              <div className="panel-heading"><div><p className="section-kicker">LAST 7 DAYS</p><h3>Study activity</h3></div><span className="range-button">Hours</span></div>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dashboardChartData} margin={{ left: -22, right: 4, top: 10 }}>
                    <defs><linearGradient id="activity" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6366F1" stopOpacity={0.28}/><stop offset="100%" stopColor="#A78BFA" stopOpacity={0}/></linearGradient></defs>
                    <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                    <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: "#64748B", fontSize: 12 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: "#64748B", fontSize: 12 }} />
                    <Tooltip />
                    <Area type="monotone" dataKey="hours" stroke="#6366F1" strokeWidth={2.5} fill="url(#activity)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </article>
            <article className="panel goal-panel">
              <div className="panel-heading"><div><p className="section-kicker">TASK OVERVIEW</p><h3>Task progress</h3></div></div>
              <div className="goal-content">
                <div className="progress-ring" style={{ "--progress": `${summary.taskCounts.total ? Math.round((summary.taskCounts.completed / summary.taskCounts.total) * 100) : 0}%` } as React.CSSProperties}><div><strong>{summary.taskCounts.total ? Math.round((summary.taskCounts.completed / summary.taskCounts.total) * 100) : 0}%</strong><span>completed</span></div></div>
                <div className="goal-stats"><div><span>Completed</span><strong>{summary.taskCounts.completed}</strong></div><div><span>Open</span><strong>{summary.taskCounts.open}</strong></div></div>
              </div>
            </article>
          </section>
        </>
      )}

      {isPlannerOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setPlannerOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setPlannerOpen(false)} aria-label="Close"><X size={18} /></button>
            <div className="modal-icon"><Sparkles size={22} /></div>
            <h3>Create your study plan</h3><p>Tell Yukgen about your goals and available time.</p>
            <label>What do you want to study?<input defaultValue="Prepare for upcoming exams" /></label>
            <label>Available time<select defaultValue="2"><option value="1">1 hour per day</option><option value="2">2 hours per day</option><option value="3">3 hours per day</option></select></label>
            <button className="primary-button modal-action" onClick={() => { setPlannerOpen(false); navigate("/planner"); }}>Generate plan</button>
          </div>
        </div>
      )}
    </Shell>
  );
}
