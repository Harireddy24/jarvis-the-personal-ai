export const SUPPORTED_LANGUAGES = [
  {
    code: 'en-US',
    name: 'English (US)',
    nativeName: 'English',
    sampleGreeting: 'Hello! I am J.A.R.V.I.S., your AI personal assistant.',
  },
  {
    code: 'en-IN',
    name: 'English (India)',
    nativeName: 'English (IN)',
    sampleGreeting: 'Hello! J.A.R.V.I.S. systems are online and ready to assist you.',
  },
  {
    code: 'te-IN',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    sampleGreeting: 'నమస్కారం! నేను జార్విస్, మీ ఏఐ పర్సనల్ అసిస్టెంట్‌ను.',
  },
  {
    code: 'hi-IN',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    sampleGreeting: 'नमस्ते! मैं जार्विस हूँ, आपका एआई पर्सनल असिस्टेंट।',
  },
  {
    code: 'ta-IN',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    sampleGreeting: 'வணக்கம்! நான் ஜார்விஸ், உங்கள் AI உதவியாளர்.',
  },
  {
    code: 'kn-IN',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    sampleGreeting: 'ನಮಸ್ಕಾರ! ನಾನು ಜಾರ್ವಿಸ್, ನಿಮ್ಮ AI ಸಹಾಯಕ.',
  },
  {
    code: 'ml-IN',
    name: 'Malayalam',
    nativeName: 'മലയാളം',
    sampleGreeting: 'നമസ്കാരം! ഞാൻ ജാർവിസ് ആണ്, നിങ്ങളുടെ AI അസിസ്റ്റന്റ്.',
  },
  {
    code: 'es-ES',
    name: 'Spanish',
    nativeName: 'Español',
    sampleGreeting: 'Hola! Soy J.A.R.V.I.S., tu asistente personal de inteligencia artificial.',
  },
  {
    code: 'fr-FR',
    name: 'French',
    nativeName: 'Français',
    sampleGreeting: 'Bonjour! Je suis J.A.R.V.I.S., votre assistant personnel.',
  },
  {
    code: 'de-DE',
    name: 'German',
    nativeName: 'Deutsch',
    sampleGreeting: 'Hallo! Ich bin J.A.R.V.I.S., Ihr persönlicher KI-Assistent.',
  },
];

export function getLanguageMeta(code) {
  return (
    SUPPORTED_LANGUAGES.find((l) => l.code === code) || SUPPORTED_LANGUAGES[0]
  );
}
