import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Clipboard,
  Languages,
  Loader2,
  Mic,
  Square,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, getLanguageMeta } from '../constants/languages';
import { useVoice } from '../hooks/useVoice';
import { api } from '../services/api';

const MAX_TRANSLATION_LENGTH = 5000;

function languageLabel(language) {
  return `${language.name} (${language.nativeName})`;
}

export default function TranslatorView({ user }) {
  const [sourceLanguage, setSourceLanguage] = useState('auto');
  const [targetLanguage, setTargetLanguage] = useState('hi-IN');
  const [sourceText, setSourceText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const browserLanguage =
    typeof navigator === 'undefined' ? 'en-US' : navigator.language;
  const voiceInputLanguage =
    sourceLanguage === 'auto'
      ? user?.voice_preferences?.language || browserLanguage
      : sourceLanguage;
  const {
    speechSupported,
    ttsSupported,
    isListening,
    isSpeaking,
    voiceError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  } = useVoice({
    language: voiceInputLanguage,
  });

  useEffect(() => {
    if (voiceError) setError(voiceError);
  }, [voiceError]);

  useEffect(
    () => () => {
      stopListening();
      stopSpeaking();
    },
    [stopListening, stopSpeaking]
  );

  const handleTranslate = async (event) => {
    event.preventDefault();
    const text = sourceText.trim();
    if (!text || loading) return;

    setError('');
    setCopied(false);
    setLoading(true);
    try {
      const result = await api.translateText({
        text,
        source_language: sourceLanguage,
        target_language: targetLanguage,
      });
      setTranslatedText(result.translated_text);
    } catch (err) {
      setError(err.message || 'Translation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSwapLanguages = () => {
    if (sourceLanguage === 'auto') return;
    setSourceLanguage(targetLanguage);
    setTargetLanguage(sourceLanguage);
    if (translatedText) {
      setSourceText(translatedText);
      setTranslatedText('');
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(translatedText);
      setCopied(true);
    } catch {
      setError('Could not copy the translation. Check browser clipboard permissions.');
    }
  };

  const handleVoiceInput = () => {
    if (isListening) {
      stopListening();
      return;
    }
    if (!speechSupported) {
      setError('Voice input is not supported in this browser. You can type or paste text instead.');
      return;
    }
    setError('');
    startListening((transcript) => {
      setSourceText((currentText) =>
        `${currentText}${currentText.trim() ? ' ' : ''}${transcript}`
      );
      setTranslatedText('');
      setCopied(false);
    }, voiceInputLanguage);
  };

  const handleSpeak = () => {
    if (isSpeaking) {
      stopSpeaking();
      return;
    }
    speak(translatedText, targetLanguage);
  };

  return (
    <div className="space-y-6">
      <section className="jarvis-card rounded-3xl p-6 md:p-8">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-cyan-500/15 p-2.5 text-cyan-300">
            <Languages className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">Language Translator</h2>
            <p className="text-xs text-slate-400">
              Translate text with ZETESIS AI. Your text is processed for this request and not saved as translation history.
            </p>
          </div>
        </div>

        <form onSubmit={handleTranslate} className="mt-6 space-y-4">
          <div className="flex flex-col items-stretch gap-3 md:flex-row md:items-end">
            <label className="flex-1 space-y-1.5 text-xs font-medium text-slate-400">
              Translate from
              <select
                value={sourceLanguage}
                onChange={(event) => setSourceLanguage(event.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="auto">Detect language</option>
                {SUPPORTED_LANGUAGES.map((language) => (
                  <option key={language.code} value={language.code}>
                    {languageLabel(language)}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={handleSwapLanguages}
              disabled={sourceLanguage === 'auto'}
              aria-label="Swap source and target languages"
              title={
                sourceLanguage === 'auto'
                  ? 'Choose a source language to swap'
                  : 'Swap languages'
              }
              className="mb-0.5 self-center rounded-xl border border-slate-700 p-2.5 text-cyan-300 transition hover:border-cyan-400/50 hover:bg-cyan-500/10 disabled:cursor-not-allowed disabled:opacity-40 md:self-end"
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>

            <label className="flex-1 space-y-1.5 text-xs font-medium text-slate-400">
              Translate to
              <select
                value={targetLanguage}
                onChange={(event) => setTargetLanguage(event.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((language) => (
                  <option key={language.code} value={language.code}>
                    {languageLabel(language)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2 text-xs font-medium text-slate-400">
              <div className="flex items-center justify-between">
                <label htmlFor="translator-source-text">Source text</label>
                <button
                  type="button"
                  onClick={handleVoiceInput}
                  aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                  title={
                    speechSupported
                      ? 'Speak source text'
                      : 'Voice input is not supported in this browser'
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 transition ${
                    isListening
                      ? 'bg-red-500/15 text-red-300'
                      : 'text-cyan-300 hover:bg-cyan-500/10'
                  }`}
                >
                  {isListening ? (
                    <Square className="h-3.5 w-3.5 fill-current" />
                  ) : (
                    <Mic className="h-3.5 w-3.5" />
                  )}
                  {isListening ? 'Listening...' : 'Speak'}
                </button>
              </div>
              <textarea
                id="translator-source-text"
                value={sourceText}
                onChange={(event) => {
                  setSourceText(event.target.value);
                  setTranslatedText('');
                  setCopied(false);
                }}
                maxLength={MAX_TRANSLATION_LENGTH}
                disabled={isListening}
                rows={9}
                placeholder="Type or paste text to translate..."
                className="w-full resize-y rounded-2xl border border-slate-700 bg-slate-950/75 p-4 text-sm leading-relaxed text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none disabled:opacity-70"
              />
              <span className="block text-right font-normal">
                {sourceText.length}/{MAX_TRANSLATION_LENGTH}
              </span>
            </div>

            <div className="space-y-2 text-xs font-medium text-slate-400">
              <div className="flex items-center justify-between">
                <span>Translation</span>
                <span className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleSpeak}
                    disabled={!translatedText || !ttsSupported}
                    aria-label={isSpeaking ? 'Stop speaking translation' : 'Speak translation'}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-cyan-300 transition hover:bg-cyan-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isSpeaking ? (
                      <Square className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    {isSpeaking ? 'Stop' : 'Speak'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopy}
                    disabled={!translatedText}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-cyan-300 transition hover:bg-cyan-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Clipboard className="h-3.5 w-3.5" />
                    )}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </span>
              </div>
              <div
                aria-live="polite"
                className="min-h-[14.5rem] whitespace-pre-wrap rounded-2xl border border-cyan-500/20 bg-slate-950/60 p-4 text-sm leading-relaxed text-slate-100"
              >
                {translatedText || (
                  <span className="text-slate-500">
                    Your translation will appear here.
                  </span>
                )}
              </div>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !sourceText.trim()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-3 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {loading ? 'Translating...' : 'Translate'}
          </button>
        </form>
      </section>
    </div>
  );
}
