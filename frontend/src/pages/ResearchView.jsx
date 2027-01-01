import { useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Database,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  Loader2,
  MapPin,
  MessageSquare,
  Search,
  Sparkles,
} from 'lucide-react';
import { api } from '../services/api';

const SUGGESTED_QUERIES = [
  'What are the latest AI developments?',
  'Find current technology news',
  'Compare FastAPI vs Django for AI APIs',
  'Explain retrieval-augmented generation (RAG)',
];

const HIT_META = {
  task: { label: 'Task', icon: CheckCircle2, color: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
  memory: { label: 'Memory', icon: Database, color: 'text-purple-300 border-purple-500/30 bg-purple-500/10' },
  document: { label: 'PDF Doc', icon: FileText, color: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
  conversation: { label: 'Chat', icon: MessageSquare, color: 'text-cyan-300 border-cyan-500/30 bg-cyan-500/10' },
  location: { label: 'Location', icon: MapPin, color: 'text-blue-300 border-blue-500/30 bg-blue-500/10' },
  agent_run: { label: 'Agent Run', icon: Bot, color: 'text-teal-300 border-teal-500/30 bg-teal-500/10' },
};

export default function ResearchView({ onNavigate, onOpenConversation }) {
  const [searchScope, setSearchScope] = useState('web'); // 'web' | 'workspace'
  const [query, setQuery] = useState('');
  const [depth, setDepth] = useState('advanced');
  const [topic, setTopic] = useState('general');
  const [timeRange, setTimeRange] = useState('');
  const [maxResults, setMaxResults] = useState(8);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [workspaceResult, setWorkspaceResult] = useState(null);

  const runSearch = async (searchText, scopeOverride) => {
    const clean = (searchText ?? query).trim();
    const activeScope = scopeOverride || searchScope;
    if (!clean || loading) return;
    setQuery(clean);
    setError('');
    setLoading(true);
    try {
      if (activeScope === 'workspace') {
        const data = await api.searchWorkspace(clean, 30);
        setWorkspaceResult(data);
      } else {
        const data = await api.searchWeb({
          query: clean,
          search_depth: depth,
          max_results: Number(maxResults),
          topic,
          time_range: timeRange || null,
        });
        setResult(data);
      }
    } catch (err) {
      setError(err.message || 'Search failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenHit = (hit) => {
    if (hit.item_type === 'conversation' && onOpenConversation) {
      onOpenConversation(hit.item_id);
      return;
    }
    onNavigate?.(hit.section);
  };

  return (
    <div className="space-y-6">
      <div className="jarvis-card rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <Globe className="h-5 w-5 text-cyan-400" />
              <h2 className="text-xl font-bold text-white">
                Intelligent Web &amp; Workspace Research
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Multi-query Tavily web search (with topic &amp; recency filters) plus unified search across your Tasks, PDFs, Memories, and Chats.
            </p>
          </div>

          <div className="grid grid-cols-2 rounded-xl border border-slate-800 bg-slate-950/80 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setSearchScope('web');
                setError('');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition ${
                searchScope === 'web'
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Live Web</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchScope('workspace');
                setError('');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition ${
                searchScope === 'workspace'
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Workspace</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch();
          }}
          className="mt-5 space-y-3"
        >
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  searchScope === 'workspace'
                    ? 'Search across your saved tasks, memories, PDFs, chats, locations...'
                    : 'Ask a deep research question, news lookup, or comparison...'
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || query.trim().length < 2}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              <span>{searchScope === 'workspace' ? 'Search Workspace' : 'Research'}</span>
            </button>
          </div>

          {searchScope === 'web' && (
            <div className="flex flex-wrap gap-2.5 text-xs">
              <select
                value={depth}
                onChange={(e) => setDepth(e.target.value)}
                aria-label="Search depth"
                className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-slate-200 focus:border-cyan-400 focus:outline-none"
              >
                <option value="advanced">Deep Multi-Query Search</option>
                <option value="basic">Fast Standard Search</option>
              </select>

              <select
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                aria-label="Search topic"
                className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-slate-200 focus:border-cyan-400 focus:outline-none"
              >
                <option value="general">Topic: General Web</option>
                <option value="news">Topic: Live News</option>
                <option value="finance">Topic: Finance &amp; Markets</option>
              </select>

              <select
                value={timeRange}
                onChange={(e) => setTimeRange(e.target.value)}
                aria-label="Time filter"
                className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-slate-200 focus:border-cyan-400 focus:outline-none"
              >
                <option value="">Time: Any Time</option>
                <option value="day">Past 24 Hours</option>
                <option value="week">Past Week</option>
                <option value="month">Past Month</option>
                <option value="year">Past Year</option>
              </select>

              <select
                value={maxResults}
                onChange={(e) => setMaxResults(Number(e.target.value))}
                aria-label="Max sources"
                className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-slate-200 focus:border-cyan-400 focus:outline-none"
              >
                <option value={5}>Up to 5 sources</option>
                <option value={8}>Up to 8 sources</option>
                <option value={12}>Up to 12 sources</option>
              </select>
            </div>
          )}
        </form>

        {searchScope === 'web' && (
          <div className="mt-4 flex flex-wrap gap-2">
            {SUGGESTED_QUERIES.map((q) => (
              <button
                key={q}
                onClick={() => runSearch(q, 'web')}
                className="rounded-full border border-slate-700/80 bg-slate-900/70 px-3 py-1 text-xs text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-300"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {searchScope === 'workspace' && workspaceResult && (
        <div className="jarvis-card rounded-2xl p-6">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold text-white">
              Workspace Matches for &ldquo;{workspaceResult.query}&rdquo; ({workspaceResult.total_hits})
            </h3>
          </div>
          {workspaceResult.hits.length === 0 ? (
            <p className="text-sm text-slate-400">
              No matching tasks, memories, PDFs, chats, or agent runs found for &ldquo;{workspaceResult.query}&rdquo;.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {workspaceResult.hits.map((hit) => {
                const meta = HIT_META[hit.item_type] || HIT_META.task;
                const Icon = meta.icon;
                return (
                  <button
                    key={`${hit.item_type}-${hit.item_id}`}
                    type="button"
                    onClick={() => handleOpenHit(hit)}
                    className="group rounded-2xl border border-slate-800 bg-slate-950/75 p-4 text-left transition hover:border-cyan-400/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.color}`}
                      >
                        <Icon className="h-3 w-3" />
                        {meta.label}
                      </span>
                      <ArrowUpRight className="h-4 w-4 text-slate-500 group-hover:text-cyan-300" />
                    </div>
                    <p className="mt-2 text-sm font-semibold text-white group-hover:text-cyan-200">
                      {hit.title}
                    </p>
                    <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-400">
                      {hit.snippet}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {searchScope === 'web' && result && (
        <div className="space-y-6">
          <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 px-4 py-2.5 text-xs text-cyan-200">
            {result.distinction_notice}
          </div>

          {result.sub_queries_used?.length > 1 && (
            <div className="jarvis-card rounded-2xl px-5 py-3.5">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Multi-Query Angles Executed ({result.sub_queries_used.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {result.sub_queries_used.map((sq, i) => (
                  <span
                    key={i}
                    className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-200"
                  >
                    {sq}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Verified Facts */}
            <div className="jarvis-card rounded-2xl p-6">
              <div className="mb-3 flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                <h3 className="font-semibold text-white">
                  Verified Information from Sources
                </h3>
              </div>
              <ul className="space-y-2.5 text-sm text-slate-200">
                {result.verified_summary_points.map((pt, idx) => (
                  <li
                    key={idx}
                    className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 leading-relaxed"
                  >
                    {pt}
                  </li>
                ))}
              </ul>
            </div>

            {/* AI Synthesis */}
            <div className="jarvis-card rounded-2xl p-6">
              <div className="mb-3 flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-cyan-400" />
                <h3 className="font-semibold text-white">
                  AI-Generated Analysis &amp; Conclusions
                </h3>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                {result.ai_analysis_and_conclusions}
              </p>

              {result.follow_up_questions?.length > 0 && (
                <div className="mt-5 border-t border-slate-800 pt-4">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Explore Follow-Up Research
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {result.follow_up_questions.map((fq) => (
                      <button
                        key={fq}
                        onClick={() => runSearch(fq, 'web')}
                        className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-200 hover:border-cyan-400 hover:bg-cyan-500/20"
                      >
                        {fq}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Clickable Sources */}
          <div className="jarvis-card rounded-2xl p-6">
            <h3 className="mb-4 font-semibold text-white">
              Retrieved Web Sources ({result.verified_sources.length})
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {result.verified_sources.map((src, idx) => (
                <a
                  key={idx}
                  href={src.url}
                  target="_blank"
                  rel="noreferrer"
                  className="group rounded-xl border border-slate-800 bg-slate-950/70 p-4 transition hover:border-cyan-400/50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-cyan-300 group-hover:underline">
                      [{idx + 1}] {src.title}
                    </p>
                    <ExternalLink className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-cyan-300" />
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-500">{src.url}</p>
                  <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-slate-300">
                    {src.snippet}
                  </p>
                </a>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
