import { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Circle,
  Mic,
  Plus,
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
        <h2 className="text-xl font-bold text-white">Personal Task Manager</h2>
        <p className="mt-1 text-xs text-slate-400">
          Create tasks via text or voice dictation, assign due dates, and track completion.
        </p>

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
              placeholder="Task title..."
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
            placeholder="Optional notes or details..."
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
          tasks.map((task) => (
            <div
              key={task.id}
              className="jarvis-card flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4"
            >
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
                    {task.title}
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

              <button
                onClick={() => setDeleteTarget(task)}
                className="rounded-xl p-2 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                aria-label="Delete task"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))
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
