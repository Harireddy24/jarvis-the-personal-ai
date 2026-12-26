import { useEffect, useState } from 'react';
import {
  Brain,
  Edit3,
  MessageSquare,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import ConfirmModal from '../components/ConfirmModal';
import { api } from '../services/api';

export default function HistoryView({ onOpenConversation }) {
  const [conversations, setConversations] = useState([]);
  const [memories, setMemories] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCategory, setNewMemoryCategory] = useState('preference');
  const [explicitConsent, setExplicitConsent] = useState(false);
  const [editingMem, setEditingMem] = useState(null);
  const [editContent, setEditContent] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [error, setError] = useState('');

  const loadAll = async (q = '') => {
    try {
      const [convs, mems] = await Promise.all([
        api.listConversations(q),
        api.listMemories(),
      ]);
      setConversations(convs);
      setMemories(mems);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll('');
  }, []);

  const handleSearch = (e) => {
    e.preventDefault();
    loadAll(searchQuery);
  };

  const handleCreateMemory = async (e) => {
    e.preventDefault();
    if (!newMemoryText.trim()) return;
    setError('');
    try {
      const created = await api.createMemory({
        category: newMemoryCategory,
        content: newMemoryText.trim(),
        is_approved: true,
        is_sensitive: explicitConsent,
        explicit_consent: explicitConsent,
      });
      setMemories((prev) => [created, ...prev]);
      setNewMemoryText('');
      setExplicitConsent(false);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveEdit = async (memId) => {
    if (!editContent.trim()) return;
    setError('');
    try {
      const updated = await api.updateMemory(memId, {
        content: editContent.trim(),
      });
      setMemories((prev) => prev.map((m) => (m.id === memId ? updated : m)));
      setEditingMem(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    try {
      if (confirmDelete.type === 'conversation') {
        await api.deleteConversation(confirmDelete.item.id);
        setConversations((prev) =>
          prev.filter((c) => c.id !== confirmDelete.item.id)
        );
      } else {
        await api.deleteMemory(confirmDelete.item.id);
        setMemories((prev) =>
          prev.filter((m) => m.id !== confirmDelete.item.id)
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirmDelete(null);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Conversation History */}
        <div className="jarvis-card rounded-3xl p-6">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-cyan-400" />
            <h2 className="text-lg font-bold text-white">Conversation History</h2>
          </div>

          <form onSubmit={handleSearch} className="mt-4 flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search past conversations..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
            >
              Search
            </button>
          </form>

          <div className="mt-4 space-y-2.5">
            {conversations.length === 0 ? (
              <p className="text-sm text-slate-400">No conversations found.</p>
            ) : (
              conversations.map((conv) => (
                <div
                  key={conv.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
                >
                  <button
                    onClick={() => onOpenConversation(conv.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-sm font-medium text-cyan-200 hover:underline">
                      {conv.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {conv.message_count ?? 0} messages • Updated{' '}
                      {new Date(conv.updated_at).toLocaleString()}
                    </p>
                  </button>
                  <button
                    onClick={() =>
                      setConfirmDelete({ type: 'conversation', item: conv })
                    }
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                    aria-label="Delete conversation"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Personal Memory Vault */}
        <div className="jarvis-card rounded-3xl p-6">
          <div className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-cyan-400" />
            <h2 className="text-lg font-bold text-white">Approved Personal Memory</h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            View, edit, or delete what ZETESIS AI remembers about your preferences. Sensitive data requires explicit consent.
          </p>

          <form onSubmit={handleCreateMemory} className="mt-4 space-y-3">
            <div className="flex gap-2">
              <select
                value={newMemoryCategory}
                onChange={(e) => setNewMemoryCategory(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
              >
                <option value="preference">Preference</option>
                <option value="fact">Fact</option>
                <option value="workflow">Workflow</option>
                <option value="context">Context</option>
              </select>
              <input
                type="text"
                value={newMemoryText}
                onChange={(e) => setNewMemoryText(e.target.value)}
                placeholder="Add a memory (e.g., I prefer Python & concise answers)..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Plus className="h-4 w-4" />
                Save
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-400">
              <input
                type="checkbox"
                checked={explicitConsent}
                onChange={(e) => setExplicitConsent(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-cyan-500"
              />
              <span>Explicit consent (required only if memory contains sensitive details)</span>
            </label>
          </form>

          <div className="mt-4 space-y-2.5">
            {memories.length === 0 ? (
              <p className="text-sm text-slate-400">No personal memories stored yet.</p>
            ) : (
              memories.map((mem) => (
                <div
                  key={mem.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] uppercase text-cyan-300">
                        {mem.category}
                      </span>
                      {mem.is_sensitive && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-amber-300">
                          <ShieldAlert className="h-3 w-3" />
                          Sensitive (Consented)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          setEditingMem(mem.id);
                          setEditContent(mem.content);
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-300"
                        aria-label="Edit memory"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          setConfirmDelete({ type: 'memory', item: mem })
                        }
                        className="rounded-lg p-1 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                        aria-label="Delete memory"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {editingMem === mem.id ? (
                    <div className="mt-2 flex gap-2">
                      <input
                        type="text"
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                      />
                      <button
                        onClick={() => handleSaveEdit(mem.id)}
                        className="rounded-lg bg-cyan-600 px-3 py-1 text-xs font-semibold text-white"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => setEditingMem(null)}
                        className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-slate-200">{mem.content}</p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title={
          confirmDelete?.type === 'conversation'
            ? 'Delete Conversation?'
            : 'Delete Memory?'
        }
        message="This action permanently removes the selected record."
        confirmLabel="Delete"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
