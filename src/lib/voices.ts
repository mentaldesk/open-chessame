export const VOICES = [
  { id: 'bm_george', name: 'George', accent: 'British' },
  { id: 'bf_emma', name: 'Emma', accent: 'British' },
  { id: 'am_michael', name: 'Michael', accent: 'American' },
  { id: 'af_heart', name: 'Heart', accent: 'American' },
  { id: 'af_sarah', name: 'Sarah', accent: 'American' },
] as const;

export type Voice = (typeof VOICES)[number]['id'];

export const isVoice = (id: unknown): id is Voice => VOICES.some((v) => v.id === id);
