import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, Plus, X } from "lucide-react";
import { apiRequest, cachedApiGet, getCachedQuery, invalidateCachedQuery } from "../api";
import { CardSkeletonGrid, Shell } from "../components/Layout";
import {
  dateKey,
  getSubjectRequestError,
  toCalendarEvent,
  toSubjectCard,
  toTaskRecord,
  type CalendarEvent,
  type EventDocument,
  type SubjectCard,
  type SubjectDocument,
  type Task,
  type TaskDocument,
} from "../shared";

export default function CalendarPage() {
  const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const today = new Date();
  const cachedTasks = getCachedQuery<{ data: TaskDocument[] }>("/tasks?limit=100");
  const cachedSubjects = getCachedQuery<{ data: SubjectDocument[] }>("/subjects?limit=100");
  const cachedEvents = getCachedQuery<{ data: EventDocument[] }>("/events?limit=100");
  const initialSubjects = useMemo(() => cachedSubjects?.data.map(toSubjectCard) ?? [], [cachedSubjects]);

  const [visibleMonth, setVisibleMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selectedDate, setSelectedDate] = useState(dateKey(today));
  const [dateChosen, setDateChosen] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState(dateKey(today));
  const [eventTime, setEventTime] = useState("15:30");
  const [tasks, setTasks] = useState<Task[]>(() => cachedTasks?.data.map((task) => toTaskRecord(task, initialSubjects)) ?? []);
  const [events, setEvents] = useState<CalendarEvent[]>(() => cachedEvents?.data.map((event) => toCalendarEvent(event, initialSubjects)) ?? []);
  const [calendarSubjects, setCalendarSubjects] = useState<SubjectCard[]>(initialSubjects);
  const [loading, setLoading] = useState(!(cachedTasks && cachedEvents));
  const [savingEvent, setSavingEvent] = useState(false);
  const [calendarError, setCalendarError] = useState("");

  useEffect(() => {
    let active = true;
    if (!(cachedTasks && cachedEvents)) setLoading(true);
    setCalendarError("");
    void Promise.all([
      cachedApiGet<{ data: TaskDocument[] }>("/tasks?limit=100"),
      cachedApiGet<{ data: SubjectDocument[] }>("/subjects?limit=100"),
      cachedApiGet<{ data: EventDocument[] }>("/events?limit=100"),
    ])
      .then(([taskResult, subjectResult, eventResult]) => {
        if (!active) return;
        const subjects = subjectResult.data.map(toSubjectCard);
        setCalendarSubjects(subjects);
        setTasks(taskResult.data.map((task) => toTaskRecord(task, subjects)));
        setEvents(eventResult.data.map((event) => toCalendarEvent(event, subjects)));
      })
      .catch((error: unknown) => {
        if (active && !(cachedTasks && cachedEvents)) setCalendarError(getSubjectRequestError(error, "Could not load calendar data."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const monthStart = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
  const gridStart = new Date(monthStart);
  const mondayOffset = (monthStart.getDay() + 6) % 7;
  gridStart.setDate(monthStart.getDate() - mondayOffset);
  const daysInMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
  const calendarCellCount = Math.ceil((mondayOffset + daysInMonth) / 7) * 7;
  const days = Array.from({ length: calendarCellCount }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    return date;
  });
  const selectedEvents = events
    .filter((event) => event.date === selectedDate)
    .sort((a, b) => a.time.localeCompare(b.time));
  const selectedTasks = tasks
    .filter((task) => task.dueDate === selectedDate)
    .sort((a, b) => (a.dueTime ?? "").localeCompare(b.dueTime ?? ""));

  async function addEvent() {
    if (!eventTitle.trim() || !eventDate || savingEvent) return;
    setSavingEvent(true);
    setCalendarError("");
    try {
      const saved = await apiRequest<EventDocument>("/events", {
        method: "POST",
        body: JSON.stringify({
          title: eventTitle.trim(),
          startAt: new Date(`${eventDate}T${eventTime || "00:00"}:00`).toISOString(),
          type: "study",
        }),
      });
      invalidateCachedQuery("/events");
      setEvents((current) => [toCalendarEvent(saved, []), ...current]);
      setSelectedDate(eventDate);
      setDateChosen(true);
      setVisibleMonth(new Date(`${eventDate}T00:00:00`));
      setEventTitle("");
      setEventDate(selectedDate);
      setEventTime("15:30");
      setShowAdd(false);
    } catch (error) {
      setCalendarError(getSubjectRequestError(error, "Could not save this calendar event."));
    } finally {
      setSavingEvent(false);
    }
  }

  function changeMonth(offset: number) {
    setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
  }

  function chooseDate(date: Date) {
    const key = dateKey(date);
    setSelectedDate(key);
    setDateChosen(true);
    if (date.getMonth() !== visibleMonth.getMonth()) {
      setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    }
  }

  async function toggleTask(id: Task["id"]) {
    const task = tasks.find((item) => String(item.id) === String(id));
    if (!task) return;
    try {
      const updated = await apiRequest<TaskDocument>(`/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: task.done ? "todo" : "done" }),
      });
      invalidateCachedQuery("/tasks");
      invalidateCachedQuery("/dashboard/summary");
      setTasks((current) => current.map((item) => String(item.id) === String(id) ? toTaskRecord(updated, calendarSubjects) : item));
    } catch (error) {
      setCalendarError(getSubjectRequestError(error, "Could not update this task."));
    }
  }

  return (
    <Shell title="Calendar">
      <section className="feature-heading">
        <div><p className="eyebrow">{visibleMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" }).toUpperCase()}</p><h2>Calendar</h2><p className="muted">Plan study sessions and keep deadlines in view.</p></div>
        <button className="primary-button" onClick={() => { setEventDate(selectedDate); setShowAdd(true); }}><Plus size={16} /> Add event</button>
      </section>
      {calendarError && <p className="subject-form-error" role="alert">{calendarError}</p>}
      <section className={`calendar-layout${dateChosen ? "" : " calendar-no-agenda"}`}>
        <article className="panel calendar-panel">
          <div className="calendar-header">
            <button className="secondary-button" onClick={() => { setVisibleMonth(new Date(today.getFullYear(), today.getMonth(), 1)); setSelectedDate(dateKey(today)); setDateChosen(true); }}>Today</button>
            <div><button className="more-button" aria-label="Previous month" onClick={() => changeMonth(-1)}>‹</button><strong>{visibleMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</strong><button className="more-button" aria-label="Next month" onClick={() => changeMonth(1)}>›</button></div>
            <div />
          </div>
          <div className="weekday-row">{labels.map((label) => <span key={label}>{label}</span>)}</div>
          {loading ? <CardSkeletonGrid count={3} /> : <div className="calendar-grid">
            {days.map((day) => {
              const key = dateKey(day);
              const dayEvents = events.filter((event) => event.date === key);
              const dayTasks = tasks.filter((task) => task.dueDate === key);
              const isToday = key === dateKey(today);
              return (
                <button
                  type="button"
                  className={`calendar-day${day.getMonth() !== visibleMonth.getMonth() ? " outside" : ""}${key === selectedDate ? " selected" : ""}${isToday ? " today" : ""}`}
                  key={key}
                  onClick={() => chooseDate(day)}
                  aria-label={`${day.toLocaleDateString()}, ${dayTasks.length} tasks, ${dayEvents.length} events`}
                  aria-pressed={key === selectedDate}
                >
                  <span>{day.getDate()}</span>
                  {dayTasks.slice(0, 1).map((task) => <small className="calendar-event task-calendar-event" key={`task-${task.id}`}>{task.title}</small>)}
                  {dayEvents.slice(0, dayTasks.length ? 0 : 1).map((event) => <small className="calendar-event purple" key={event.id}>{event.title}</small>)}
                  {dayTasks.length + dayEvents.length > 1 && <small className="calendar-more">+{dayTasks.length + dayEvents.length - 1} more</small>}
                </button>
              );
            })}
          </div>}
        </article>
        {dateChosen && <aside className="panel agenda-panel">
          <div className="panel-heading"><div><p className="section-kicker">{selectedDate === dateKey(today) ? "TODAY" : "SELECTED DATE"}</p><h3>{new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</h3></div></div>
          {selectedTasks.length > 0 && (
            <section className="agenda-section">
              <p className="section-kicker">TASKS DUE · {selectedTasks.length}</p>
              {selectedTasks.map((task) => (
                <div className={`agenda-item calendar-task-row${task.done ? " done" : ""}`} key={task.id}>
                  <button className="task-check" onClick={() => toggleTask(task.id)} aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}>{task.done && <Check size={13} />}</button>
                  <div><strong>{task.title}</strong><span>{task.subject} · Due {task.dueTime ?? "all day"}</span></div>
                </div>
              ))}
            </section>
          )}
          {selectedEvents.length > 0 && (
            <section className="agenda-section">
              <p className="section-kicker">EVENTS · {selectedEvents.length}</p>
              {selectedEvents.map((event) => <div className="agenda-item" key={event.id}><time>{event.time}</time><div><strong>{event.title}</strong><span>Scheduled event</span></div></div>)}
            </section>
          )}
          {selectedTasks.length === 0 && selectedEvents.length === 0 && <div className="calendar-empty"><CalendarDays size={22} /><p>No tasks or events for this date.</p><button className="text-button" onClick={() => { setEventDate(selectedDate); setShowAdd(true); }}><Plus size={14} /> Add an event</button></div>}
        </aside>}
      </section>
      {showAdd && (
        <div className="modal-backdrop" onMouseDown={() => setShowAdd(false)}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowAdd(false)} disabled={savingEvent}><X size={18} /></button>
            <h3>Add calendar event</h3>
            <label>Event title<input value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} placeholder="Study session" /></label>
            <div className="form-grid">
              <label>Date<input type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} required /></label>
              <label>Time<input type="time" value={eventTime} onChange={(event) => setEventTime(event.target.value)} /></label>
            </div>
            <button className="primary-button modal-action" onClick={() => void addEvent()} disabled={savingEvent || !eventTitle.trim()}>{savingEvent ? "Saving..." : "Add event"}</button>
          </div>
        </div>
      )}
    </Shell>
  );
}
