import { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  Loader2,
  Mic,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import ConfirmModal from '../components/ConfirmModal';
import { useVoice } from '../hooks/useVoice';
import { api } from '../services/api';

export default function TasksView({ user }) {
  const [tasks, setTasks] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'pending' | 'completed' | 'upcoming'
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState('medium');
  const [createdVia, setCreatedVia] = useState('text');
  const [executingTaskId, setExecutingTaskId] = useState(null);
  const [taskSourcesMap, setTaskSourcesMap] = useState({});
  const [copiedTaskId, setCopiedTaskId] = useState(null);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);

  const { speechSupported, isListening, startListening, stopListening } =
    useVoice(user?.voice_preferences);

  const loadTasks = async (activeFilter = filter) => {
    try {
      const statusParam =
        activeFilter === 'upcoming' ? 'pending' : activeFilter;
      const upcomingOnly = activeFilter === 'upcoming';
      const data = await api.listTasks(statusParam, upcomingOnly);
      setTasks(data);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadTasks(filter);
  }, [filter]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setError('');
    try {
      const created = await api.createTask({
        title: title.trim(),
        description: description.trim() || null,
        due_date: dueDate ? new Date(dueDate).toISOString() : null,
        priority,
        created_via: createdVia,
      });
      setTasks((prev) => [created, ...prev]);
      setTitle('');
      setDescription('');
      setDueDate('');
      setCreatedVia('text');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleVoiceFill = () => {
    if (isListening) {
      stopListening();
      return;
    }
    startListening((spoken) => {
      setTitle(spoken);
      setCreatedVia('voice');
    });
  };

  const handleToggleComplete = async (task) => {
    try {
      const updated = await api.updateTask(task.id, {
        is_completed: !task.is_completed,
      });
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleExecuteTask = async (task) => {
    if (executingTaskId !== null) return;
    setError('');
    setExecutingTaskId(task.id);
    try {
      const res = await api.executeTask(task.id, {
        use_web_search: true,
        auto_complete: true,
      });
      setTasks((prev) => prev.map((t) => (t.id === res.task.id ? res.task : t)));
      if (res.sources?.length) {
        setTaskSourcesMap((prev) => ({ ...prev, [task.id]: res.sources }));
      }
    } catch (err) {
      setError(err.message || 'Failed to perform task with AI.');
    } finally {
      setExecutingTaskId(null);
    }
  };

  const handleCopyResult = (taskId, text) => {
    navigator.clipboard?.writeText(text || '');
    setCopiedTaskId(taskId);
    setTimeout(() => setCopiedTaskId(null), 1500);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteTask(deleteTarget.id);
      setTasks((prev) => prev.filter((t) => t.id !== deleteTarget.id));
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="jarvis-card rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-white">Personal Task Manager</h2>
            <p className="mt-1 text-xs text-slate-400">
              Create tasks via text or voice, and click <strong>Perform with AI</strong> to let ZETESIS AI actually execute the task and generate the deliverable.
            </p>
          </div>
          <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-medium text-cyan-200">
            Chat/Voice: &ldquo;Perform task #1&rdquo; or &ldquo;Break down ... into tasks&rdquo;
          </span>
        </div>

        <form onSubmit={handleCreate} className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="flex gap-2 md:col-span-5">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setCreatedVia('text');
              }}
              placeholder="Task title (e.g., Draft project status email, Research React 19)..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            {speechSupported && (
              <button
                type="button"
                onClick={handleVoiceFill}
                title="Dictate task title"
                className={`rounded-xl border px-3 transition ${
                  isListening
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-400'
                }`}
              >
                <Mic className="h-4 w-4" />
              </button>
            )}
          </div>

          <input
            type="datetime-local"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-sm text-slate-200 focus:border-cyan-400 focus:outline-none md:col-span-3"
          />

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-sm text-slate-200 focus:border-cyan-400 focus:outline-none md:col-span-2"
          >
            <option value="low">Low Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="high">High Priority</option>
          </select>

          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 md:col-span-2"
          >
            <Plus className="h-4 w-4" />
            <span>Add Task</span>
          </button>

          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional instructions or details for ZETESIS AI..."
            className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2 text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-400 focus:outline-none md:col-span-12"
          />
        </form>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'all', label: 'All Tasks' },
          { id: 'pending', label: 'Pending' },
          { id: 'upcoming', label: 'Upcoming' },
          { id: 'completed', label: 'Completed' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilter(tab.id)}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
              filter === tab.id
                ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
                : 'border border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Task List */}
      <div className="space-y-3">
        {tasks.length === 0 ? (
          <div className="jarvis-card rounded-2xl p-8 text-center text-sm text-slate-400">
            No tasks match the selected filter.
          </div>
        ) : (
          tasks.map((task) => {
            const isRunning = executingTaskId === task.id;
            const taskSources = taskSourcesMap[task.id] || [];
            return (
              <div
                key={task.id}
                className="jarvis-card space-y-3 rounded-2xl px-5 py-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <button
                      onClick={() => handleToggleComplete(task)}
                      className="mt-0.5 text-cyan-400 hover:scale-110"
                      aria-label="Toggle task completion"
                    >
                      {task.is_completed ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                      ) : (
                        <Circle className="h-5 w-5 text-slate-500 hover:text-cyan-300" />
                      )}
                    </button>
                    <div>
                      <p
                        className={`text-sm font-semibold ${
                          task.is_completed ? 'line-through text-slate-500' : 'text-white'
                        }`}
                      >
                        #{task.id} · {task.title}
                      </p>
                      {task.description && (
                        <p className="mt-0.5 text-xs text-slate-400">{task.description}</p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        {task.due_date && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3 text-cyan-400" />
                            {new Date(task.due_date).toLocaleString()}
                          </span>
                        )}
                        <span className="rounded-full border border-slate-700 px-2 py-0.5 uppercase">
                          {task.priority}
                        </span>
                        <span className="rounded-full border border-slate-800 px-2 py-0.5">
                          via {task.created_via}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleExecuteTask(task)}
                      disabled={executingTaskId !== null}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-50"
                    >
                      {isRunning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {isRunning
                          ? 'Performing...'
                          : task.ai_result
                          ? 'Re-run AI'
                          : 'Perform with AI'}
                      </span>
                    </button>
                    <button
                      onClick={() => setDeleteTarget(task)}
                      className="rounded-xl p-2 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                      aria-label="Delete task"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {task.ai_result && (
                  <div className="rounded-2xl border border-cyan-500/25 bg-slate-950/80 p-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>
                          Completed Deliverable
                          {task.executed_at
                            ? ` • ${new Date(task.executed_at).toLocaleString()}`
                            : ''}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyResult(task.id, task.ai_result)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-300"
                      >
                        {copiedTaskId === task.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200">
                      {task.ai_result}
                    </p>
                    {taskSources.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-800 pt-2.5">
                        {taskSources.map((src, idx) => (
                          <a
                            key={idx}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-full border border-cyan-500/25 bg-slate-900 px-2.5 py-0.5 text-[11px] text-cyan-300 hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>[{idx + 1}] {src.title}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Task?"
        message={`Delete "${deleteTarget?.title}" permanently?`}
        confirmLabel="Delete Task"
        danger
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
