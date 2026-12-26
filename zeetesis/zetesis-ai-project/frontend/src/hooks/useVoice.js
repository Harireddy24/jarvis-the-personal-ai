import { useCallback, useEffect, useRef, useState } from 'react';

export function useVoice(voicePreferences = {}) {
  const SpeechRecognition =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  const speechSupported = Boolean(SpeechRecognition);
  const ttsSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;
  const mediaRecorderSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  const [isListening, setIsListening] = useState(false);
  const [isRecordingFallback, setIsRecordingFallback] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [voices, setVoices] = useState([]);

  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);

  useEffect(() => {
    if (!ttsSupported) return;
    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices();
      setVoices(available);
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, [ttsSupported]);

  const findBestVoiceForLanguage = useCallback(
    (langCode) => {
      if (!voices.length) return null;
      const target = (langCode || 'en-US').toLowerCase();
      const short = target.split('-')[0];

      // 1. Respect user's explicit voice_name if it matches the requested language
      if (voicePreferences?.voice_name) {
        const chosen = voices.find((v) => v.name === voicePreferences.voice_name);
        if (
          chosen &&
          (chosen.lang.toLowerCase() === target ||
            chosen.lang.toLowerCase().startsWith(short))
        ) {
          return chosen;
        }
      }

      // 2. Exact locale match (e.g. te-IN, hi-IN)
      const exact = voices.find((v) => v.lang.toLowerCase() === target);
      if (exact) return exact;

      // 3. Language prefix match (e.g. te, hi)
      return voices.find((v) => v.lang.toLowerCase().startsWith(short)) || null;
    },
    [voices, voicePreferences?.voice_name]
  );

  const hasVoiceForLanguage = useCallback(
    (langCode) => Boolean(findBestVoiceForLanguage(langCode)),
    [findBestVoiceForLanguage]
  );

  const stopSpeaking = useCallback(() => {
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  }, [ttsSupported]);

  const speak = useCallback(
    (text, overrideLanguage) => {
      if (!ttsSupported || !text) return;
      window.speechSynthesis.cancel();
      const targetLang = overrideLanguage || voicePreferences?.language || 'en-US';
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = targetLang;
      utterance.rate = voicePreferences?.rate ?? 1.0;
      utterance.pitch = voicePreferences?.pitch ?? 1.0;

      const matchedVoice = findBestVoiceForLanguage(targetLang);
      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }

      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);

      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported, voicePreferences, findBestVoiceForLanguage]
  );

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
    setIsListening(false);
  }, []);

  const startListening = useCallback(
    (onFinalResult, overrideLanguage) => {
      setVoiceError('');
      if (!SpeechRecognition) {
        setVoiceError(
          'Web Speech API is not supported in this browser. Use text input or audio recording fallback.'
        );
        return false;
      }

      stopSpeaking();
      const targetLang = overrideLanguage || voicePreferences?.language || 'en-US';
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = targetLang;

      let collectedFinal = '';

      recognition.onstart = () => {
        setIsListening(true);
        setTranscript('');
        setInterimTranscript('');
      };

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            collectedFinal += `${piece} `;
          } else {
            interim += piece;
          }
        }
        if (collectedFinal.trim()) {
          setTranscript(collectedFinal.trim());
        }
        setInterimTranscript(interim);
      };

      recognition.onerror = (event) => {
        if (event.error !== 'no-speech' && event.error !== 'aborted') {
          setVoiceError(`Voice recognition error: ${event.error}`);
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
        setIsListening(false);
        setInterimTranscript('');
        const finalClean = collectedFinal.trim();
        if (finalClean && onFinalResult) {
          onFinalResult(finalClean);
        }
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch (err) {
        recognitionRef.current = null;
        setIsListening(false);
        setVoiceError(`Unable to start voice recognition: ${err.message}`);
        return false;
      }
      return true;
    },
    [SpeechRecognition, stopSpeaking, voicePreferences?.language]
  );

  const startAudioFallback = useCallback(async () => {
    setVoiceError('');
    if (!mediaRecorderSupported) {
      setVoiceError('Audio recording is unavailable in this browser. Please type your command.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingFallback(true);
    } catch (err) {
      setVoiceError(`Microphone permission error: ${err.message}`);
    }
  }, [mediaRecorderSupported]);

  const stopAudioFallback = useCallback(() => {
    return new Promise((resolve) => {
      const recorder = mediaRecorderRef.current;
      if (!recorder) {
        setIsRecordingFallback(false);
        resolve(null);
        return;
      }
      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        recorder.stream.getTracks().forEach((t) => t.stop());
        setIsRecordingFallback(false);
        resolve(blob);
      };
      recorder.stop();
    });
  }, []);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) recognitionRef.current.abort();
      if (ttsSupported) window.speechSynthesis.cancel();
    };
  }, [ttsSupported]);

  return {
    speechSupported,
    ttsSupported,
    mediaRecorderSupported,
    isListening,
    isRecordingFallback,
    isSpeaking,
    transcript,
    interimTranscript,
    voiceError,
    voices,
    hasVoiceForLanguage,
    setVoiceError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    startAudioFallback,
    stopAudioFallback,
  };
}
