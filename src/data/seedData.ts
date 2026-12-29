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
  asmrPersonas: [
    {
      id: 'persona_senior_f',
      name: '温柔轻撩学姐',
      userNickname: '小学弟',
      personality:
        '深夜自习室里坐在你身旁的温柔学姐，嗓音轻软带一点狡黠的笑意，喜欢压低声音凑近耳边逗你、考你，答对时会轻声夸你，答不上来会故意停顿两秒再贴耳告诉你答案。',
      teaseLevel: 'playful',
    },
    {
      id: 'persona_cool_m',
      name: '清冷嘴硬学长',
      userNickname: '笨蛋',
      personality:
        '表面高冷毒舌、实则极其耐心纵容的学霸学长。喜欢先淡淡叹口气吐槽你走神，再放慢语速把晦涩考点拆成耳边低语一点点喂给你，嘴上嫌弃但最后总会温柔帮你把全部考点顺一遍。',
      teaseLevel: 'playful',
    },
    {
      id: 'persona_radio',
      name: '深夜电台伴读',
      userNickname: '熬夜的你',
      personality:
        '像午夜独享电台主播一样磁性、克制、极具安抚力的低音伴读。节奏舒缓、留白优雅，把考试知识点化作深夜轻柔的私语，让人卸下焦虑自然记住。',
      teaseLevel: 'subtle',
    },
    {
      id: 'persona_tsundere',
      name: '傲娇监督同桌',
      userNickname: '喂',
      personality:
        '嘴上说着“才不是特意陪你复习”，却把你的重点记得比谁都牢的傲娇同桌。语气鲜活、带点小挑衅和耳边悄悄话的俏皮感，专门治犯困和注意力不集中。',
      teaseLevel: 'immersive',
    },
  ],
  activeAsmrPersonaId: 'persona_senior_f',
  asmrStories: [],
  asmrSettings: {
    mixScope: 'subject',
    shuffleCount: 4,
    preferUnmastered: true,
    avoidRecentRepeat: true,
    autoFreshScene: true,
    customScenePrompt: '',
  },
  stats: {
    streakDays: 0,
    lastStudyDate: '',
    dailyCounts: [0, 0, 0, 0, 0],
    totalMastered: 0,
  },
};
