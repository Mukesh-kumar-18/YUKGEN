import { useEffect, useMemo, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { Check, CircleHelp, Pause, Play, RotateCcw } from "lucide-react";
import { apiRequest, cachedApiGet, getCachedQuery, invalidateCachedQuery } from "../api";
import { Shell } from "../components/Layout";
import {
  getSubjectRequestError,
  toSubjectCard,
  toTaskRecord,
  type FocusSession,
  type SubjectDocument,
  type Task,
  type TaskDocument,
} from "../shared";

export default function FocusPage() {
  const defaultDuration = 25;
  const cachedTasks = getCachedQuery<{ data: TaskDocument[] }>("/tasks?limit=100");
  const cachedSubjects = getCachedQuery<{ data: SubjectDocument[] }>("/subjects?limit=100");
  const initialSubjects = useMemo(() => cachedSubjects?.data.map(toSubjectCard) ?? [], [cachedSubjects]);

  const [focus, setFocus] = useState<FocusSession>({
    durationMinutes: defaultDuration,
    remainingSeconds: defaultDuration * 60,
    endsAt: null,
    running: false,
  });
  const [tasks, setTasks] = useState<Task[]>(() => cachedTasks?.data.map((task) => toTaskRecord(task, initialSubjects)) ?? []);
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [sessionMessage, setSessionMessage] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [tasksLoading, setTasksLoading] = useState(!cachedTasks);
  const sessionStartAt = useRef<number | null>(null);
  const sessionSaved = useRef(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      cachedApiGet<{ data: TaskDocument[] }>("/tasks?limit=100"),
      cachedApiGet<{ data: SubjectDocument[] }>("/subjects?limit=100"),
    ])
      .then(([taskResult, subjectResult]) => {
        if (!active) return;
        const subjects = subjectResult.data.map(toSubjectCard);
        setTasks(taskResult.data.map((task) => toTaskRecord(task, subjects)));
      })
      .catch((error: unknown) => {
        if (active && !cachedTasks) setSessionError(getSubjectRequestError(error, "Could not load tasks for your focus session."));
      })
      .finally(() => {
        if (active) setTasksLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!focus.running || !focus.endsAt) return;
    const timerId = window.setInterval(() => {
      setFocus((current) => {
        if (!current.endsAt) return current;
        const remainingSeconds = Math.max(0, Math.ceil((current.endsAt - Date.now()) / 1000));
        return remainingSeconds === 0
          ? { ...current, remainingSeconds: 0, endsAt: null, running: false }
          : { ...current, remainingSeconds };
      });
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [focus.running, focus.endsAt]);

  useEffect(() => {
    if (focus.running || focus.remainingSeconds !== 0 || !sessionStartAt.current || sessionSaved.current) return;
    sessionSaved.current = true;
    const endedAt = Date.now();
    const task = tasks.find((item) => String(item.id) === selectedTaskId);
    setSessionError("");
    setSessionMessage("");
    void apiRequest("/study-sessions", {
      method: "POST",
      body: JSON.stringify({
        title: task?.title ?? "Focus session",
        startAt: new Date(sessionStartAt.current).toISOString(),
        endAt: new Date(endedAt).toISOString(),
        durationMinutes: focus.durationMinutes,
        status: "completed",
        ...(task?.id ? { taskId: String(task.id) } : {}),
        ...(task?.subjectId ? { subjectId: task.subjectId } : {}),
      }),
    })
      .then(() => {
        invalidateCachedQuery("/dashboard/summary");
        invalidateCachedQuery("/analytics/productivity");
        setSessionMessage("Completed focus session saved.");
      })
      .catch((error: unknown) => setSessionError(getSubjectRequestError(error, "Could not save your completed focus session.")))
      .finally(() => {
        sessionStartAt.current = null;
      });
  }, [focus.durationMinutes, focus.remainingSeconds, focus.running, selectedTaskId, tasks]);

  const activeTask = tasks.find((task) => String(task.id) === selectedTaskId && !task.done);
  const totalSeconds = focus.durationMinutes * 60;
  const minutes = Math.floor(focus.remainingSeconds / 60).toString().padStart(2, "0");
  const seconds = (focus.remainingSeconds % 60).toString().padStart(2, "0");

  function chooseDuration(durationMinutes: number) {
    setFocus({ durationMinutes, remainingSeconds: durationMinutes * 60, endsAt: null, running: false });
  }

  function startOrResume() {
    const remainingSeconds = focus.remainingSeconds > 0 ? focus.remainingSeconds : focus.durationMinutes * 60;
    if (!sessionStartAt.current || focus.remainingSeconds === 0) {
      sessionStartAt.current = Date.now();
      sessionSaved.current = false;
    }
    setFocus({ ...focus, remainingSeconds, endsAt: Date.now() + remainingSeconds * 1000, running: true });
    setSessionMessage("");
    setSessionError("");
  }

  function pause() {
    const remainingSeconds = focus.endsAt ? Math.max(0, Math.ceil((focus.endsAt - Date.now()) / 1000)) : focus.remainingSeconds;
    setFocus({ ...focus, remainingSeconds, endsAt: null, running: false });
  }

  function reset() {
    sessionStartAt.current = null;
    sessionSaved.current = false;
    setFocus({ ...focus, remainingSeconds: focus.durationMinutes * 60, endsAt: null, running: false });
  }

  function exitFocusMode() {
    sessionStartAt.current = null;
    sessionSaved.current = false;
    setFocus({
      durationMinutes: focus.durationMinutes,
      remainingSeconds: focus.durationMinutes * 60,
      endsAt: null,
      running: false,
    });
  }

  return (
    <Shell title="Focus Mode">
      <div className="focus-page">
        <section className="feature-heading focus-heading">
          <div>
            <p className="eyebrow">DISTRACTION-FREE STUDY SESSION</p>
            <h2>Focus on one thing.</h2>
            <p className="muted">Set a timer, choose a task, and give it your full attention.</p>
          </div>
          <NavLink to="/" className="secondary-button" onClick={exitFocusMode}>Exit focus mode</NavLink>
        </section>
        <section className="focus-content">
          <article className="panel focus-card">
            <div className="focus-timer" role="timer" aria-label={`${minutes} minutes ${seconds} seconds remaining`}>
              <span>{focus.running ? "FOCUSING" : focus.remainingSeconds === 0 ? "SESSION COMPLETE" : "READY WHEN YOU ARE"}</span>
              <strong aria-live="polite">{minutes}:{seconds}</strong>
              <small>{focus.durationMinutes} minute session</small>
            </div>
            <div className="focus-durations" aria-label="Session length">
              {[25, 50, 90].map((duration) => (
                <button type="button" key={duration} className={focus.durationMinutes === duration ? "active" : ""} onClick={() => chooseDuration(duration)} disabled={focus.running}>{duration} min</button>
              ))}
            </div>
            <label className="focus-task-select">What will you work on?
              <select value={selectedTaskId} onChange={(event) => setSelectedTaskId(event.target.value)} disabled={focus.running}>
                <option value="">Choose a task (optional)</option>
                {tasks.filter((task) => !task.done).map((task) => <option key={task.id} value={task.id}>{task.title} · {task.subject}</option>)}
              </select>
            </label>
            {tasksLoading && <p className="muted" role="status">Loading your saved tasks...</p>}
            {sessionError && <p className="subject-form-error" role="alert">{sessionError}</p>}
            {sessionMessage && <p className="save-confirmation" role="status">{sessionMessage}</p>}
            {activeTask && <p className="focus-selected-task"><Check size={15} /> Working on <strong>{activeTask.title}</strong></p>}
            <div className="focus-controls">
              <button type="button" className="primary-button focus-start-button" onClick={focus.running ? pause : startOrResume}>
                {focus.running ? <><Pause size={17} /> Pause session</> : <><Play size={17} fill="currentColor" /> {focus.remainingSeconds === 0 ? "Start again" : focus.remainingSeconds < totalSeconds ? "Resume session" : "Start focusing"}</>}
              </button>
              <button type="button" className="secondary-button focus-reset-button" onClick={reset} disabled={!focus.running && focus.remainingSeconds === totalSeconds} aria-label="Reset timer"><RotateCcw size={16} /> Reset</button>
            </div>
          </article>
          <p className="focus-boundary"><CircleHelp size={15} /> Focus Mode keeps Yukgen distraction-free, but this website cannot block other tabs or websites.</p>
        </section>
      </div>
    </Shell>
  );
}
