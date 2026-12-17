import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { apiRequest, cachedApiGet, getCachedQuery, invalidateCachedQuery } from "../api";
import { CardSkeletonGrid, Shell } from "../components/Layout";
import {
  dateKey,
  getSubjectRequestError,
  toExamCard,
  toSubjectCard,
  type ExamCard,
  type ExamDocument,
  type SubjectCard,
  type SubjectDocument,
} from "../shared";

export default function ExamsPage() {
  const cachedExams = getCachedQuery<{ data: ExamDocument[] }>("/exams?limit=100");
  const cachedSubjects = getCachedQuery<{ data: SubjectDocument[] }>("/subjects?limit=100");
  const initialSubjects = useMemo(() => cachedSubjects?.data.map(toSubjectCard) ?? [], [cachedSubjects]);

  const [exams, setExams] = useState<ExamCard[]>(() => cachedExams?.data.map((exam) => toExamCard(exam, initialSubjects)) ?? []);
  const [subjects, setSubjects] = useState<SubjectCard[]>(initialSubjects);
  const [loading, setLoading] = useState(!cachedExams);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [scheduledDate, setScheduledDate] = useState(dateKey(new Date()));
  const [topicsText, setTopicsText] = useState("");
  const [preparationPercent, setPreparationPercent] = useState("0");
  const [status, setStatus] = useState<ExamDocument["status"]>("upcoming");
  const saveLock = useRef(false);

  useEffect(() => {
    let active = true;
    if (!cachedExams) setLoading(true);
    setError("");
    void Promise.all([
      cachedApiGet<{ data: ExamDocument[] }>("/exams?limit=100"),
      cachedApiGet<{ data: SubjectDocument[] }>("/subjects?limit=100"),
    ])
      .then(([examResult, subjectResult]) => {
        if (!active) return;
        const loadedSubjects = subjectResult.data.map(toSubjectCard);
        setSubjects(loadedSubjects);
        setExams(examResult.data.map((exam) => toExamCard(exam, loadedSubjects)));
      })
      .catch((requestError: unknown) => {
        if (active && !cachedExams) setError(getSubjectRequestError(requestError, "Could not load exams."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function resetForm() {
    setEditingId(null);
    setTitle("");
    setSubjectId(subjects[0]?.id ?? "");
    setScheduledDate(dateKey(new Date()));
    setTopicsText("");
    setPreparationPercent("0");
    setStatus("upcoming");
    setError("");
  }

  function openNewExam() {
    resetForm();
    setShowForm(true);
  }

  function openExamEditor(exam: ExamCard) {
    setEditingId(exam._id);
    setTitle(exam.title);
    setSubjectId(exam.subjectId);
    setScheduledDate(exam.scheduledAt.slice(0, 10));
    setTopicsText((exam.topics ?? []).join("\n"));
    setPreparationPercent(String(exam.preparationPercent ?? 0));
    setStatus(exam.status);
    setError("");
    setShowForm(true);
  }

  async function saveExam(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || !subjectId || !scheduledDate || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setError("");
    const payload = {
      title: title.trim(),
      subjectId,
      scheduledAt: scheduledDate,
      topics: topicsText.split(/[\n,]/).map((topic) => topic.trim()).filter(Boolean),
      preparationPercent: Number(preparationPercent),
      status,
    };
    try {
      const saved = editingId
        ? await apiRequest<ExamDocument>(`/exams/${editingId}`, { method: "PATCH", body: JSON.stringify(payload) })
        : await apiRequest<ExamDocument>("/exams", { method: "POST", body: JSON.stringify(payload) });
      invalidateCachedQuery("/exams");
      invalidateCachedQuery("/dashboard/summary");
      const mapped = toExamCard(saved, subjects);
      setExams((current) => editingId
        ? current.map((exam) => exam._id === editingId ? mapped : exam)
        : [mapped, ...current]);
      setShowForm(false);
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not save this exam."));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  async function deleteExam(exam: ExamCard) {
    setDeletingId(exam._id);
    setError("");
    try {
      await apiRequest<void>(`/exams/${exam._id}`, { method: "DELETE" });
      invalidateCachedQuery("/exams");
      invalidateCachedQuery("/dashboard/summary");
      setExams((current) => current.filter((item) => item._id !== exam._id));
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not delete this exam."));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Shell title="Exams">
      <section className="feature-heading">
        <div><p className="eyebrow">EXAM TRACKER</p><h2>Exams</h2><p className="muted">Track exam dates, syllabus topics, and preparation progress.</p></div>
        <button className="primary-button" onClick={openNewExam}><Plus size={16} /> Add exam</button>
      </section>
      {error && !showForm && <p className="subject-form-error" role="alert">{error}</p>}
      {loading ? <CardSkeletonGrid count={3} /> : (
        <section className="exam-grid">
          {error && exams.length === 0 ? null
            : exams.length === 0 ? <p className="subject-empty">No exams saved yet. Add one to get started.</p>
              : exams.map((exam) => (
            <article className="panel exam-card" key={exam._id}>
              <div className="panel-heading">
                <div><p className="section-kicker">{exam.subject}</p><h3>{exam.title}</h3></div>
                <span className="priority-pill">{exam.status}</span>
              </div>
              <p className="exam-date">{new Date(`${exam.scheduledAt.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", year: "numeric" })}</p>
              <div className="subject-progress"><div><span style={{ width: `${exam.preparationPercent ?? 0}%`, background: "#7770d7" }} /></div><strong>{exam.preparationPercent ?? 0}%</strong></div>
              {!!exam.topics?.length && <p className="exam-topics">{exam.topics.join(" · ")}</p>}
              <div className="exam-actions">
                <button className="secondary-button" onClick={() => openExamEditor(exam)}><Pencil size={14} /> Edit</button>
                <button className="secondary-button" onClick={() => void deleteExam(exam)} disabled={deletingId === exam._id}><Trash2 size={14} /> {deletingId === exam._id ? "Deleting..." : "Delete"}</button>
              </div>
            </article>
          ))}
        </section>
      )}
      {showForm && (
        <div className="modal-backdrop" onMouseDown={() => { if (!saving) setShowForm(false); }}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowForm(false)} disabled={saving}><X size={18} /></button>
            <h3>{editingId ? "Edit exam" : "Add exam"}</h3>
            <form onSubmit={(event) => { void saveExam(event); }}>
              <label>Exam title<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required /></label>
              <label>Subject<select value={subjectId} onChange={(event) => setSubjectId(event.target.value)} required><option value="">Choose a subject</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
              <label>Exam date<input type="date" value={scheduledDate} onChange={(event) => setScheduledDate(event.target.value)} required /></label>
              <label>Syllabus topics<textarea value={topicsText} onChange={(event) => setTopicsText(event.target.value)} rows={3} placeholder="One topic per line" /></label>
              <div className="form-grid">
                <label>Preparation progress (%)<input type="number" min="0" max="100" value={preparationPercent} onChange={(event) => setPreparationPercent(event.target.value)} /></label>
                <label>Status<select value={status} onChange={(event) => setStatus(event.target.value as ExamDocument["status"])}><option value="upcoming">Upcoming</option><option value="preparing">Preparing</option><option value="completed">Completed</option></select></label>
              </div>
              {error && <p className="subject-form-error" role="alert">{error}</p>}
              <button type="submit" className="primary-button modal-action" disabled={saving || !title.trim() || !subjectId}>{saving ? "Saving..." : editingId ? "Save changes" : "Add exam"}</button>
            </form>
          </div>
        </div>
      )}
    </Shell>
  );
}
