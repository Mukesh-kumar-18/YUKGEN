import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, Copy, Download, Plus, Search, Sparkles, Trash2, X } from "lucide-react";
import {
  apiRequest,
  cachedApiGet,
  evictCachedPdfBlob,
  fetchCachedPdfBlob,
  getCachedQuery,
  invalidateCachedQuery,
} from "../api";
import { CardSkeletonGrid, PdfThumbnail, Shell } from "../components/Layout";
import {
  downloadStudyGuideFile,
  formatStudyGuide,
  generateText,
  getSubjectRequestError,
  requestNoteStudyGuide,
  studyGuidePrompt,
  toNoteRecord,
  toSubjectCard,
  type NoteDocument,
  type NoteRecord,
  type SubjectCard,
  type SubjectDocument,
} from "../shared";

const NOTES_PAGE_SIZE = 24;

export default function NotesPage() {
  const navigate = useNavigate();
  const cachedNotes = getCachedQuery<{ data: NoteDocument[] }>("/notes?limit=100");
  const cachedSubjects = getCachedQuery<{ data: SubjectDocument[] }>("/subjects?limit=100");
  const initialSubjects = useMemo(() => cachedSubjects?.data.map(toSubjectCard) ?? [], [cachedSubjects]);

  const [notes, setNotes] = useState<NoteRecord[]>(() => cachedNotes?.data.map((note) => toNoteRecord(note, initialSubjects)) ?? []);
  const [subjects, setSubjects] = useState<SubjectCard[]>(initialSubjects);
  const [loading, setLoading] = useState(!cachedNotes);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(NOTES_PAGE_SIZE);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryProgress, setSummaryProgress] = useState("");
  const [summaryError, setSummaryError] = useState("");
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);
  const [showAddNote, setShowAddNote] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSubjectId, setNewSubjectId] = useState("");
  const [uploadSubjectId, setUploadSubjectId] = useState("");
  const [pendingUploadFile, setPendingUploadFile] = useState<File | null>(null);
  const [newContent, setNewContent] = useState("");
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const selectedNote = useMemo(() => notes.find((note) => note.id === selectedNoteId) ?? null, [notes, selectedNoteId]);

  useEffect(() => {
    let active = true;
    if (!cachedNotes) setLoading(true);
    setLoadError("");
    void Promise.all([
      cachedApiGet<{ data: NoteDocument[] }>("/notes?limit=100"),
      cachedApiGet<{ data: SubjectDocument[] }>("/subjects?limit=100"),
    ])
      .then(([noteResult, subjectResult]) => {
        if (!active) return;
        const loadedSubjects = subjectResult.data.map(toSubjectCard);
        setSubjects(loadedSubjects);
        setNotes(noteResult.data.map((note) => toNoteRecord(note, loadedSubjects)));
      })
      .catch((error: unknown) => {
        if (active && !cachedNotes) setLoadError(getSubjectRequestError(error, "Could not load your notes."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function deleteNote() {
    const note = notes.find((item) => item.id === deleteTargetId);
    if (!note) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await apiRequest<void>(`/notes/${note.id}`, { method: "DELETE" });
      evictCachedPdfBlob(note.id);
      invalidateCachedQuery("/notes");
      setNotes((current) => current.filter((item) => item.id !== note.id));
      if (selectedNoteId === note.id) setSelectedNoteId(null);
      setDeleteTargetId(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete the note.");
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (selectedNote?.pdfId) {
      void fetchCachedPdfBlob(selectedNote.pdfId).then((file) => {
        if (file && active) {
          objectUrl = URL.createObjectURL(file);
          setPdfUrl(objectUrl);
        }
      }).catch((error: unknown) => {
        if (active) setPdfUrl(null);
        console.error("Could not load note PDF preview", error);
      });
    } else {
      setPdfUrl(null);
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedNote?.pdfId]);

  async function summarizeNote(note: NoteRecord, regenerate = false) {
    if (summaryLoading) return;
    setSummaryLoading(true);
    setSummaryError("");
    setSummaryProgress(
      note.pdfId
        ? "Extracting PDF text and generating AI study guide..."
        : "Generating study guide...",
    );
    try {
      if (note.pdfId) {
        const result = await requestNoteStudyGuide(note.id, regenerate);
        invalidateCachedQuery("/notes");
        const updated = toNoteRecord(result.note, subjects);
        setNotes((current) => current.map((item) => item.id === note.id ? updated : item));
        return;
      }
      const text = await generateText(
        studyGuidePrompt(note),
        "Write like a helpful teacher, not a chatbot. Keep it concise, clear, and natural.",
      );
      await apiRequest<NoteDocument>(`/notes/${note.id}`, {
        method: "PATCH",
        body: JSON.stringify({ summary: text, processingStatus: "ready" }),
      });
      invalidateCachedQuery("/notes");
      const updated = { ...note, summary: text, processingStatus: "ready" as const, updatedAt: `Updated ${new Date().toLocaleDateString()}` };
      setNotes((current) => current.map((item) => item.id === note.id ? updated : item));
    } catch (error) {
      setSummaryError(error instanceof Error ? error.message : "The note could not be summarized.");
    } finally {
      setSummaryLoading(false);
      setSummaryProgress("");
    }
  }

  async function copyStudyGuide(note: NoteRecord) {
    if (!note.summary) return;
    try {
      await navigator.clipboard.writeText(formatStudyGuide(note.summary));
      setCopiedNoteId(note.id);
      setTimeout(() => {
        setCopiedNoteId((current) => current === note.id ? null : current);
      }, 2000);
    } catch {
      setSummaryError("Could not copy notes to clipboard.");
    }
  }

  async function openNote(note: NoteRecord) {
    setSelectedNoteId(note.id);
    setSummaryError("");
    setCopiedNoteId(null);
    if (!note.pdfId && !note.summary) await summarizeNote(note);
  }

  function preparePdfUpload(file?: File) {
    if (!file) return;
    if (file.type !== "application/pdf") {
      setActionError("Please choose a PDF file.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setActionError("PDFs must be 4 MB or smaller.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    if (subjects.length === 0) {
      setActionError("Create a subject before uploading a PDF note.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setActionError("");
    setUploadSubjectId("");
    setPendingUploadFile(file);
  }

  async function uploadNote(file: File, subjectId: string) {
    if (!subjectId || uploading) return;
    setUploading(true);
    setSummaryError("");
    setActionError("");
    let noteSaved = false;
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("subjectId", subjectId);
      const saved = await apiRequest<NoteDocument>("/notes/upload", { method: "POST", body });
      noteSaved = true;
      invalidateCachedQuery("/notes");
      const note = toNoteRecord(saved, subjects);
      setNotes((current) => [note, ...current]);
      setSelectedNoteId(note.id);
      setPendingUploadFile(null);
      setUploadSubjectId("");
      setSummaryError(saved.extractionError ?? "");
    } catch (error) {
      const message = getSubjectRequestError(error, "Could not upload this note.");
      if (noteSaved) setSummaryError(message);
      else setActionError(message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function confirmPdfUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingUploadFile && uploadSubjectId) {
      void uploadNote(pendingUploadFile, uploadSubjectId);
    }
  }

  function cancelPdfUpload() {
    setPendingUploadFile(null);
    setUploadSubjectId("");
    setActionError("");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function addTextNote() {
    if (!newTitle.trim() || !newContent.trim() || savingNote) return;
    setSavingNote(true);
    setSummaryError("");
    try {
      const saved = await apiRequest<NoteDocument>("/notes", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          content: newContent.trim(),
          ...(newSubjectId ? { subjectId: newSubjectId } : {}),
        }),
      });
      invalidateCachedQuery("/notes");
      const note = toNoteRecord(saved, subjects);
      setNotes((current) => [note, ...current]);
      setNewTitle("");
      setNewContent("");
      setShowAddNote(false);
      setActionError("");
      await openNote(note);
    } catch (error) {
      setActionError(getSubjectRequestError(error, "Could not save your note."));
    } finally {
      setSavingNote(false);
    }
  }

  const filteredNotes = useMemo(
    () => notes.filter((note) => `${note.title} ${note.subject}`.toLowerCase().includes(query.toLowerCase())),
    [notes, query],
  );
  const displayedNotes = useMemo(() => filteredNotes.slice(0, visibleCount), [filteredNotes, visibleCount]);

  return (
    <Shell title="Notes">
      <section className="feature-heading"><div><p className="eyebrow">KNOWLEDGE LIBRARY</p><h2>Notes</h2><p className="muted">Your notes and attached PDFs are saved to your account and subject.</p></div><div className="note-actions"><button className="secondary-button" onClick={() => setShowAddNote(true)}><Plus size={16} /> Add note</button><button className="primary-button" onClick={() => fileRef.current?.click()} disabled={uploading}><Plus size={16} /> {uploading ? "Uploading..." : "Upload PDF"}</button></div></section>
      <input ref={fileRef} type="file" accept="application/pdf" hidden onChange={(event) => preparePdfUpload(event.target.files?.[0])} />
      {loadError && <p className="subject-form-error" role="alert">{loadError}</p>}
      {actionError && <p className="subject-form-error" role="alert">{actionError}</p>}
      <section className="feature-toolbar"><div className="search-field"><Search size={16} /><input value={query} onChange={(event) => { setQuery(event.target.value); setVisibleCount(NOTES_PAGE_SIZE); }} placeholder="Search notes" /></div><span className="muted">{notes.length} saved notes</span></section>
      {loading ? <CardSkeletonGrid count={6} /> : (
        <>
          <section className="notes-grid">
            {filteredNotes.length === 0 ? <p className="subject-empty">{loadError ? "Notes could not be loaded." : "No saved notes yet. Add a note or upload a PDF."}</p>
              : displayedNotes.map((note) => (
              <article className="panel note-card-container" key={note.id}>
                <button className="note-card" onClick={() => void openNote(note)}>
                  {note.pdfId ? <PdfThumbnail pdfId={note.pdfId} /> : <div className="note-preview"><BookOpen size={25} /><div><i /><i /><i /><i /></div></div>}
                  <div className="note-body"><span>{note.subject}</span><h3>{note.title}</h3><p>{note.updatedAt}</p><small>{note.fileName ? `Summary only · PDF not included (${note.fileName})` : note.summary ? "Open note and summary" : "Open to create study summary"}</small></div>
                </button>
                <button className="note-delete-button" aria-label={`Delete ${note.title}`} title="Delete note" onClick={() => { setDeleteError(""); setDeleteTargetId(note.id); }}><Trash2 size={16} /></button>
              </article>
            ))}
          </section>
          {filteredNotes.length > visibleCount && (
            <div className="load-more-row">
              <button type="button" className="secondary-button" onClick={() => setVisibleCount((c) => c + NOTES_PAGE_SIZE)}>
                Show more ({filteredNotes.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
      {selectedNote && (
        <div className="modal-backdrop" onMouseDown={() => setSelectedNoteId(null)}>
          <article className="note-detail-modal" role="dialog" aria-modal="true" aria-labelledby="note-detail-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedNoteId(null)} aria-label="Close note"><X size={18} /></button>
            <div className="note-detail-heading"><span>{selectedNote.subject}{selectedNote.pageCount ? ` · ${selectedNote.pageCount} page${selectedNote.pageCount === 1 ? "" : "s"}` : ""}</span><h2 id="note-detail-title">{selectedNote.title}</h2><p>{selectedNote.updatedAt}</p></div>
            {pdfUrl && <iframe className="pdf-preview" loading="lazy" title={`${selectedNote.title} PDF preview`} src={`${pdfUrl}#page=1&toolbar=1&navpanes=0`} />}
            <section className="note-original">
              <h3>{selectedNote.pdfId ? "Extracted PDF text" : "Note content"}</h3>
              <p>
                {selectedNote.pdfId
                  ? (selectedNote.content
                    ? `${selectedNote.content.slice(0, 1200)}${selectedNote.content.length > 1200 ? "\n\n... (truncated preview; full extracted text is used for the study guide)" : ""}`
                    : (selectedNote.extractionError || "Uploaded PDF. Click \"Generate Study Guide\" below to extract text and create your study guide."))
                  : selectedNote.content}
              </p>
            </section>
            <section className="note-summary-content">
              <div className="panel-heading">
                <h3>Study guide</h3>
                <div className="study-guide-actions">
                  {selectedNote.summary && (
                    <>
                      <button type="button" className="secondary-button" onClick={() => void copyStudyGuide(selectedNote)} disabled={summaryLoading}>
                        <Copy size={15} /> {copiedNoteId === selectedNote.id ? "Copied!" : "Copy Notes"}
                      </button>
                      <button type="button" className="secondary-button" onClick={() => downloadStudyGuideFile(selectedNote)} disabled={summaryLoading}>
                        <Download size={15} /> Download Study Guide
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={selectedNote.summary ? "secondary-button" : "primary-button"}
                    onClick={() => void summarizeNote(selectedNote, Boolean(selectedNote.summary))}
                    disabled={summaryLoading}
                  >
                    <Sparkles size={15} /> {summaryLoading
                      ? "Generating..."
                      : selectedNote.summary
                        ? "Regenerate"
                        : "Generate Study Guide"}
                  </button>
                </div>
              </div>
              {summaryLoading && (
                <p className="study-guide-progress" role="status">
                  {summaryProgress || "Generating study guide..."}
                </p>
              )}
              {summaryError && <p className="note-error" role="alert">{summaryError}</p>}
              {selectedNote.summary
                ? <p>{formatStudyGuide(selectedNote.summary)}</p>
                : !summaryLoading && <p>Click "Generate Study Guide" to create a structured AI study guide from this {selectedNote.pdfId ? "PDF" : "note"}.</p>}
            </section>
          </article>
        </div>
      )}
      {showAddNote && (
        <div className="modal-backdrop" onMouseDown={() => setShowAddNote(false)}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowAddNote(false)} aria-label="Close"><X size={18} /></button>
            <h3>Add a note</h3>
            <label>Note name<input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="e.g. Photosynthesis" /></label>
            <label>Subject<select value={newSubjectId} onChange={(event) => setNewSubjectId(event.target.value)}><option value="">General</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
            <label>Content<textarea value={newContent} onChange={(event) => setNewContent(event.target.value)} rows={7} placeholder="Write or paste your notes here." /></label>
            {summaryError && <p className="note-error" role="alert">{summaryError}</p>}
            <button className="primary-button modal-action" onClick={() => void addTextNote()} disabled={savingNote || !newTitle.trim() || !newContent.trim()}>{savingNote ? "Saving..." : "Save note"}</button>
          </div>
        </div>
      )}
      {pendingUploadFile && (
        <div className="modal-backdrop" onMouseDown={() => { if (!uploading) cancelPdfUpload(); }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="pdf-upload-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={cancelPdfUpload} aria-label="Cancel PDF upload" disabled={uploading}><X size={18} /></button>
            <h3 id="pdf-upload-title">Choose a subject</h3>
            <p className="muted">Select where “{pendingUploadFile.name}” should appear. It will be saved in that subject’s workspace.</p>
            {subjects.length === 0 ? (
              <>
                <p className="subject-empty">You need to create a subject before uploading this PDF.</p>
                <button className="secondary-button modal-action" onClick={() => { cancelPdfUpload(); navigate("/subjects"); }}>Go to Subjects</button>
              </>
            ) : (
              <form onSubmit={confirmPdfUpload}>
                <label>Subject<select value={uploadSubjectId} onChange={(event) => setUploadSubjectId(event.target.value)} required>
                  <option value="">Select a subject</option>
                  {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
                </select></label>
                {actionError && <p className="subject-form-error" role="alert">{actionError}</p>}
                <button type="submit" className="primary-button modal-action" disabled={uploading || !uploadSubjectId}>{uploading ? "Uploading..." : "Upload to subject"}</button>
              </form>
            )}
          </div>
        </div>
      )}
      {deleteTargetId && (
        <div className="modal-backdrop note-delete-backdrop" onMouseDown={() => !deleting && setDeleteTargetId(null)}>
          <div className="modal note-delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-note-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setDeleteTargetId(null)} aria-label="Cancel delete" disabled={deleting}><X size={18} /></button>
            <div className="delete-note-icon"><Trash2 size={20} /></div>
            <h3 id="delete-note-title">Delete this note?</h3>
            <p><strong>{notes.find((note) => note.id === deleteTargetId)?.title}</strong> and its attached PDF will be permanently removed from your account.</p>
            {deleteError && <p className="note-error" role="alert">{deleteError}</p>}
            <div className="note-delete-actions"><button className="secondary-button" onClick={() => setDeleteTargetId(null)} disabled={deleting}>Cancel</button><button className="danger-button" onClick={() => void deleteNote()} disabled={deleting}>{deleting ? "Deleting..." : "Delete note"}</button></div>
          </div>
        </div>
      )}
    </Shell>
  );
}
