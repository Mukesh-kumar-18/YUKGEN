import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, ChevronRight, Plus, X } from "lucide-react";
import { ApiError, apiRequest, cachedApiGet, getCachedQuery, invalidateCachedQuery } from "../api";
import { CardSkeletonGrid, Shell } from "../components/Layout";
import {
  getSubjectRequestError,
  readSession,
  toSubjectCard,
  toTaskRecord,
  type SubjectCard,
  type SubjectDocument,
  type Task,
  type TaskDocument,
} from "../shared";

export default function SubjectsPage() {
  const cachedSubjects = getCachedQuery<{ data: SubjectDocument[] }>("/subjects?limit=100");
  const cachedTasks = getCachedQuery<{ data: TaskDocument[] }>("/tasks?limit=100");
  const initialSubjects = useMemo(() => cachedSubjects?.data.map(toSubjectCard) ?? [], [cachedSubjects]);

  const [subjects, setSubjects] = useState<SubjectCard[]>(initialSubjects);
  const [subjectsLoading, setSubjectsLoading] = useState(!cachedSubjects);
  const [subjectsError, setSubjectsError] = useState("");
  const [tasks, setTasks] = useState<Task[]>(() => cachedTasks?.data.map((task) => toTaskRecord(task, initialSubjects)) ?? []);
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [term, setTerm] = useState("");
  const [savingSubject, setSavingSubject] = useState(false);
  const [subjectSaveError, setSubjectSaveError] = useState("");
  const savingSubjectRef = useRef(false);
  const sessionUserId = readSession()?.user.id ?? "";

  const subjectTasks = useMemo(
    () => tasks.filter((task) => task.subject.toLowerCase() === selectedSubject?.toLowerCase()),
    [tasks, selectedSubject],
  );

  useEffect(() => {
    let active = true;
    setSubjectsError("");
    if (!sessionUserId) {
      setSubjectsLoading(false);
      return () => {
        active = false;
      };
    }

    if (!cachedSubjects) setSubjectsLoading(true);
    void Promise.all([
      cachedApiGet<{ data: SubjectDocument[] }>("/subjects?limit=100"),
      cachedApiGet<{ data: TaskDocument[] }>("/tasks?limit=100"),
    ])
      .then(([result, taskResult]) => {
        if (!Array.isArray(result.data) || !Array.isArray(taskResult.data)) {
          throw new Error("The server returned invalid subject or task data.");
        }
        if (active) {
          const loadedSubjects = result.data.map(toSubjectCard);
          setSubjects(loadedSubjects);
          setTasks(taskResult.data.map((task) => toTaskRecord(task, loadedSubjects)));
        }
      })
      .catch((error: unknown) => {
        if (active && !cachedSubjects) setSubjectsError(getSubjectRequestError(error, "Could not load your subjects."));
      })
      .finally(() => {
        if (active) setSubjectsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [sessionUserId]);

  async function addSubject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const subjectName = name.trim();
    if (!subjectName || savingSubjectRef.current) return;
    if (subjects.some((subject) => subject.name.trim().toLowerCase() === subjectName.toLowerCase())) {
      setSubjectSaveError("A subject with this name already exists.");
      return;
    }

    savingSubjectRef.current = true;
    setSavingSubject(true);
    setSubjectSaveError("");
    try {
      const savedSubject = await apiRequest<SubjectDocument>("/subjects", {
        method: "POST",
        body: JSON.stringify({
          name: subjectName,
          color: "#7770d7",
          ...(term.trim() ? { term: term.trim() } : {}),
        }),
      });
      const subject = toSubjectCard(savedSubject);
      invalidateCachedQuery("/subjects");
      invalidateCachedQuery("/dashboard/summary");
      setSubjects((current) => current.some((item) => item.id === subject.id) ? current : [subject, ...current]);
      setSubjectsError("");
      setName("");
      setTerm("");
      setShowAdd(false);
    } catch (error) {
      setSubjectSaveError(error instanceof ApiError && error.code === "DUPLICATE_RECORD"
        ? "A subject with this name already exists."
        : error instanceof Error ? error.message : "Could not save your subject. Please try again.");
    } finally {
      savingSubjectRef.current = false;
      setSavingSubject(false);
    }
  }

  async function toggleTask(id: Task["id"]) {
    const task = tasks.find((item) => String(item.id) === String(id));
    if (!task) return;
    setSubjectsError("");
    try {
      const updated = await apiRequest<TaskDocument>(`/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: task.done ? "todo" : "done" }),
      });
      invalidateCachedQuery("/tasks");
      invalidateCachedQuery("/dashboard/summary");
      const mapped = toTaskRecord(updated, subjects);
      setTasks((current) => current.map((item) => String(item.id) === String(id) ? mapped : item));
    } catch (error) {
      setSubjectsError(getSubjectRequestError(error, "Could not update this task."));
    }
  }

  return (
    <Shell title="Subjects">
      <section className="feature-heading"><div><p className="eyebrow">MY COURSES</p><h2>Subjects</h2><p className="muted">Organize courses, resources, and learning progress.</p></div><button className="primary-button" onClick={() => { setSubjectSaveError(""); setShowAdd(true); }}><Plus size={16} /> Add subject</button></section>
      {subjectsLoading ? <CardSkeletonGrid count={3} /> : (
        <section className="subject-grid">
          {subjectsError ? <p className="subject-form-error" role="alert">{subjectsError}</p>
            : subjects.length === 0 ? <p className="subject-empty">No subjects saved yet. Add one to get started.</p>
              : subjects.map((subject) => (
          <button type="button" className="panel subject-card subject-card-button" key={subject.id} onClick={() => setSelectedSubject(subject.name)} aria-label={`Open ${subject.name} tasks`}>
            <div className="subject-banner" style={{ background: `${subject.color}18` }}><div style={{ background: subject.color }}><BookOpen size={21} /></div><ChevronRight size={17} /></div>
            <div className="subject-body"><h3>{subject.name}</h3><p>{subject.topic}</p><div className="subject-progress"><div><span style={{ width: subject.progress, background: subject.color }} /></div><strong>{subject.progress}</strong></div><small>{subject.resources}</small></div>
          </button>
          ))}
        </section>
      )}
      {selectedSubject && (
        <div className="modal-backdrop" onMouseDown={() => setSelectedSubject(null)}>
          <article className="subject-detail-modal" role="dialog" aria-modal="true" aria-labelledby="subject-detail-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedSubject(null)} aria-label="Close subject details"><X size={18} /></button>
            <div className="subject-detail-heading"><p className="eyebrow">SUBJECT WORKSPACE</p><h2 id="subject-detail-title">{selectedSubject}</h2></div>
            <section className="subject-detail-section">
              <div className="panel-heading"><div><p className="section-kicker">TASKS</p><h3>Tasks for {selectedSubject}</h3></div><span className="subject-count">{subjectTasks.length}</span></div>
              {subjectsError && <p className="subject-form-error" role="alert">{subjectsError}</p>}
              {subjectTasks.length ? subjectTasks.map((task) => (
                <div className={`subject-task-row${task.done ? " done" : ""}`} key={task.id}>
                  <button className="task-check" onClick={() => toggleTask(task.id)} aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}>{task.done && <Check size={13} />}</button>
                  <div className="task-copy"><strong>{task.title}</strong><span>Due {task.dueDate}{task.dueTime ? ` · ${task.dueTime}` : ""}</span></div>
                </div>
              )) : <p className="subject-empty">No tasks for this subject yet.</p>}
            </section>
          </article>
        </div>
      )}
      {showAdd && (
        <div className="modal-backdrop" onMouseDown={() => { if (!savingSubject) setShowAdd(false); }}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowAdd(false)} disabled={savingSubject}><X size={18} /></button>
            <h3>Add subject</h3>
            <form onSubmit={(event) => { void addSubject(event); }}>
              <label>Subject name<input value={name} onChange={(event) => { setName(event.target.value); setSubjectSaveError(""); }} placeholder="e.g. Physics" maxLength={120} required /></label>
              <label>Term (optional)<input value={term} onChange={(event) => { setTerm(event.target.value); setSubjectSaveError(""); }} placeholder="e.g. Semester 1" maxLength={80} /></label>
              {subjectSaveError && <p className="subject-form-error" role="alert">{subjectSaveError}</p>}
              <button type="submit" className="primary-button modal-action" disabled={savingSubject || !name.trim()}>{savingSubject ? "Saving..." : "Add subject"}</button>
            </form>
          </div>
        </div>
      )}
    </Shell>
  );
}
