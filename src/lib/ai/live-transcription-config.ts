export const GEMINI_LIVE_TRANSCRIPTION_MODEL = 'gemini-transcribe-live-1';

export const GEMINI_LIVE_TRANSCRIPTION_SETUP = {
  model: `models/${GEMINI_LIVE_TRANSCRIPTION_MODEL}`,
  generationConfig: { responseModalities: ['TEXT'] },
  inputAudioTranscription: { languageCodes: ['bn-BD'], mode: 'VERBATIM' },
};
