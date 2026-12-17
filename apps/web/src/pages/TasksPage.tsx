import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiRequest, cachedApiGet, getCachedQuery, invalidateCachedQuery } from "../api";
import { CardSkeletonGrid, Shell } from "../components/Layout";
import {
  dateKey,
  getSubjectRequestError,
  toSubjectCard,
  toTaskRecord,
  type SubjectCard,
  type SubjectDocument,
  type Task,
  type TaskDocument,
} from "../shared";

export default function TasksPage() {
  const cachedTasks = getCachedQuery<{ data: TaskDocument[] }>("/tasks?limit=100");
  const cachedSubjects = getCachedQuery<{ data: SubjectDocument[] }>("/subjects?limit=100");
  const initialSubjects = useMemo(() => cachedSubjects?.data.map(toSubjectCard) ?? [], [cachedSubjects]);

  const [tasks, setTasks] = useState<Task[]>(() => cachedTasks?.data.map((task) => toTaskRecord(task, initialSubjects)) ?? []);
  const [subjects, setSubjects] = useState<SubjectCard[]>(initialSubjects);
  const [loading, setLoading] = useState(!cachedTasks);
  const [saving, setSaving] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [activeFilter, setActiveFilter] = useState("All");
  const [showAdd, setShowAdd] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskSubjectId, setTaskSubjectId] = useState("");
  const [taskDueDate, setTaskDueDate] = useState(dateKey(new Date()));
  const [taskDueTime, setTaskDueTime] = useState("16:00");
  const [taskPriority, setTaskPriority] = useState<"low" | "medium" | "high" | "">("");
  const [taskDescription, setTaskDescription] = useState("");
  const saveLock = useRef(false);

  useEffect(() => {
    let active = true;
    if (!cachedTasks) setLoading(true);
    setError("");
    void Promise.all([
      cachedApiGet<{ data: TaskDocument[] }>("/tasks?limit=100"),
      cachedApiGet<{ data: SubjectDocument[] }>("/subjects?limit=100"),
    ])
      .then(([taskResult, subjectResult]) => {
        if (!active) return;
        const loadedSubjects = subjectResult.data.map(toSubjectCard);
        setSubjects(loadedSubjects);
        setTasks(taskResult.data.map((task) => toTaskRecord(task, loadedSubjects)));
      })
      .catch((requestError: unknown) => {
        if (active && !cachedTasks) setError(getSubjectRequestError(requestError, "Could not load tasks."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const visibleTasks = useMemo(() => tasks.filter((task) => {
    if (activeFilter === "To do") return !task.done;
    if (activeFilter === "Completed") return task.done;
    return true;
  }), [tasks, activeFilter]);

  function openNewTask() {
    setEditingTaskId(null);
    setTaskTitle("");
    setTaskSubjectId("");
    setTaskDueDate(dateKey(new Date()));
    setTaskDueTime("16:00");
    setTaskPriority("");
    setTaskDescription("");
    setError("");
    setShowAdd(true);
  }

  function openTaskEditor(task: Task) {
    setEditingTaskId(String(task.id));
    setTaskTitle(task.title);
    setTaskSubjectId(task.subjectId ?? "");
    setTaskDueDate(task.dueDate);
    setTaskDueTime(task.dueTime ?? "");
    setTaskPriority(
      task.priority === "low" || task.priority === "medium" || task.priority === "high"
        ? task.priority
        : "",
    );
    setTaskDescription(task.description ?? "");
    setError("");
    setShowAdd(true);
  }

  async function saveTask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskTitle.trim() || !taskPriority || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setError("");
    const payload = {
      title: taskTitle.trim(),
      subjectId: taskSubjectId || undefined,
      description: taskDescription.trim() || undefined,
      dueDate: taskDueDate || undefined,
      dueTime: taskDueTime || undefined,
      priority: taskPriority,
    };
    try {
      const saved = editingTaskId
        ? await apiRequest<TaskDocument>(`/tasks/${editingTaskId}`, { method: "PATCH", body: JSON.stringify(payload) })
        : await apiRequest<TaskDocument>("/tasks", { method: "POST", body: JSON.stringify(payload) });
      invalidateCachedQuery("/tasks");
      invalidateCachedQuery("/dashboard/summary");
      const updatedTask = toTaskRecord(saved, subjects);
      setTasks((current) => editingTaskId
        ? current.map((task) => String(task.id) === editingTaskId ? updatedTask : task)
        : [updatedTask, ...current]);
      setShowAdd(false);
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not save this task."));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  async function toggleTask(task: Task) {
    const status = task.done ? "todo" : "done";
    setError("");
    try {
      const updated = await apiRequest<TaskDocument>(`/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      invalidateCachedQuery("/tasks");
      invalidateCachedQuery("/dashboard/summary");
      const mapped = toTaskRecord(updated, subjects);
      setTasks((current) => current.map((item) => String(item.id) === String(task.id) ? mapped : item));
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not update task status."));
    }
  }

  async function deleteTask(task: Task) {
    setDeletingTaskId(String(task.id));
    setError("");
    try {
      await apiRequest<void>(`/tasks/${task.id}`, { method: "DELETE" });
      invalidateCachedQuery("/tasks");
      invalidateCachedQuery("/dashboard/summary");
      setTasks((current) => current.filter((item) => String(item.id) !== String(task.id)));
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not delete this task."));
    } finally {
      setDeletingTaskId(null);
    }
  }

  return (
    <Shell title="Tasks">
      <section className="feature-heading">
        <div><p className="eyebrow">YOUR WORKLOAD</p><h2>Tasks</h2><p className="muted">Stay on top of assignments and study goals.</p></div>
        <button className="primary-button" onClick={openNewTask}><Plus size={16} /> Add task</button>
      </section>
      <section className="feature-toolbar">
        <div className="filter-tabs">
          {[["All", "All tasks"], ["To do", "To do"], ["Completed", "Completed"]].map(([value, label]) => (
            <button key={value} className={activeFilter === value ? "active" : ""} onClick={() => setActiveFilter(value)}>{label}</button>
          ))}
        </div>
        <button className="secondary-button" onClick={() => setActiveFilter(activeFilter === "All" ? "To do" : "All")}>Filter <ChevronDown size={14} /></button>
      </section>
      {error && !showAdd && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="panel task-table">
        {loading ? <CardSkeletonGrid count={3} />
          : error && tasks.length === 0 ? <p className="subject-form-error" role="alert">{error}</p>
            : visibleTasks.length === 0 ? <p className="subject-empty">No tasks found.</p>
              : visibleTasks.map((task) => (
          <div className={`task-table-row${task.done ? " done" : ""}`} key={task.id}>
            <button className="task-check" onClick={() => void toggleTask(task)} aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}>{task.done && <Check size={13} />}</button>
            <div className="task-accent" style={{ background: task.accent }} />
            <div className="task-copy"><strong>{task.title}</strong><span>{task.subject}{task.dueTime ? ` · ${task.dueTime}` : ""}</span></div>
            <span className="priority-pill">{task.priority ?? "medium"} priority</span>
            <span className="task-due">{task.due}</span>
            <div className="task-actions">
              <button className="more-button" onClick={() => openTaskEditor(task)} aria-label={`Edit ${task.title}`}><Pencil size={15} /></button>
              <button className="more-button" onClick={() => void deleteTask(task)} disabled={deletingTaskId === String(task.id)} aria-label={`Delete ${task.title}`}><Trash2 size={15} /></button>
            </div>
          </div>
        ))}
      </section>
      {showAdd && (
        <div className="modal-backdrop" onMouseDown={() => { if (!saving) setShowAdd(false); }}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowAdd(false)} disabled={saving}><X size={18} /></button>
            <h3>{editingTaskId ? "Edit task" : "Add a task"}</h3>
            <form onSubmit={(event) => { void saveTask(event); }}>
              <label>Task name<input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="Enter task title" maxLength={200} required /></label>
              <label>Subject<select value={taskSubjectId} onChange={(event) => setTaskSubjectId(event.target.value)}><option value="">General</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
              <div className="form-grid">
                <label>Due date<input type="date" value={taskDueDate} onChange={(event) => setTaskDueDate(event.target.value)} /></label>
                <label>Due time<input type="time" value={taskDueTime} onChange={(event) => setTaskDueTime(event.target.value)} /></label>
              </div>
              <label>Priority<select value={taskPriority} onChange={(event) => setTaskPriority(event.target.value as "low" | "medium" | "high" | "")} required><option value="" disabled>Select priority</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
              <label>Description<textarea value={taskDescription} onChange={(event) => setTaskDescription(event.target.value)} rows={3} maxLength={5000} /></label>
              {error && <p className="subject-form-error" role="alert">{error}</p>}
              <button type="submit" className="primary-button modal-action" disabled={saving || !taskTitle.trim() || !taskPriority}>{saving ? "Saving..." : editingTaskId ? "Save changes" : "Add task"}</button>
            </form>
          </div>
        </div>
      )}
    </Shell>
  );
}
