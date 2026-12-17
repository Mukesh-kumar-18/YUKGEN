import { useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { apiRequest, cachedApiGet, getCachedQuery, invalidateCachedQuery } from "../api";
import { CardSkeletonGrid, Shell } from "../components/Layout";
import {
  dateKey,
  formatStudyGuide,
  generateText,
  getSubjectRequestError,
  toSubjectCard,
  type StudyPlanDocument,
  type SubjectCard,
  type SubjectDocument,
} from "../shared";

export default function PlannerPage() {
  const cachedSubjects = getCachedQuery<{ data: SubjectDocument[] }>("/subjects?limit=100");
  const cachedPlans = getCachedQuery<{ data: StudyPlanDocument[] }>("/study-plans?limit=100");
  const initialPlan = useMemo(() => cachedPlans?.data[0] ?? null, [cachedPlans]);

  const [goal, setGoal] = useState("Study goals");
  const [startDate, setStartDate] = useState(dateKey(new Date()));
  const [endDate, setEndDate] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    return dateKey(date);
  });
  const [dailyTime, setDailyTime] = useState("1");
  const [subjects, setSubjects] = useState<string[]>([]);
  const [subjectOptions, setSubjectOptions] = useState<SubjectCard[]>(() => cachedSubjects?.data.map(toSubjectCard) ?? []);
  const [currentPlan, setCurrentPlan] = useState<StudyPlanDocument | null>(initialPlan);
  const [planText, setPlanText] = useState(initialPlan?.summary ?? "");
  const [loading, setLoading] = useState(false);
  const [loadingSavedData, setLoadingSavedData] = useState(!cachedPlans);
  const [error, setError] = useState("");
  const plannedMinutes = currentPlan?.sessions.reduce((total, item) => total + (item.durationMinutes ?? 0), 0) ?? 0;

  useEffect(() => {
    let active = true;
    void Promise.all([
      cachedApiGet<{ data: SubjectDocument[] }>("/subjects?limit=100"),
      cachedApiGet<{ data: StudyPlanDocument[] }>("/study-plans?limit=100"),
    ])
      .then(([subjectResult, planResult]) => {
        if (!active) return;
        const loadedSubjects = subjectResult.data.map(toSubjectCard);
        setSubjectOptions(loadedSubjects);
        const plan = planResult.data[0] ?? null;
        setCurrentPlan(plan);
        setPlanText(plan?.summary ?? "");
      })
      .catch((requestError: unknown) => {
        if (active && !cachedPlans) setError(getSubjectRequestError(requestError, "Could not load your saved study plans."));
      })
      .finally(() => {
        if (active) setLoadingSavedData(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function toggleSubject(subject: string) {
    setSubjects((current) => current.includes(subject)
      ? current.filter((item) => item !== subject)
      : [...current, subject]);
  }

  async function generatePlan() {
    if (!goal.trim() || !startDate || !endDate || endDate < startDate || loading) return;
    setLoading(true);
    setError("");
    setPlanText("");
    try {
      const text = await generateText(
        `Create a realistic daily study plan for: ${goal}. Date range: ${startDate} to ${endDate}. Daily study time: ${dailyTime} hours. Subjects: ${subjects.join(", ") || "General study"}. Format the result with a short summary and one bullet for each day.`,
        "You are a practical academic study planner. Use concise, actionable language.",
      );
      const start = new Date(`${startDate}T00:00:00`);
      const end = new Date(`${endDate}T00:00:00`);
      const subjectNames = subjects.length ? subjects : ["General study"];
      const sessions: StudyPlanDocument["sessions"] = [];
      for (const date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
        sessions.push({
          date: dateKey(date),
          subject: subjectNames[sessions.length % subjectNames.length],
          activity: goal.trim(),
          durationMinutes: Number(dailyTime) * 60,
        });
      }
      const saved = await apiRequest<StudyPlanDocument>("/study-plans/generate", {
        method: "POST",
        body: JSON.stringify({
          title: goal.trim(),
          startDate: new Date(`${startDate}T00:00:00`).toISOString(),
          endDate: new Date(`${endDate}T00:00:00`).toISOString(),
          sessions,
          summary: formatStudyGuide(text),
        }),
      });
      invalidateCachedQuery("/study-plans");
      setCurrentPlan(saved);
      setPlanText(saved.summary ?? "");
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not generate and save this study plan."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Shell title="AI Planner">
      <section className="feature-heading">
        <div><p className="eyebrow">PERSONALIZED WITH AI</p><h2>AI Study Planner</h2><p className="muted">Turn your deadlines into a realistic study plan.</p></div>
      </section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="planner-layout">
        <article className="panel planner-form">
          <div className="planner-icon"><Sparkles size={22} /></div>
          <h3>Build a new plan</h3>
          <label>What are you preparing for?<input value={goal} onChange={(event) => setGoal(event.target.value)} /></label>
          <div className="form-grid"><label>Start date<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>End date<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label></div>
          <label>Daily study time<select value={dailyTime} onChange={(event) => setDailyTime(event.target.value)}><option value="1">1 hour</option><option value="2">2 hours</option><option value="3">3 hours</option></select></label>
          <label>Study subjects
            <div className="subject-options">{subjectOptions.map((subject) => <button type="button" key={subject.id} className={subjects.includes(subject.name) ? "selected" : ""} onClick={() => toggleSubject(subject.name)}>{subject.name}</button>)}</div>
          </label>
          {subjectOptions.length === 0 && <p className="muted">No saved subjects yet. The plan will use general study time.</p>}
          <button className="primary-button modal-action" onClick={() => void generatePlan()} disabled={loading || !goal.trim() || endDate < startDate}><Sparkles size={16} /> {loading ? "Generating and saving..." : "Generate study plan"}</button>
        </article>
        <article className="panel planner-preview">
          <div className="panel-heading"><div><p className="section-kicker">{currentPlan ? `SAVED PLAN · ${currentPlan.startDate.slice(0, 10)}` : "SAVED PLANS"}</p><h3>{currentPlan?.title ?? "No study plan yet"}</h3></div>{currentPlan && <span className="range-button">{currentPlan.sessions.length} days</span>}</div>
          {loadingSavedData && <CardSkeletonGrid count={1} />}
          {planText && <div className="gemini-result">{planText}</div>}
          <div className="plan-table-scroll">
            <table className="plan-table" aria-label="Demo study plan">
              <thead><tr><th scope="col">Day</th><th scope="col">Subject</th><th scope="col">Activity</th><th scope="col">Duration</th></tr></thead>
              <tbody>
                {(currentPlan?.sessions ?? []).map((item, index) => (
                  <tr key={`${currentPlan?._id}-${index}`}>
                    <td>{item.date ? new Date(`${item.date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "—"}</td>
                    <td><strong>{item.subject ?? "General study"}</strong></td>
                    <td>{item.activity ?? currentPlan?.title}</td>
                    <td>{item.durationMinutes ?? 0} min</td>
                  </tr>
                ))}
              </tbody>
              {currentPlan && <tfoot><tr><th scope="row" colSpan={3}>Planned total</th><td>{plannedMinutes} min</td></tr></tfoot>}
            </table>
          </div>
        </article>
      </section>
    </Shell>
  );
}
