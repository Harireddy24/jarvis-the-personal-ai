import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  Loader2,
  MessageSquareShare,
  Pause,
  Play,
  Plus,
  Power,
  Rocket,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
  Workflow,
  XCircle,
} from 'lucide-react';
import ConfirmModal from '../components/ConfirmModal';
import { api } from '../services/api';

const RUN_BADGE = {
  queued: 'border-slate-600 bg-slate-800 text-slate-300',
  planning: 'border-blue-500/40 bg-blue-500/15 text-blue-200',
  running: 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200',
  awaiting_approval: 'border-amber-400/50 bg-amber-500/20 text-amber-200',
  completed: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  failed: 'border-red-500/40 bg-red-500/15 text-red-300',
  paused: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  cancelled: 'border-slate-700 bg-slate-900 text-slate-400',
};

const MISSION_PRESETS = [
  'Research the latest multi-agent AI architectures and generate a clean Python starter template',
  'Retrieve my saved preferences, summarize my pending tasks, and create a prioritized daily schedule',
  'Analyze the attached dataset and summarize key metrics with anomalies',
];

export default function AgentsView() {
  const [tab, setTab] = useState('mission'); // 'mission' | 'agents' | 'history' | 'data' | 'workflows'
  const [agents, setAgents] = useState([]);
  const [runs, setRuns] = useState([]);
  const [activeRun, setActiveRun] = useState(null);
  const [runFilter, setRunFilter] = useState('all');

  const [goal, setGoal] = useState('');
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [launching, setLaunching] = useState(false);

  // Data Analyst state
  const [datasets, setDatasets] = useState([]);
  const [selectedDataset, setSelectedDataset] = useState(null);
  const [uploadingDataset, setUploadingDataset] = useState(false);

  // Automation Workflows state
  const [workflows, setWorkflows] = useState([]);
  const [wfName, setWfName] = useState('');
  const [wfAction, setWfAction] = useState('daily_briefing');
  const [wfQueryOrUrl, setWfQueryOrUrl] = useState('');
  const [wfCron, setWfCron] = useState('0 9 * * *');
  const [creatingWf, setCreatingWf] = useState(false);
  const [runningWfId, setRunningWfId] = useState(null);
  const [pendingWfRun, setPendingWfRun] = useState(null);
  const [deleteWfTarget, setDeleteWfTarget] = useState(null);

  const [error, setError] = useState('');

  const loadAll = async (filterVal = runFilter) => {
    try {
      const [ag, rn, ds, wf] = await Promise.all([
        api.listAgents().catch(() => []),
        api.listAgentRuns(filterVal).catch(() => []),
        api.listDatasets().catch(() => []),
        api.listWorkflows().catch(() => []),
      ]);
      setAgents(ag);
      setRuns(rn);
      setDatasets(ds);
      if (ds.length > 0 && !selectedDataset) setSelectedDataset(ds[0]);
      setWorkflows(wf);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll(runFilter);
  }, [runFilter]);

  // Poll live while an active run is executing
  useEffect(() => {
    if (
      !activeRun ||
      !['queued', 'planning', 'running'].includes(activeRun.status)
    ) {
      return;
    }
    const timer = setInterval(async () => {
      try {
        const updated = await api.getAgentRun(activeRun.id);
        setActiveRun(updated);
        if (!['queued', 'planning', 'running'].includes(updated.status)) {
          loadAll(runFilter);
        }
      } catch {
        // ignore transient poll error
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [activeRun?.id, activeRun?.status]);

  const handleLaunchMission = async (e) => {
    e.preventDefault();
    if (!goal.trim() || launching) return;
    setError('');
    setLaunching(true);
    try {
      const created = await api.createAgentRun({
        goal: goal.trim(),
        run_in_background: true,
        max_retries: 2,
        dataset_id: selectedDatasetId ? Number(selectedDatasetId) : null,
      });
      setActiveRun(created);
      setGoal('');
      await loadAll(runFilter);
    } catch (err) {
      setError(err.message || 'Failed to launch autonomous mission.');
    } finally {
      setLaunching(false);
    }
  };

  const handleInspectRun = async (runId) => {
    setError('');
    try {
      const detail = await api.getAgentRun(runId);
      setActiveRun(detail);
      setTab('mission');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleApproval = async (approve) => {
    if (!activeRun) return;
    setError('');
    try {
      const updated = await api.approveAgentRun(activeRun.id, approve);
      setActiveRun(updated);
      await loadAll(runFilter);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRunControl = async (action) => {
    if (!activeRun) return;
    setError('');
    try {
      if (action === 'pause') await api.pauseAgentRun(activeRun.id);
      if (action === 'resume') await api.resumeAgentRun(activeRun.id);
      if (action === 'cancel') await api.cancelAgentRun(activeRun.id);
      const detail = await api.getAgentRun(activeRun.id);
      setActiveRun(detail);
      await loadAll(runFilter);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAgentControl = async (agentId, action) => {
    setError('');
    try {
      const updated = await api.controlAgent(agentId, action);
      setAgents((prev) =>
        prev.map((a) => (a.agent_id === agentId ? updated : a))
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDatasetUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadingDataset(true);
    try {
      const ds = await api.uploadDataset(file);
      setDatasets((prev) => [ds, ...prev]);
      setSelectedDataset(ds);
      setSelectedDatasetId(String(ds.id));
    } catch (err) {
      setError(err.message || 'Dataset upload failed.');
    } finally {
      setUploadingDataset(false);
      e.target.value = '';
    }
  };

  const handleCreateWorkflow = async (e) => {
    e.preventDefault();
    if (!wfName.trim()) return;
    setError('');
    setCreatingWf(true);
    try {
      const config = {};
      if (wfAction === 'research_digest' && wfQueryOrUrl.trim()) {
        config.query = wfQueryOrUrl.trim();
      }
      if (wfAction === 'approved_webhook') {
        config.url = wfQueryOrUrl.trim();
      }
      const created = await api.createWorkflow({
        name: wfName.trim(),
        action_type: wfAction,
        config_json: config,
        schedule_cron: wfCron.trim() || null,
        requires_approval: true,
      });
      setWorkflows((prev) => [created, ...prev]);
      setWfName('');
      setWfQueryOrUrl('');
    } catch (err) {
      setError(err.message);
    } finally {
      setCreatingWf(false);
    }
  };

  const handleExecuteWorkflow = async () => {
    if (!pendingWfRun) return;
    const wf = pendingWfRun;
    setPendingWfRun(null);
    setError('');
    setRunningWfId(wf.id);
    try {
      const updated = await api.runWorkflow(wf.id, true);
      setWorkflows((prev) => prev.map((w) => (w.id === wf.id ? updated : w)));
    } catch (err) {
      setError(err.message);
      await loadAll(runFilter);
    } finally {
      setRunningWfId(null);
    }
  };

  const handleDeleteWorkflow = async () => {
    if (!deleteWfTarget) return;
    try {
      await api.deleteWorkflow(deleteWfTarget.id);
      setWorkflows((prev) => prev.filter((w) => w.id !== deleteWfTarget.id));
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteWfTarget(null);
    }
  };

  const completedCount = runs.filter((r) => r.status === 'completed').length;
  const failedCount = runs.filter((r) => r.status === 'failed').length;
  const activeCount = runs.filter((r) =>
    ['queued', 'planning', 'running', 'awaiting_approval'].includes(r.status)
  ).length;

  return (
    <div className="space-y-6">
      {/* Header & Navigation */}
      <div className="jarvis-card rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600/30 to-cyan-400/30 text-cyan-300 shadow-cyanGlow">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">
                Autonomous Multi-Agent Command Center
              </h2>
              <p className="text-xs text-slate-400">
                1 Master AI Agent orchestrating 7 specialized agents with parallel execution, handoffs &amp; human approval gates.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { id: 'mission', label: 'Mission Control' },
              { id: 'agents', label: `Agents (${agents.length})` },
              { id: 'history', label: `Run History (${runs.length})` },
              { id: 'data', label: `Data Analyst (${datasets.length})` },
              { id: 'workflows', label: `Automations (${workflows.length})` },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  tab === t.id
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
                    : 'border border-slate-700 bg-slate-900/70 text-slate-300 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] text-slate-400">Online Agents</p>
            <p className="mt-1 text-xl font-bold text-cyan-300">
              {agents.filter((a) => a.status === 'active').length}/{agents.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] text-slate-400">Active Missions</p>
            <p className="mt-1 text-xl font-bold text-blue-300">{activeCount}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] text-slate-400">Completed Runs</p>
            <p className="mt-1 text-xl font-bold text-emerald-300">{completedCount}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] text-slate-400">Failed Runs</p>
            <p className="mt-1 text-xl font-bold text-red-300">{failedCount}</p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* TAB 1: AUTONOMOUS MISSION CONTROL */}
      {tab === 'mission' && (
        <div className="space-y-6">
          <form
            onSubmit={handleLaunchMission}
            className="jarvis-card space-y-4 rounded-2xl p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-white">
                Delegate Complex Goal to Master Agent
              </h3>
              {datasets.length > 0 && (
                <select
                  value={selectedDatasetId}
                  onChange={(e) => setSelectedDatasetId(e.target.value)}
                  className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-xs text-slate-200"
                >
                  <option value="">No dataset attached</option>
                  {datasets.map((ds) => (
                    <option key={ds.id} value={ds.id}>
                      Attach Dataset: {ds.filename} ({ds.row_count} rows)
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                required
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="e.g., Research latest Python AI frameworks, compare top 3, and generate a FastAPI starter script..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={launching || !goal.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-6 py-3 text-sm font-semibold text-white shadow-cyanGlow transition hover:brightness-110 disabled:opacity-50"
              >
                {launching ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Rocket className="h-4 w-4" />
                )}
                <span>Launch Mission</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {MISSION_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setGoal(p)}
                  className="rounded-full border border-slate-700/80 bg-slate-900/70 px-3 py-1 text-xs text-slate-300 hover:border-cyan-400/50 hover:text-cyan-300"
                >
                  {p}
                </button>
              ))}
            </div>
          </form>

          {activeRun && (
            <div className="space-y-6">
              {/* Run Status & Controls */}
              <div className="jarvis-card rounded-2xl p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono text-slate-400">
                        MISSION #{activeRun.id}
                      </span>
                      <span
                        className={`rounded-full border px-3 py-0.5 text-xs font-semibold uppercase ${
                          RUN_BADGE[activeRun.status] || RUN_BADGE.queued
                        }`}
                      >
                        {activeRun.status.replaceAll('_', ' ')}
                      </span>
                      {['queued', 'planning', 'running'].includes(
                        activeRun.status
                      ) && <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />}
                    </div>
                    <h3 className="mt-2 text-base font-bold text-white">
                      {activeRun.goal}
                    </h3>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {activeRun.status === 'running' && (
                      <button
                        onClick={() => handleRunControl('pause')}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        Pause
                      </button>
                    )}
                    {activeRun.status === 'paused' && (
                      <button
                        onClick={() => handleRunControl('resume')}
                        className="inline-flex items-center gap-1 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Resume
                      </button>
                    )}
                    {!['completed', 'cancelled', 'failed'].includes(
                      activeRun.status
                    ) && (
                      <button
                        onClick={() => handleRunControl('cancel')}
                        className="inline-flex items-center gap-1 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-200"
                      >
                        <Square className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    )}
                  </div>
                </div>

                {/* Human Approval Gate */}
                {activeRun.status === 'awaiting_approval' && (
                  <div className="mt-4 rounded-2xl border border-amber-400/50 bg-amber-500/10 p-4">
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                      <div className="flex-1">
                        <p className="text-sm font-semibold text-amber-200">
                          Human Approval Required
                        </p>
                        <p className="mt-1 text-xs text-amber-100/90">
                          {activeRun.approval_reason}
                        </p>
                        <div className="mt-3 flex gap-2">
                          <button
                            onClick={() => handleApproval(true)}
                            className="rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                          >
                            Approve &amp; Execute
                          </button>
                          <button
                            onClick={() => handleApproval(false)}
                            className="rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/25"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeRun.error_message && (
                  <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
                    {activeRun.error_message}
                  </div>
                )}
              </div>

              {/* Subtasks & Inter-Agent Communication */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="jarvis-card rounded-2xl p-5">
                  <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
                    <Activity className="h-4 w-4 text-cyan-400" />
                    <span>Delegated Subtasks ({activeRun.subtasks?.length || 0})</span>
                  </h4>
                  <div className="space-y-3">
                    {(activeRun.subtasks || []).map((st) => (
                      <div
                        key={st.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white">
                            Step {st.step_index}: {st.title}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] uppercase ${
                              RUN_BADGE[st.status] || RUN_BADGE.queued
                            }`}
                          >
                            {st.status}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-cyan-300">
                          Agent: {st.agent_id}
                          {st.depends_on_step
                            ? ` • Depends on Step ${st.depends_on_step}`
                            : ' • Parallel ready'}
                        </p>
                        {st.error_log && (
                          <p className="mt-1.5 text-xs text-red-300">
                            {st.error_log}
                          </p>
                        )}
                        {st.output_text && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-xs text-slate-400 hover:text-cyan-300">
                              View agent output
                            </summary>
                            <div className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-900/90 p-2.5 text-xs text-slate-200">
                              {st.output_text}
                            </div>
                          </details>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="jarvis-card rounded-2xl p-5">
                  <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
                    <MessageSquareShare className="h-4 w-4 text-cyan-400" />
                    <span>
                      Agent-to-Agent Communication ({activeRun.messages?.length || 0})
                    </span>
                  </h4>
                  <div className="max-h-96 space-y-2.5 overflow-y-auto">
                    {(activeRun.messages || []).map((m) => (
                      <div
                        key={m.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-cyan-300">
                            {m.from_agent_id} → {m.to_agent_id}
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 uppercase text-slate-300">
                            {m.message_type}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-300">{m.content}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Final Report */}
              {activeRun.final_report && (
                <div className="jarvis-card rounded-2xl border border-emerald-500/30 p-6">
                  <div className="mb-3 flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                    <h4 className="text-base font-bold text-white">
                      Master Agent Verified Final Report
                    </h4>
                  </div>
                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                    {activeRun.final_report}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: AGENT MANAGEMENT */}
      {tab === 'agents' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {agents.map((ag) => (
            <div key={ag.agent_id} className="jarvis-card flex flex-col justify-between gap-4 rounded-2xl p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Bot className="h-4 w-4 text-cyan-400" />
                      <h3 className="font-bold text-white">{ag.name}</h3>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                      ID: {ag.agent_id}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                      ag.status === 'active'
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : ag.status === 'paused'
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    {ag.status} • {ag.execution_state}
                  </span>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
                  {ag.description}
                </p>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {ag.available_tools.map((tool) => (
                    <span
                      key={tool}
                      className="rounded-md border border-slate-800 bg-slate-950/70 px-2 py-0.5 font-mono text-[10px] text-cyan-300"
                    >
                      {tool}
                    </span>
                  ))}
                </div>

                <div className="mt-3 flex gap-4 text-xs text-slate-400">
                  <span>Completed: <strong className="text-emerald-300">{ag.tasks_completed}</strong></span>
                  <span>Failed: <strong className="text-red-300">{ag.tasks_failed}</strong></span>
                </div>

                {ag.last_error && (
                  <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-[11px] text-red-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="line-clamp-2">{ag.last_error}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-800 pt-3">
                {ag.status !== 'active' && (
                  <button
                    onClick={() =>
                      handleAgentControl(
                        ag.agent_id,
                        ag.status === 'paused' ? 'resume' : 'activate'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {ag.status === 'paused' ? 'Resume' : 'Activate'}
                  </button>
                )}
                {ag.status === 'active' && (
                  <button
                    onClick={() => handleAgentControl(ag.agent_id, 'pause')}
                    className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    Pause
                  </button>
                )}
                {ag.agent_id !== 'master-agent' && ag.status !== 'inactive' && (
                  <button
                    onClick={() => handleAgentControl(ag.agent_id, 'deactivate')}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-red-500/40 hover:text-red-300"
                  >
                    <Power className="h-3.5 w-3.5" />
                    Deactivate
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: EXECUTION HISTORY */}
      {tab === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'all', label: 'All' },
              { id: 'running', label: 'Running' },
              { id: 'awaiting_approval', label: 'Awaiting Approval' },
              { id: 'completed', label: 'Completed' },
              { id: 'failed', label: 'Failed' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setRunFilter(f.id)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold ${
                  runFilter === f.id
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
                    : 'border border-slate-800 bg-slate-900 text-slate-400 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {runs.length === 0 ? (
            <div className="jarvis-card rounded-2xl p-8 text-center text-sm text-slate-400">
              No autonomous mission runs recorded yet.
            </div>
          ) : (
            <div className="space-y-3">
              {runs.map((r) => (
                <button
                  key={r.id}
                  onClick={() => handleInspectRun(r.id)}
                  className="jarvis-card flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-left transition hover:border-cyan-400/50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-slate-400">
                        #{r.id}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                          RUN_BADGE[r.status] || RUN_BADGE.queued
                        }`}
                      >
                        {r.status.replaceAll('_', ' ')}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-sm font-semibold text-white">
                      {r.goal}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Started {new Date(r.created_at).toLocaleString()}
                      {r.retry_count > 0 ? ` • Retries: ${r.retry_count}` : ''}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-cyan-300">
                    Inspect →
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: DATA ANALYST LAB */}
      {tab === 'data' && (
        <div className="space-y-6">
          <div className="jarvis-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-6">
            <div>
              <h3 className="font-bold text-white">
                Data Analyst Agent (CSV &amp; Excel)
              </h3>
              <p className="text-xs text-slate-400">
                Upload `.csv` or `.xlsx` datasets to clean rows, compute metrics, render charts, and download reports.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-semibold text-white shadow-cyanGlow">
              {uploadingDataset ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span>{uploadingDataset ? 'Analyzing...' : 'Upload CSV / Excel'}</span>
              <input
                type="file"
                accept=".csv,.xlsx"
                onChange={handleDatasetUpload}
                className="hidden"
                disabled={uploadingDataset}
              />
            </label>
          </div>

          {selectedDataset && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="jarvis-card space-y-4 rounded-2xl p-6 lg:col-span-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="h-5 w-5 text-cyan-400" />
                    <h4 className="font-semibold text-white">
                      Chart Visualization ({selectedDataset.filename})
                    </h4>
                  </div>
                  <button
                    onClick={() =>
                      api.downloadDatasetReport(
                        selectedDataset.id,
                        `${selectedDataset.filename}_report.md`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Report
                  </button>
                </div>

                {selectedDataset.chart_data_json?.length > 0 ? (
                  <div className="space-y-2.5 pt-2">
                    {(() => {
                      const maxVal = Math.max(
                        1,
                        ...selectedDataset.chart_data_json.map((d) =>
                          Math.abs(Number(d.value) || 0)
                        )
                      );
                      return selectedDataset.chart_data_json.map((item, idx) => {
                        const pct = Math.round(
                          (Math.abs(Number(item.value) || 0) / maxVal) * 100
                        );
                        return (
                          <div key={idx} className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="truncate text-slate-300">
                                {item.label}
                              </span>
                              <span className="font-mono text-cyan-300">
                                {item.value}
                              </span>
                            </div>
                            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900">
                              <div
                                style={{ width: `${Math.max(4, pct)}%` }}
                                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400"
                              />
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    No numeric or categorical chart series generated for this file.
                  </p>
                )}
              </div>

              <div className="jarvis-card rounded-2xl p-6 lg:col-span-6">
                <h4 className="mb-3 font-semibold text-white">
                  Cleaned Dataset Report ({selectedDataset.row_count} rows)
                </h4>
                <div className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs leading-relaxed text-slate-200">
                  {selectedDataset.report_text}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: AUTOMATION & SCHEDULES */}
      {tab === 'workflows' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateWorkflow}
            className="jarvis-card space-y-4 rounded-2xl p-5 lg:col-span-5"
          >
            <div className="flex items-center gap-2">
              <Workflow className="h-5 w-5 text-cyan-400" />
              <h3 className="font-semibold text-white">
                Create Automated Workflow
              </h3>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Workflow Name
              </label>
              <input
                type="text"
                required
                value={wfName}
                onChange={(e) => setWfName(e.target.value)}
                placeholder="Morning AI Briefing"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Action Type
              </label>
              <select
                value={wfAction}
                onChange={(e) => setWfAction(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-slate-200"
              >
                <option value="daily_briefing">Daily Productivity Briefing</option>
                <option value="task_summary">Task Summary Digest</option>
                <option value="research_digest">Tavily Research Digest</option>
                <option value="approved_webhook">Approved External Webhook</option>
              </select>
            </div>

            {(wfAction === 'research_digest' ||
              wfAction === 'approved_webhook') && (
              <div>
                <label className="mb-1 block text-xs text-slate-300">
                  {wfAction === 'approved_webhook'
                    ? 'Public HTTPS Webhook URL'
                    : 'Research Topic'}
                </label>
                <input
                  type="text"
                  required
                  value={wfQueryOrUrl}
                  onChange={(e) => setWfQueryOrUrl(e.target.value)}
                  placeholder={
                    wfAction === 'approved_webhook'
                      ? 'https://api.example.com/webhook'
                      : 'Latest AI frameworks'
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white"
                />
              </div>
            )}

            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs text-slate-300">
                <Clock className="h-3.5 w-3.5 text-cyan-400" />
                <span>Cron Schedule (optional)</span>
              </label>
              <input
                type="text"
                value={wfCron}
                onChange={(e) => setWfCron(e.target.value)}
                placeholder="0 9 * * *"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 font-mono text-xs text-white"
              />
            </div>

            <button
              type="submit"
              disabled={creatingWf}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 py-2.5 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              <span>{creatingWf ? 'Saving...' : 'Save Workflow'}</span>
            </button>
          </form>

          <div className="jarvis-card space-y-3 rounded-2xl p-5 lg:col-span-7">
            <h3 className="font-semibold text-white">
              Saved Workflows ({workflows.length})
            </h3>
            {workflows.length === 0 ? (
              <p className="text-sm text-slate-400">
                No automation workflows configured yet.
              </p>
            ) : (
              workflows.map((wf) => (
                <div
                  key={wf.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-white">{wf.name}</p>
                      <p className="text-[11px] text-cyan-300">
                        {wf.action_type}
                        {wf.schedule_cron ? ` • Cron: ${wf.schedule_cron}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setPendingWfRun(wf)}
                        disabled={runningWfId === wf.id}
                        className="inline-flex items-center gap-1 rounded-xl bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                      >
                        {runningWfId === wf.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        Run Now
                      </button>
                      <button
                        onClick={() => setDeleteWfTarget(wf)}
                        className="rounded-xl p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  {wf.last_output && (
                    <div className="mt-3 rounded-lg border border-slate-800 bg-slate-900/80 p-3 text-xs text-slate-200 whitespace-pre-wrap">
                      <span
                        className={`mb-1 inline-flex items-center gap-1 font-semibold uppercase ${
                          wf.last_status === 'completed'
                            ? 'text-emerald-400'
                            : 'text-red-400'
                        }`}
                      >
                        {wf.last_status === 'completed' ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        Last Run ({wf.last_status}):
                      </span>
                      <div>{wf.last_output}</div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingWfRun)}
        title="Approve Workflow Execution?"
        message={`Confirm running automation workflow "${pendingWfRun?.name}" (${pendingWfRun?.action_type})?`}
        confirmLabel="Approve & Run"
        onConfirm={handleExecuteWorkflow}
        onCancel={() => setPendingWfRun(null)}
      />

      <ConfirmModal
        open={Boolean(deleteWfTarget)}
        title="Delete Workflow?"
        message={`Delete "${deleteWfTarget?.name}" permanently?`}
        confirmLabel="Delete"
        danger
        onConfirm={handleDeleteWorkflow}
        onCancel={() => setDeleteWfTarget(null)}
      />
    </div>
  );
}
