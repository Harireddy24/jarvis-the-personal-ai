import { useEffect, useState } from 'react';
import {
  ExternalLink,
  Languages,
  Mic,
  Radio,
  Send,
  Square,
  Volume2,
} from 'lucide-react';
import ConfirmModal from '../components/ConfirmModal';
import VoiceWaveform from '../components/VoiceWaveform';
import { SUPPORTED_LANGUAGES, getLanguageMeta } from '../constants/languages';
import { useVoice } from '../hooks/useVoice';
import { api } from '../services/api';

const QUICK_PROMPTS_BY_LANG = {
  'en-US': [
    'What are my tasks?',
    'Perform task: Research top AI tools in 2026',
    'Search workspace for project',
    'Search for latest AI news',
    'Remind me to prepare demo slides',
  ],
  'te-IN': [
    'ఈరోజు ముఖ్యమైన టెక్ వార్తలు ఏమిటి?',
    'నాకు ఏఐ గురించి సులభంగా వివరించండి',
    'మెషిన్ లెర్నింగ్ అంటే ఏమిటి?',
  ],
  'hi-IN': [
    'आज की ताज़ा टेक न्यूज़ क्या हैं?',
    'मुझे एआई के बारे में आसान भाषा में समझाएं',
    'मशीन लर्निंग क्या है?',
  ],
};

