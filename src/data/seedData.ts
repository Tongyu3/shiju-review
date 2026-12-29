import type { AppState } from '../types';

/**
 * Clean blank-slate initial state (zero mock documents, decks, cards, or fake stats).
 */
export const INITIAL_APP_STATE: AppState = {
  theme: 'light',
  switchMaterial: 'ice',
  activeSubjectId: 'subj_public',
  activeSubcategory: '全部',
  activeDeckId: '',
  subjects: [
    {
      id: 'subj_public',
      name: '公共课',
      subcategories: ['全部'],
    },
    {
      id: 'subj_major',
      name: '专业课',
      subcategories: ['全部'],
    },
    {
      id: 'subj_english',
      name: '英语',
      subcategories: ['全部'],
    },
  ],
  documents: [],
  decks: [],
  cards: [],
  tts: {
    provider: 'breeze',
    apiUrl: 'https://api.breeze.blue/v1',
    apiKey: '',
    model: 'breeze-tts-2',
    activeVoiceId: 'v_clear_f',
    voices: [
      { id: 'v_clear_f', name: '清朗女声', style: '讲师', voiceCode: 'breeze-female-lecture' },
      { id: 'v_warm_m', name: '温润男声', style: '播音', voiceCode: 'breeze-male-warm' },
      { id: 'v_en_f', name: '英伦双语', style: '英语', voiceCode: 'breeze-en-academic' },
      { id: 'v_soft_f', name: '柔和轻声', style: '睡前', voiceCode: 'breeze-soft-calm' },
      { id: 'v_bright_f', name: '活力学姐', style: '领读', voiceCode: 'breeze-bright-read' },
    ],
    smartTone: true,
    speed: 1.0,
    pauseSeconds: 3,
    loopMode: 'deck',
  },
  aiExtract: {
    enabled: false,
    apiUrl: 'https://api.openai.com/v1/chat/completions',
    apiKey: '',
    model: 'gpt-4o-mini',
  },
  ebbinghausIntervals: [1, 2, 4, 7, 15, 30],
  ebbinghausByScope: {},
  stats: {
    streakDays: 0,
    lastStudyDate: '',
    dailyCounts: [0, 0, 0, 0, 0],
    totalMastered: 0,
  },
};
