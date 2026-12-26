import { useEffect, useState } from 'react';
import {
  FileText,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import ConfirmModal from '../components/ConfirmModal';
import { api } from '../services/api';

export default function DocumentsView() {
  const [documents, setDocuments] = useState([]);
  const [selectedDoc, setSelectedDoc] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [qaResult, setQaResult] = useState(null);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadDocuments = async () => {
    try {
      const list = await api.listDocuments();
      setDocuments(list);
      if (list.length > 0 && !selectedDoc) {
        setSelectedDoc(list[0]);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadDocuments();
  }, []);

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('Only PDF files (.pdf) are allowed.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('PDF exceeds the 10 MB upload limit.');
      return;
    }

    setUploading(true);
    try {
      const uploaded = await api.uploadDocument(file);
      setDocuments((prev) => [uploaded, ...prev]);
      setSelectedDoc(uploaded);
      setQaResult(null);
    } catch (err) {
      setError(err.message || 'PDF upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSummarize = async () => {
    if (!selectedDoc || summarizing) return;
    setError('');
    setSummarizing(true);
    try {
      const updated = await api.summarizeDocument(selectedDoc.id);
      setSelectedDoc(updated);
      setDocuments((prev) =>
        prev.map((d) => (d.id === updated.id ? updated : d))
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setSummarizing(false);
    }
  };

  const handleAsk = async (e) => {
    e.preventDefault();
    if (!selectedDoc || !question.trim() || asking) return;
    setError('');
    setAsking(true);
    try {
      const ans = await api.askDocument(selectedDoc.id, question.trim());
      setQaResult(ans);
    } catch (err) {
      setError(err.message);
    } finally {
      setAsking(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteDocument(deleteTarget.id);
      const remaining = documents.filter((d) => d.id !== deleteTarget.id);
      setDocuments(remaining);
      if (selectedDoc?.id === deleteTarget.id) {
        setSelectedDoc(remaining[0] || null);
        setQaResult(null);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="jarvis-card flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
        <div>
          <h2 className="text-xl font-bold text-white">PDF Document Analysis</h2>
          <p className="text-xs text-slate-400">
            Upload PDFs (max 10 MB) to extract text, generate summaries, and ask page-referenced questions.
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-semibold text-white shadow-cyanGlow transition hover:brightness-110">
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Upload className="h-4 w-4" />
          )}
          <span>{uploading ? 'Extracting PDF...' : 'Upload PDF'}</span>
          <input
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleFileUpload}
            className="hidden"
            disabled={uploading}
          />
        </label>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Document List */}
        <div className="jarvis-card rounded-2xl p-5">
          <h3 className="mb-3 text-sm font-semibold text-white">
            Uploaded Documents ({documents.length})
          </h3>
          {documents.length === 0 ? (
            <p className="text-xs text-slate-400">
              No PDFs uploaded yet. Click &ldquo;Upload PDF&rdquo; above to begin.
            </p>
          ) : (
            <div className="space-y-2">
              {documents.map((doc) => {
                const active = selectedDoc?.id === doc.id;
                return (
                  <div
                    key={doc.id}
                    onClick={() => {
                      setSelectedDoc(doc);
                      setQaResult(null);
                    }}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 transition ${
                      active
                        ? 'border-cyan-400/50 bg-cyan-500/10'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">
                        {doc.original_filename}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {doc.page_count} pages • {(doc.file_size_bytes / 1024).toFixed(1)} KB
                      </p>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget(doc);
                      }}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                      aria-label="Delete document"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Summary & Q&A */}
        <div className="space-y-6 lg:col-span-2">
          {!selectedDoc ? (
            <div className="jarvis-card flex h-64 flex-col items-center justify-center rounded-2xl p-6 text-center">
              <FileText className="mb-3 h-10 w-10 text-slate-600" />
              <p className="text-sm text-slate-400">
                Select or upload a PDF document to analyze its contents.
              </p>
            </div>
          ) : (
            <>
              <div className="jarvis-card rounded-2xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-white">
                      {selectedDoc.original_filename}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {selectedDoc.page_count} pages extracted
                    </p>
                  </div>
                  <button
                    onClick={handleSummarize}
                    disabled={summarizing}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
                  >
                    {summarizing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {selectedDoc.summary ? 'Regenerate Summary' : 'Generate Summary'}
                    </span>
                  </button>
                </div>

                {selectedDoc.summary && (
                  <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-sm leading-relaxed text-slate-200 whitespace-pre-wrap">
                    {selectedDoc.summary}
                  </div>
                )}
              </div>

              <div className="jarvis-card rounded-2xl p-6">
                <h4 className="mb-3 text-sm font-semibold text-white">
                  Ask Questions About This Document
                </h4>
                <form onSubmit={handleAsk} className="flex gap-2">
                  <input
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="e.g., What are the main conclusions or key metrics?"
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={asking || !question.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {asking ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    <span>Ask</span>
                  </button>
                </form>

                {qaResult && (
                  <div className="mt-5 space-y-4">
                    <div className="rounded-xl border border-cyan-500/25 bg-slate-950/80 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                        Answer
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                        {qaResult.answer}
                      </p>
                    </div>

                    {qaResult.page_references?.length > 0 && (
                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Relevant Page References
                        </p>
                        <div className="space-y-2">
                          {qaResult.page_references.map((ref) => (
                            <div
                              key={ref.page}
                              className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs"
                            >
                              <span className="font-semibold text-cyan-300">
                                Page {ref.page}:{' '}
                              </span>
                              <span className="text-slate-300">{ref.excerpt}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete PDF Document?"
        message={`Remove "${deleteTarget?.original_filename}" and its extracted text permanently?`}
        confirmLabel="Delete PDF"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