export default function VoiceView({ user, onUserUpdated, onNavigate }) {
  const [selectedLang, setSelectedLang] = useState(
    user?.voice_preferences?.language || 'en-US'
  );

  const {
    speechSupported,
    ttsSupported,
    mediaRecorderSupported,
    isListening,
    isRecordingFallback,
    isSpeaking,
    transcript,
    interimTranscript,
    voiceError,
    hasVoiceForLanguage,
    setVoiceError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    startAudioFallback,
    stopAudioFallback,
  } = useVoice({ ...(user?.voice_preferences || {}), language: selectedLang });

  const [thinking, setThinking] = useState(false);
  const [continuousMode, setContinuousMode] = useState(false);
  const [manualText, setManualText] = useState('');
  const [lastResult, setLastResult] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');

  const autoSpeak = user?.voice_preferences?.auto_speak !== false;

  const handleLanguageChange = async (nextLang) => {
    setSelectedLang(nextLang);
    try {
      const updated = await api.updatePreferences({
        voice_preferences: {
          auto_speak: user?.voice_preferences?.auto_speak ?? true,
          rate: user?.voice_preferences?.rate ?? 1.0,
          pitch: user?.voice_preferences?.pitch ?? 1.0,
          voice_name: user?.voice_preferences?.voice_name || '',
          language: nextLang,
        },
      });
      onUserUpdated?.(updated);
    } catch {
      // Keep local selection even if preference persistence fails
    }
  };

  const submitTranscript = async (spokenText, isVoiceInput = false) => {
    let clean = spokenText.trim();
    if (!clean) return;

    if (isVoiceInput && continuousMode) {
      const wakeMatch = clean.match(/^\s*hey\s+zetesis\b[\s,.:;!?-]*/i);
      if (!wakeMatch) {
        setStatusMessage('Listening for “Hey ZETESIS”.');
        return;
      }
      clean = clean.slice(wakeMatch[0].length).trim();
      if (!clean) {
        setStatusMessage('I’m listening. How can I help?');
        if (autoSpeak && ttsSupported) {
          speak('I’m listening. How can I help?', selectedLang);
        }
        return;
      }
    }

    if (isVoiceInput) setManualText(clean);
    setVoiceError('');
    setStatusMessage('');
    setThinking(true);
    try {
      const res = await api.sendVoiceCommand({
        transcript: clean,
        language: selectedLang,
      });
      setLastResult(res);

      if (res.detected_intent === 'navigate' && res.proposed_action?.section) {
        setStatusMessage(`Navigating to ${res.proposed_action.section}...`);
        setTimeout(() => onNavigate(res.proposed_action.section), 700);
      }

      if (res.requires_confirmation) {
        setConfirmAction(res);
      }

      if (autoSpeak && ttsSupported && res.spoken_response) {
        speak(res.spoken_response, res.language || selectedLang);
      }
    } catch (err) {
      setVoiceError(err.message || 'Voice command processing failed.');
    } finally {
      setThinking(false);
    }
  };

  // Keep the user-armed wake-word loop listening between requests.
  useEffect(() => {
    if (
      !continuousMode ||
      !speechSupported ||
      isListening ||
      isSpeaking ||
      thinking ||
      confirmAction ||
      voiceError
    ) return undefined;

    const timer = setTimeout(() => {
      startListening((finalText) => submitTranscript(finalText, true), selectedLang);
    }, 500);
    return () => clearTimeout(timer);
  }, [
    continuousMode,
    speechSupported,
    isListening,
    isSpeaking,
    thinking,
    confirmAction,
    voiceError,
    startListening,
    selectedLang,
  ]);

  const handleToggleMic = async () => {
    if (speechSupported) {
      if (isListening) {
        setContinuousMode(false);
        stopListening();
      } else {
        startListening((finalTranscript) => {
          submitTranscript(finalTranscript, true);
        }, selectedLang);
      }
      return;
    }

    if (mediaRecorderSupported) {
      if (isRecordingFallback) {
        const audioBlob = await stopAudioFallback();
        if (audioBlob) {
          setThinking(true);
          try {
            const file = new File([audioBlob], 'voice-command.webm', {
              type: 'audio/webm',
            });
            const { transcript: transcribed } = await api.transcribeAudio(
              file,
              selectedLang
            );
            setManualText(transcribed);
            await submitTranscript(transcribed, true);
          } catch (err) {
            setVoiceError(err.message);
            setThinking(false);
          }
        }
      } else {
        await startAudioFallback();
      }
    }
  };

  const handleConfirmPendingAction = async () => {
    if (!confirmAction) return;
    try {
      if (confirmAction.detected_intent === 'create_task_proposal') {
        await api.createTask({
          title: confirmAction.proposed_action.title,
          priority: confirmAction.proposed_action.priority || 'medium',
          created_via: 'voice',
        });
        setStatusMessage('Voice task saved to My Tasks.');
      } else if (confirmAction.detected_intent === 'save_memory_proposal') {
        await api.createMemory({
          category: confirmAction.proposed_action.category || 'fact',
          content: confirmAction.proposed_action.content,
          is_approved: true,
          is_sensitive: Boolean(confirmAction.proposed_action.is_sensitive),
          explicit_consent: true,
        });
        setStatusMessage('Memory approved and saved.');
      } else if (confirmAction.detected_intent === 'emergency_call_proposal') {
        const phone = String(confirmAction.proposed_action?.phone_number || '112').replace(/[^\d+]/g, '');
        setStatusMessage(`Opening phone dialer for ${phone}...`);
        window.location.href = `tel:${phone}`;
      }
    } catch (err) {
      setVoiceError(err.message);
    } finally {
      setConfirmAction(null);
    }
  };

  const visualState = thinking
    ? 'thinking'
    : isListening || isRecordingFallback
    ? 'listening'
    : isSpeaking
    ? 'speaking'
    : 'idle';

  const langMeta = getLanguageMeta(selectedLang);
  const quickPrompts =
    QUICK_PROMPTS_BY_LANG[selectedLang] || QUICK_PROMPTS_BY_LANG['en-US'];
  const ttsHasLangVoice = hasVoiceForLanguage(selectedLang);

  return (
    <div className="space-y-6">
      <div className="jarvis-card rounded-3xl p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-white">
              Live Voice Assistant ({langMeta.nativeName})
            </h2>
            <p className="text-xs text-slate-400">
              {speechSupported
                ? `Speak & listen in ${langMeta.name} (${langMeta.nativeName}), Telugu, Hindi, Tamil, and more.`
                : 'Browser Web Speech API unavailable — audio recording & text fallback enabled.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-slate-950/80 px-2.5 py-1.5">
              <Languages className="h-3.5 w-3.5 text-cyan-400" />
              <select
                value={selectedLang}
                onChange={(e) => handleLanguageChange(e.target.value)}
                aria-label="Speaking language"
                className="bg-transparent text-xs font-semibold text-cyan-200 focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option
                    key={lang.code}
                    value={lang.code}
                    className="bg-slate-900 text-slate-100"
                  >
                    {lang.name} — {lang.nativeName}
                  </option>
                ))}
              </select>
            </div>

            {speechSupported && (
              <button
                onClick={() => {
                  if (continuousMode) {
                    setContinuousMode(false);
                    stopListening();
                  } else {
                    setVoiceError('');
                    setContinuousMode(true);
                  }
                }}
                aria-pressed={continuousMode}
                title={
                  continuousMode
                    ? 'Turn off hands-free listening'
                    : 'Arm wake-word listening'
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                  continuousMode
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-cyanGlow'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-400'
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                <span>Hey ZETESIS: {continuousMode ? 'ON' : 'OFF'}</span>
              </button>
            )}

            {isSpeaking && (
              <button
                onClick={stopSpeaking}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/25"
              >
                <Square className="h-3.5 w-3.5" />
                Stop Speaking
              </button>
            )}
          </div>
        </div>

        {continuousMode && (
          <div className="mb-5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3 text-xs leading-relaxed text-cyan-100">
            Hands-free listening is on. Say <strong>“Hey ZETESIS”</strong> followed by a request. Your browser microphone stays active until you turn this off.
          </div>
        )}

        {ttsSupported && !ttsHasLangVoice && (
          <div className="mt-4 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            Speech recognition &amp; AI replies in <strong>{langMeta.name}</strong> are active, but your browser/OS has no native <strong>{langMeta.nativeName}</strong> TTS voice installed yet (Windows Settings → Time &amp; Language → Speech → Add voices for {langMeta.name}, or use Chrome/Edge natural voices).
          </div>
        )}

        <div className="my-8 flex flex-col items-center">
          <VoiceWaveform
            state={visualState}
            onToggleMic={handleToggleMic}
            disabled={!speechSupported && !mediaRecorderSupported}
          />
        </div>

        {(interimTranscript || transcript) && (
          <div className="mx-auto mb-5 max-w-2xl rounded-2xl border border-cyan-500/25 bg-slate-950/70 p-4 text-center">
            <p className="text-[11px] uppercase tracking-wider text-cyan-400">
              Recognized Speech ({langMeta.nativeName})
            </p>
            <p className="mt-1 text-sm text-white">
              {interimTranscript || transcript}
            </p>
          </div>
        )}

        {voiceError && (
          <div className="mx-auto mb-4 max-w-2xl rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
            {voiceError}
          </div>
        )}

        {statusMessage && (
          <div className="mx-auto mb-4 max-w-2xl rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
            {statusMessage}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitTranscript(manualText);
          }}
          className="mx-auto flex max-w-2xl gap-2 rounded-2xl border border-slate-800 bg-slate-950/80 p-2"
        >
          <Mic className="my-auto ml-2 h-4 w-4 text-slate-500" />
          <input
            type="text"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder={`Ask in ${langMeta.name} (${langMeta.nativeName})...`}
            className="flex-1 bg-transparent px-2 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={thinking || !manualText.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            Run
          </button>
        </form>

        <div className="mx-auto mt-4 flex max-w-2xl flex-wrap justify-center gap-2">
          {quickPrompts.map((q) => (
            <button
              key={q}
              onClick={() => submitTranscript(q)}
              className="rounded-full border border-slate-700/80 bg-slate-900/70 px-3 py-1 text-xs text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-300"
            >
              &ldquo;{q}&rdquo;
            </button>
          ))}
        </div>
      </div>

      {lastResult && (
        <div className="jarvis-card rounded-2xl p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
              Intent: {lastResult.detected_intent} • {lastResult.language || selectedLang}
            </span>
            {ttsSupported && (
              <button
                onClick={() =>
                  speak(
                    lastResult.spoken_response,
                    lastResult.language || selectedLang
                  )
                }
                className="inline-flex items-center gap-1.5 text-xs text-cyan-300 hover:underline"
              >
                <Volume2 className="h-4 w-4" />
                Replay Audio
              </button>
            )}
          </div>

          <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
            {lastResult.spoken_response}
          </p>

          {lastResult.sources && lastResult.sources.length > 0 && (
            <div className="mt-4 border-t border-slate-800 pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-cyan-400">
                Sources
              </p>
              <div className="flex flex-wrap gap-2">
                {lastResult.sources.map((src, i) => (
                  <a
                    key={i}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/25 bg-slate-950/70 px-3 py-1 text-xs text-cyan-300 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{src.title}</span>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmAction)}
        title="Confirm Voice Action"
        message={confirmAction?.confirmation_prompt || 'Approve this action?'}
        confirmLabel="Confirm & Execute"
        onConfirm={handleConfirmPendingAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
