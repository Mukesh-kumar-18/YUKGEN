import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, ChevronRight, MoreVertical, Plus, Trash2, X } from "lucide-react";
import {
  ApiError,
  apiRequest,
  cachedApiGet,
  evictCachedPdfBlob,
  fetchCachedPdfBlob,
  getCachedQuery,
  invalidateCachedQuery,
} from "../api";
import { CardSkeletonGrid, PdfThumbnail, Shell } from "../components/Layout";
import {
  formatStudyGuide,
  generateText,
  getSubjectRequestError,
  readSession,
  requestNoteStudyGuide,
  studyGuidePrompt,
  toNoteRecord,
  toSubjectCard,
  toTaskRecord,
  type NoteDocument,
  type NoteRecord,
  type SubjectCard,
  type SubjectDocument,
  type Task,
  type TaskDocument,
} from "../shared";

export default function SubjectsPage() {
  const cachedSubjects = getCachedQuery<{ data: SubjectDocument[] }>("/subjects?limit=100");
  const cachedNotes = getCachedQuery<{ data: NoteDocument[] }>("/notes?limit=100");
  const cachedTasks = getCachedQuery<{ data: TaskDocument[] }>("/tasks?limit=100");
  const initialSubjects = useMemo(() => cachedSubjects?.data.map(toSubjectCard) ?? [], [cachedSubjects]);

  const [subjects, setSubjects] = useState<SubjectCard[]>(initialSubjects);
  const [subjectsLoading, setSubjectsLoading] = useState(!cachedSubjects);
  const [subjectsError, setSubjectsError] = useState("");
  const [tasks, setTasks] = useState<Task[]>(() => cachedTasks?.data.map((task) => toTaskRecord(task, initialSubjects)) ?? []);
  const [notes, setNotes] = useState<NoteRecord[]>(() => cachedNotes?.data.map((note) => toNoteRecord(note, initialSubjects)) ?? []);
  const [selectedSubject, setSelectedSubject] = useState<SubjectCard | null>(null);
  const [subjectNotesLoading, setSubjectNotesLoading] = useState(false);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [selectedPdfUrl, setSelectedPdfUrl] = useState<string | null>(null);
  const [rewritingNote, setRewritingNote] = useState(false);
  const [rewriteError, setRewriteError] = useState("");
  const [openMenuNoteId, setOpenMenuNoteId] = useState<string | null>(null);
  const [deleteTargetNote, setDeleteTargetNote] = useState<NoteRecord | null>(null);
  const [deletingNote, setDeletingNote] = useState(false);
  const [deleteNoteError, setDeleteNoteError] = useState("");
  const [materialNotice, setMaterialNotice] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [showAddNote, setShowAddNote] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState("");
  const [newNoteContent, setNewNoteContent] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [addNoteError, setAddNoteError] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [term, setTerm] = useState("");
  const [savingSubject, setSavingSubject] = useState(false);
  const [subjectSaveError, setSubjectSaveError] = useState("");
  const savingSubjectRef = useRef(false);
  const sessionUserId = readSession()?.user.id ?? "";

  const subjectTasks = useMemo(
    () => selectedSubject
      ? tasks.filter((task) => task.subjectId
        ? task.subjectId === selectedSubject.id
        : task.subject.toLowerCase() === selectedSubject.name.toLowerCase())
      : [],
    [tasks, selectedSubject],
  );
  const subjectNotes = useMemo(
    () => selectedSubject
      ? notes.filter((note) => note.subjectId === selectedSubject.id)
      : [],
    [notes, selectedSubject],
  );
  const selectedNote = useMemo(() => notes.find((note) => note.id === selectedNoteId) ?? null, [notes, selectedNoteId]);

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
      cachedApiGet<{ data: NoteDocument[] }>("/notes?limit=100"),
      cachedApiGet<{ data: TaskDocument[] }>("/tasks?limit=100"),
    ])
      .then(([result, noteResult, taskResult]) => {
        if (!Array.isArray(result.data) || !Array.isArray(noteResult.data) || !Array.isArray(taskResult.data)) {
          throw new Error("The server returned invalid subject, note, or task data.");
        }
        if (active) {
          const loadedSubjects = result.data.map(toSubjectCard);
          setSubjects(loadedSubjects);
          setNotes(noteResult.data.map((note) => toNoteRecord(note, loadedSubjects)));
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

  useEffect(() => {
    if (!selectedSubject) return;
    const subjectId = selectedSubject.id;
    let active = true;
    setSubjectNotesLoading(true);
    void apiRequest<{ data: NoteDocument[] }>(`/notes?subjectId=${encodeURIComponent(subjectId)}&limit=100`)
      .then((result) => {
        if (!active || !Array.isArray(result.data)) return;
        const fetchedForSubject = result.data.map((note) => toNoteRecord(note, subjects));
        setNotes((current) => {
          const otherNotes = current.filter((note) => note.subjectId !== subjectId);
          return [...fetchedForSubject, ...otherNotes];
        });
      })
      .catch((error: unknown) => {
        if (active) {
          setMaterialNotice({
            type: "error",
            message: getSubjectRequestError(error, "Could not refresh study materials for this subject."),
          });
        }
      })
      .finally(() => {
        if (active) setSubjectNotesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedSubject?.id, subjects]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setSelectedPdfUrl(null);
    if (selectedNote?.pdfId) {
      void fetchCachedPdfBlob(selectedNote.pdfId).then((file) => {
        if (file && active) {
          objectUrl = URL.createObjectURL(file);
          setSelectedPdfUrl(objectUrl);
        }
      }).catch((error: unknown) => console.error("Could not load subject note PDF", error));
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedNote?.pdfId]);

  useEffect(() => {
    if (!openMenuNoteId) return;
    function closeMenus() {
      setOpenMenuNoteId(null);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenMenuNoteId(null);
    }
    document.addEventListener("mousedown", closeMenus);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", closeMenus);
      document.removeEventListener("keydown", handleKey);
    };
  }, [openMenuNoteId]);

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
          color: "#6366F1",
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

  async function addSubjectNote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSubject || !newNoteTitle.trim() || !newNoteContent.trim() || savingNote) return;
    setSavingNote(true);
    setAddNoteError("");
    try {
      const saved = await apiRequest<NoteDocument>("/notes", {
        method: "POST",
        body: JSON.stringify({
          subjectId: selectedSubject.id,
          title: newNoteTitle.trim(),
          content: newNoteContent.trim(),
        }),
      });
      invalidateCachedQuery("/notes");
      const mapped = toNoteRecord(saved, subjects);
      setNotes((current) => [mapped, ...current.filter((item) => item.id !== mapped.id)]);
      setNewNoteTitle("");
      setNewNoteContent("");
      setShowAddNote(false);
      setMaterialNotice({ type: "success", message: `"${mapped.title}" saved to ${selectedSubject.name}.` });
    } catch (error) {
      setAddNoteError(getSubjectRequestError(error, "Could not save this note."));
    } finally {
      setSavingNote(false);
    }
  }

  async function rewriteSelectedNote() {
    if (!selectedNote) return;
    setRewritingNote(true);
    setRewriteError("");
    try {
      if (selectedNote.pdfId) {
        const result = await requestNoteStudyGuide(selectedNote.id, Boolean(selectedNote.summary));
        invalidateCachedQuery("/notes");
        const updatedNote = toNoteRecord(result.note, subjects);
        setNotes((current) => current.map((note) => note.id === selectedNote.id ? updatedNote : note));
        return;
      }
      const summary = await generateText(
        studyGuidePrompt(selectedNote),
        "Write like a helpful teacher, not a chatbot. Keep it concise, clear, and natural.",
      );
      const saved = await apiRequest<NoteDocument>(`/notes/${selectedNote.id}`, {
        method: "PATCH",
        body: JSON.stringify({ summary, processingStatus: "ready" }),
      });
      invalidateCachedQuery("/notes");
      const updatedNote = toNoteRecord(saved, subjects);
      setNotes((current) => current.map((note) => note.id === selectedNote.id ? updatedNote : note));
    } catch (error) {
      setRewriteError(error instanceof Error ? error.message : "Could not rewrite this note.");
    } finally {
      setRewritingNote(false);
    }
  }

  async function confirmDeleteStudyMaterial() {
    if (!deleteTargetNote || deletingNote) return;
    setDeletingNote(true);
    setDeleteNoteError("");
    const target = deleteTargetNote;
    try {
      await apiRequest<void>(`/notes/${target.id}`, { method: "DELETE" });
      evictCachedPdfBlob(target.id);
      invalidateCachedQuery("/notes");
      setNotes((current) => current.filter((item) => item.id !== target.id));
      if (selectedNoteId === target.id) setSelectedNoteId(null);
      setDeleteTargetNote(null);
      setMaterialNotice({ type: "success", message: `"${target.title}" was deleted.` });
    } catch (error) {
      const message = getSubjectRequestError(error, "Could not delete this study material.");
      setDeleteNoteError(message);
      setMaterialNotice({ type: "error", message });
    } finally {
      setDeletingNote(false);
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
          <button type="button" className="panel subject-card subject-card-button" key={subject.id} onClick={() => { setSelectedSubject(subject); setMaterialNotice(null); setOpenMenuNoteId(null); }} aria-label={`Open ${subject.name} tasks and notes`}>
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
            <div className="subject-detail-heading"><p className="eyebrow">SUBJECT WORKSPACE</p><h2 id="subject-detail-title">{selectedSubject.name}</h2></div>
            <section className="subject-detail-section">
              <div className="panel-heading"><div><p className="section-kicker">TASKS</p><h3>Tasks for {selectedSubject.name}</h3></div><span className="subject-count">{subjectTasks.length}</span></div>
              {subjectsError && <p className="subject-form-error" role="alert">{subjectsError}</p>}
              {subjectTasks.length ? subjectTasks.map((task) => (
                <div className={`subject-task-row${task.done ? " done" : ""}`} key={task.id}>
                  <button className="task-check" onClick={() => toggleTask(task.id)} aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}>{task.done && <Check size={13} />}</button>
                  <div className="task-copy"><strong>{task.title}</strong><span>Due {task.dueDate}{task.dueTime ? ` · ${task.dueTime}` : ""}</span></div>
                </div>
              )) : <p className="subject-empty">No tasks for this subject yet.</p>}
            </section>
            <section className="subject-detail-section">
              <div className="panel-heading">
                <div><p className="section-kicker">NOTES & PDFs</p><h3>Study materials</h3></div>
                <div className="study-guide-actions">
                  <button type="button" className="secondary-button" onClick={() => { setAddNoteError(""); setShowAddNote(true); }}>
                    <Plus size={14} /> Add note
                  </button>
                  <span className="subject-count">{subjectNotes.length}</span>
                </div>
              </div>
              {materialNotice && (
                <p
                  className={materialNotice.type === "error" ? "subject-form-error" : "subject-material-success"}
                  role={materialNotice.type === "error" ? "alert" : "status"}
                >
                  {materialNotice.message}
                </p>
              )}
              {subjectNotesLoading && subjectNotes.length === 0 ? (
                <p className="subject-empty" role="status">Loading study materials...</p>
              ) : subjectNotes.length ? (
                <div className="subject-note-list">
                  {subjectNotes.map((note) => (
                    <div className="subject-note-card" key={note.id}>
                      <button type="button" className="subject-note-item" onClick={() => setSelectedNoteId(note.id)} aria-label={`Open note ${note.title}`}>
                        {note.pdfId ? <PdfThumbnail pdfId={note.pdfId} /> : <div className="subject-text-note"><BookOpen size={20} /><span>{note.content}</span></div>}
                        <div><strong>{note.title}</strong><span>{note.fileName ? "Summary only · PDF not included" : note.pdfId ? "PDF document" : "Text note"} · {note.updatedAt}</span></div>
                      </button>
                      <div className="subject-note-menu-wrap" onMouseDown={(event) => event.stopPropagation()}>
                        <button
                          type="button"
                          className="subject-note-menu-button"
                          aria-label={`Actions for ${note.title}`}
                          aria-expanded={openMenuNoteId === note.id}
                          aria-haspopup="menu"
                          onClick={(event) => {
                            event.stopPropagation();
                            setOpenMenuNoteId((current) => current === note.id ? null : note.id);
                          }}
                        >
                          <MoreVertical size={16} />
                        </button>
                        {openMenuNoteId === note.id && (
                          <div className="subject-note-menu" role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              className="subject-note-delete-action"
                              onClick={(event) => {
                                event.stopPropagation();
                                setOpenMenuNoteId(null);
                                setDeleteNoteError("");
                                setDeleteTargetNote(note);
                              }}
                            >
                              <Trash2 size={14} /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : <p className="subject-empty">No notes or PDFs for this subject yet.</p>}
            </section>
          </article>
        </div>
      )}
      {showAddNote && selectedSubject && (
        <div className="modal-backdrop note-delete-backdrop" onMouseDown={() => { if (!savingNote) setShowAddNote(false); }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="add-subject-note-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowAddNote(false)} disabled={savingNote} aria-label="Close"><X size={18} /></button>
            <h3 id="add-subject-note-title">Add note to {selectedSubject.name}</h3>
            <form onSubmit={(event) => { void addSubjectNote(event); }}>
              <label>Note name<input value={newNoteTitle} onChange={(event) => setNewNoteTitle(event.target.value)} placeholder="e.g. Calculus Derivatives" maxLength={200} required /></label>
              <label>Content<textarea value={newNoteContent} onChange={(event) => setNewNoteContent(event.target.value)} rows={6} placeholder="Write or paste your notes here." maxLength={200000} required /></label>
              {addNoteError && <p className="note-error" role="alert">{addNoteError}</p>}
              <button type="submit" className="primary-button modal-action" disabled={savingNote || !newNoteTitle.trim() || !newNoteContent.trim()}>
                {savingNote ? "Saving..." : `Save to ${selectedSubject.name}`}
              </button>
            </form>
          </div>
        </div>
      )}
      {selectedNote && (
        <div className="modal-backdrop subject-note-backdrop" onMouseDown={() => setSelectedNoteId(null)}>
          <article className="note-detail-modal" role="dialog" aria-modal="true" aria-labelledby="subject-note-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedNoteId(null)} aria-label="Close note"><X size={18} /></button>
            <div className="note-detail-heading"><span>{selectedNote.subject}</span><h2 id="subject-note-title">{selectedNote.title}</h2><p>{selectedNote.updatedAt}</p></div>
            {selectedPdfUrl && <iframe className="pdf-preview" title={`${selectedNote.title} PDF, first page`} src={`${selectedPdfUrl}#page=1&toolbar=0&navpanes=0`} />}
            <section className="note-original"><h3>Note content</h3><p>{selectedNote.pdfId ? "Uploaded PDF. Preview shows page 1 above." : selectedNote.content}</p></section>
            <section className="note-summary-content"><div className="panel-heading"><h3>Plain-language study guide</h3><button className="secondary-button" onClick={() => void rewriteSelectedNote()} disabled={rewritingNote}>{rewritingNote ? "Generating..." : selectedNote.summary ? "Regenerate" : "Generate Study Guide"}</button></div>{rewriteError && <p className="note-error">{rewriteError}</p>}<p>{selectedNote.summary ? formatStudyGuide(selectedNote.summary) : "No study guide has been created for this note yet."}</p></section>
          </article>
        </div>
      )}
      {deleteTargetNote && (
        <div className="modal-backdrop note-delete-backdrop" onMouseDown={() => { if (!deletingNote) setDeleteTargetNote(null); }}>
          <div className="modal note-delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-study-material-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setDeleteTargetNote(null)} aria-label="Cancel delete" disabled={deletingNote}><X size={18} /></button>
            <div className="delete-note-icon"><Trash2 size={20} /></div>
            <h3 id="delete-study-material-title">Delete study material?</h3>
            <p><strong>{deleteTargetNote.title}</strong></p>
            <p>Are you sure you want to delete this study material? This action cannot be undone.</p>
            {deleteNoteError && <p className="note-error" role="alert">{deleteNoteError}</p>}
            <div className="note-delete-actions">
              <button type="button" className="secondary-button" onClick={() => setDeleteTargetNote(null)} disabled={deletingNote}>Cancel</button>
              <button type="button" className="danger-button" onClick={() => void confirmDeleteStudyMaterial()} disabled={deletingNote}>
                {deletingNote ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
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
