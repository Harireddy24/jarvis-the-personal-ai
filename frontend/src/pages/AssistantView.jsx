import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Languages,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
  Volume2,
  X,
} from 'lucide-react';
import ConfirmModal from '../components/ConfirmModal';
import { SUPPORTED_LANGUAGES } from '../constants/languages';
import { useVoice } from '../hooks/useVoice';
import { api } from '../services/api';

const GEMINI_SUGGESTION_CARDS = [
  {
    title: 'Latest AI & Tech News',
    prompt: 'What are the latest AI developments this week?',
    webSearch: true,
    icon: Globe,
  },
  {
    title: 'Compare Tech Stacks',
    prompt: 'Compare FastAPI vs Node.js for building scalable AI assistants.',
    webSearch: false,
    icon: Sparkles,
  },
  {
    title: 'Break Down Goal into Tasks',
    prompt: 'Break down preparing for my full-stack AI interview into tasks',
    webSearch: false,
    icon: Bot,
  },
  {
    title: 'Perform a Task for Me',
    prompt: 'Perform task: Research top 5 Python FastAPI best practices for production',
    webSearch: true,
    icon: Sparkles,
  },
];

export default function AssistantView({
  user,
  activeConversationId,
  onConversationChange,
  initialPrompt,
  onConsumeInitialPrompt,
}) {
  const [messages, setMessages] = useState([]);
  const [conversationTitle, setConversationTitle] = useState('New Conversation');
  const [input, setInput] = useState('');
  const [searchMode, setSearchMode] = useState('auto'); // 'auto' | 'on' | 'off'
  const [selectedLang, setSelectedLang] = useState(
    user?.voice_preferences?.language || 'en-US'
  );
  const [documents, setDocuments] = useState([]);
  const [attachedDoc, setAttachedDoc] = useState(null);
  const [showDocPicker, setShowDocPicker] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [followUps, setFollowUps] = useState([]);
  const [copiedId, setCopiedId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingProposal, setPendingProposal] = useState(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const bottomRef = useRef(null);
  const {
    speechSupported,
    isListening,
    interimTranscript,
    isSpeaking,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    ttsSupported,
  } = useVoice({ ...(user?.voice_preferences || {}), language: selectedLang });

  useEffect(() => {
    api.listDocuments().then(setDocuments).catch(() => {});
  }, []);

  useEffect(() => {
    const loadConv = async () => {
      if (!activeConversationId) {
        setMessages([]);
        setConversationTitle('New Conversation');
        setFollowUps([]);
        return;
      }
      try {
        const detail = await api.getConversation(activeConversationId);
        setMessages(detail.messages || []);
        setConversationTitle(detail.title || 'Conversation');
      } catch (err) {
        setError(err.message);
      }
    };
    loadConv();
  }, [activeConversationId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const sendMessage = async (textOverride, webOverride) => {
    const text = (textOverride ?? input).trim();
    if (!text || loading) return;

    const forceWeb = webOverride !== undefined ? Boolean(webOverride) : searchMode === 'on';
    const allowAutoWeb = webOverride !== undefined ? Boolean(webOverride) : searchMode === 'auto';
    setError('');
    setInput('');
    setFollowUps([]);

    const tempUserMsg = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content: text,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setLoading(true);

    try {
      const res = await api.chat({
        message: text,
        conversation_id: activeConversationId || null,
        use_web_search: forceWeb,
        auto_web_search: allowAutoWeb,
        speak_mode: false,
        document_id: attachedDoc?.id || null,
        language: selectedLang,
      });

      onConversationChange(res.conversation_id);
      setConversationTitle(res.conversation_title);
      const enrichedAssistantMsg = {
        ...res.assistant_message,
        executed_actions: res.executed_actions || [],
        auto_searched: Boolean(res.auto_searched),
      };
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempUserMsg.id),
        res.user_message,
        enrichedAssistantMsg,
      ]);
      setFollowUps(res.follow_up_suggestions || []);

      if (res.memory_proposal) {
        setPendingProposal({ type: 'memory', data: res.memory_proposal });
      } else if (res.task_proposal) {
        setPendingProposal({ type: 'task', data: res.task_proposal });
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempUserMsg.id));
      setInput(text);
      setError(err.message || 'Failed to reach AI Assistant.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialPrompt && !loading) {
      const promptText = initialPrompt;
      onConsumeInitialPrompt?.();
      sendMessage(promptText);
    }
  }, [initialPrompt]);

  const handleInlinePdfUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadingPdf(true);
    try {
      const uploaded = await api.uploadDocument(file);
      setDocuments((prev) => [uploaded, ...prev]);
      setAttachedDoc(uploaded);
      setShowDocPicker(false);
    } catch (err) {
      setError(err.message || 'PDF upload failed.');
    } finally {
      setUploadingPdf(false);
      e.target.value = '';
    }
  };

  const handleVoiceDictation = () => {
    if (isListening) {
      stopListening();
      return;
    }
    startListening((spoken) => {
      setInput((prev) => (prev ? `${prev} ${spoken}` : spoken));
    }, selectedLang);
  };

  const handleCopy = (id, text) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleConfirmProposal = async () => {
    if (!pendingProposal) return;
    try {
      if (pendingProposal.type === 'memory') {
        await api.createMemory({
          category: pendingProposal.data.category,
          content: pendingProposal.data.content,
          is_approved: true,
          is_sensitive: pendingProposal.data.is_sensitive,
          explicit_consent: true,
        });
      } else if (pendingProposal.type === 'task') {
        await api.createTask({
          title: pendingProposal.data.title,
          description: pendingProposal.data.description,
          priority: pendingProposal.data.priority,
          created_via: 'text',
        });
      }
      setPendingProposal(null);
    } catch (err) {
      setError(err.message);
      setPendingProposal(null);
    }
  };

  const handleClearConversation = async () => {
    setConfirmClearOpen(false);
    if (activeConversationId) {
      try {
        await api.deleteConversation(activeConversationId);
      } catch (err) {
        setError(err.message);
      }
    }
    onConversationChange(null);
    setMessages([]);
    setFollowUps([]);
    setConversationTitle('New Conversation');
  };

  const firstName = (user?.full_name || 'User').split(' ')[0];

  return (
    <div className="flex h-[calc(100vh-8.5rem)] flex-col gap-4">
      {/* Header */}
      <div className="jarvis-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/25 to-cyan-400/25 text-cyan-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">{conversationTitle}</h2>
            <p className="text-[11px] text-slate-400">
              Gemini &amp; Google Assistant-style conversational workspace
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/80 px-2.5 py-1.5">
            <Languages className="h-3.5 w-3.5 text-cyan-400" />
            <select
              value={selectedLang}
              onChange={(e) => setSelectedLang(e.target.value)}
              aria-label="Assistant language"
              className="bg-transparent text-xs text-slate-200 focus:outline-none"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} className="bg-slate-900">
                  {l.name} ({l.nativeName})
                </option>
              ))}
            </select>
          </div>
          {isSpeaking && (
            <button
              onClick={stopSpeaking}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/25"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Speaking
            </button>
          )}
          <button
            onClick={() => {
              onConversationChange(null);
              setMessages([]);
              setFollowUps([]);
              setConversationTitle('New Conversation');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20"
          >
            <Plus className="h-3.5 w-3.5" />
            New Chat
          </button>
          <button
            onClick={() => setConfirmClearOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Messages or Gemini-style Empty Hero */}
      <div className="jarvis-card flex-1 space-y-5 overflow-y-auto rounded-2xl p-5">
        {messages.length === 0 && !loading ? (
          <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600/30 to-cyan-400/30 text-cyan-300 shadow-cyanGlow">
              <Sparkles className="h-7 w-7" />
            </div>
            <h3 className="bg-gradient-to-r from-blue-300 via-cyan-200 to-teal-300 bg-clip-text text-2xl font-bold text-transparent md:text-3xl">
              Hello, {firstName}. How can I help today?
            </h3>
            <p className="mt-2 max-w-lg text-xs text-slate-400">
              Ask anything, search the live web, attach a PDF to analyze, or speak naturally with voice dictation.
            </p>

            <div className="mt-7 grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
              {GEMINI_SUGGESTION_CARDS.map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.title}
                    onClick={() => sendMessage(card.prompt, card.webSearch)}
                    className="group flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-left transition hover:border-cyan-400/45 hover:bg-slate-900/90"
                  >
                    <div className="rounded-xl bg-cyan-500/10 p-2 text-cyan-300 group-hover:bg-cyan-500/20">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white group-hover:text-cyan-200">
                        {card.title}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">
                        {card.prompt}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/20 to-cyan-400/20 text-cyan-300">
                      <Sparkles className="h-4 w-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? 'bg-gradient-to-r from-blue-600 to-cyan-600 text-white'
                        : 'border border-slate-800 bg-slate-900/90 text-slate-100'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.content}</div>

                    {!isUser && msg.executed_actions && msg.executed_actions.length > 0 && (
                      <div className="mt-3 space-y-1.5 border-t border-slate-800 pt-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                          Tasks &amp; Actions Performed
                        </p>
                        {msg.executed_actions.map((act, idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            <span>{act.summary}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {!isUser && msg.sources && msg.sources.length > 0 && (
                      <div className="mt-3 border-t border-slate-800 pt-2.5">
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-cyan-400">
                          {msg.auto_searched ? 'Auto Live Web Search Sources' : 'Verified Web Sources'}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.sources.map((src, idx) => (
                            <a
                              key={idx}
                              href={src.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex max-w-xs items-center gap-1.5 rounded-full border border-cyan-500/25 bg-slate-950/80 px-3 py-1 text-xs text-cyan-300 hover:border-cyan-400 hover:underline"
                            >
                              <ExternalLink className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                [{idx + 1}] {src.title}
                              </span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {!isUser && (
                      <div className="mt-2.5 flex items-center justify-end gap-3 border-t border-slate-800/60 pt-2">
                        <button
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-300"
                        >
                          {copiedId === msg.id ? (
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
                        {ttsSupported && (
                          <button
                            onClick={() => speak(msg.content, selectedLang)}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-300"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>Listen</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {isUser && (
                    <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-500/20 text-blue-300">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              );
            })}

            {followUps.length > 0 && !loading && (
              <div className="flex flex-wrap gap-2 pl-11">
                {followUps.map((chip) => (
                  <button
                    key={chip}
                    onClick={() => sendMessage(chip)}
                    className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-3.5 py-1.5 text-xs text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/20"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {loading && (
          <div className="flex items-center gap-3 text-sm text-cyan-300">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-500/15">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
            <span>ZETESIS AI is thinking...</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Gemini-style Multimodal Omnibox */}
      <div className="jarvis-card relative rounded-2xl p-3">
        {attachedDoc && (
          <div className="mb-2 flex items-center justify-between rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-200">
            <div className="flex items-center gap-2 truncate">
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                Attached PDF: <strong>{attachedDoc.original_filename}</strong> ({attachedDoc.page_count} pages)
              </span>
            </div>
            <button
              onClick={() => setAttachedDoc(null)}
              className="rounded p-0.5 hover:bg-slate-800"
              aria-label="Detach PDF"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {showDocPicker && (
          <div className="mb-2 rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold text-white">Attach a PDF to chat</span>
              <label className="cursor-pointer rounded-lg bg-cyan-600 px-2.5 py-1 font-semibold text-white hover:bg-cyan-500">
                {uploadingPdf ? 'Uploading...' : '+ Upload New PDF'}
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={handleInlinePdfUpload}
                  className="hidden"
                  disabled={uploadingPdf}
                />
              </label>
            </div>
            {documents.length === 0 ? (
              <p className="text-slate-400">No PDFs uploaded yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {documents.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => {
                      setAttachedDoc(doc);
                      setShowDocPicker(false);
                    }}
                    className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-slate-200 hover:border-cyan-400"
                  >
                    {doc.original_filename}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            onClick={() => setShowDocPicker((v) => !v)}
            title="Attach PDF document"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
              attachedDoc || showDocPicker
                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
            }`}
          >
            <Paperclip className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">PDF</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setSearchMode((prev) =>
                prev === 'auto' ? 'on' : prev === 'on' ? 'off' : 'auto'
              )
            }
            title="Cycle live web search mode: Auto (smart detection), Always ON, or OFF"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
              searchMode !== 'off'
                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>
              {searchMode === 'auto'
                ? 'Search: Auto'
                : searchMode === 'on'
                ? 'Search: ON'
                : 'Search: OFF'}
            </span>
          </button>

          <input
            type="text"
            value={interimTranscript ? `${input} ${interimTranscript}`.trim() : input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask ZETESIS AI anything..."
            className="min-w-[180px] flex-1 bg-transparent px-2 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none"
          />

          {speechSupported && (
            <button
              type="button"
              onClick={handleVoiceDictation}
              title={isListening ? 'Stop voice input' : 'Speak into chat'}
              className={`rounded-xl border p-2 transition ${
                isListening
                  ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200 shadow-cyanGlow'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-400'
              }`}
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}

          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>

      <ConfirmModal
        open={Boolean(pendingProposal)}
        title={
          pendingProposal?.type === 'memory'
            ? 'Save Personal Memory?'
            : 'Create Personal Task?'
        }
        message={
          pendingProposal?.type === 'memory'
            ? `${
                pendingProposal.data.is_sensitive
                  ? 'WARNING: Sensitive content detected. '
                  : ''
              }Approve saving this to your memory: "${pendingProposal.data.content}"?`
            : `Approve creating task: "${pendingProposal?.data?.title}" (priority: ${pendingProposal?.data?.priority})?`
        }
        confirmLabel="Approve & Save"
        onConfirm={handleConfirmProposal}
        onCancel={() => setPendingProposal(null)}
      />

      <ConfirmModal
        open={confirmClearOpen}
        title="Clear Conversation?"
        message="This will remove the current conversation thread from your history."
        confirmLabel="Clear Chat"
        danger
        onConfirm={handleClearConversation}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
