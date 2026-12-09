import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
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

export default function ResearchView() {
  const [query, setQuery] = useState('');
  const [depth, setDepth] = useState('basic');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const runSearch = async (searchText) => {
    const clean = (searchText ?? query).trim();
    if (!clean || loading) return;
    setQuery(clean);
    setError('');
    setLoading(true);
    try {
      const data = await api.searchWeb({
        query: clean,
        search_depth: depth,
        max_results: 5,
      });
      setResult(data);
    } catch (err) {
      setError(err.message || 'Web research failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="jarvis-card rounded-3xl p-6">
        <div className="flex items-center gap-2.5">
          <Globe className="h-5 w-5 text-cyan-400" />
          <h2 className="text-xl font-bold text-white">Intelligent Web Research</h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Powered by Tavily Live Search &amp; OpenAI synthesis. Verified source facts are separated from AI conclusions.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch();
          }}
          className="mt-5 flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask a research question or compare two technologies..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <select
            value={depth}
            onChange={(e) => setDepth(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-sm text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="basic">Standard Search</option>
            <option value="advanced">Deep Search</option>
          </select>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            <span>Research</span>
          </button>
        </form>

        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTED_QUERIES.map((q) => (
            <button
              key={q}
              onClick={() => runSearch(q)}
              className="rounded-full border border-slate-700/80 bg-slate-900/70 px-3 py-1 text-xs text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-300"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {result && (
        <div className="space-y-6">
          <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 px-4 py-2.5 text-xs text-cyan-200">
            {result.distinction_notice}
          </div>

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
