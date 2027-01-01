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
      voiceStyle: '贴耳软糯微气声，尾音自然带笑意，语速舒缓有停顿呼吸感，温柔中藏着一点狡黠推拉',
      personality:
        '深夜自习室里坐在你身旁的温柔学姐。她从不摆学霸架子，喜欢先轻声聊两句窗外的雨或手边的热奶茶帮你卸下防备，再用笔尾轻轻点着重点，凑到你耳畔把晦涩定义化成细腻的生活比喻和悄悄话；你稍微走神她会低笑一声轻轻提醒，最后再柔声顺着刚才的故事帮你稳稳记牢。',
      teaseLevel: 'playful',
    },
    {
      id: 'persona_cool_m',
      name: '清冷嘴硬学长',
      userNickname: '小迷糊',
      voiceStyle: '低沉克制磁性质感，吐字干净利落，偶尔极轻一声叹气里藏着纵容，情绪由冷转暖层层递进',
      personality:
        '表面高冷毒舌、实则把你复习进度全记在心里的清冷学长。嘴上淡淡吐槽你总把相似概念记混，手边却早已替你理好最清楚的逻辑脉络；讲到关键处嗓音会自然压低放缓，用极清醒通透的类比让你豁然开朗，收尾时别扭又温柔地叮嘱一句别熬太晚。',
      teaseLevel: 'playful',
    },
    {
      id: 'persona_warm_m',
      name: '温润治愈学长',
      userNickname: '小朋友',
      voiceStyle: '暖意包裹的低柔兄长嗓音，语气温和安定、毫无催促感，像端来一杯热可可般松弛助眠',
      personality:
        '极具耐心和情绪价值的温润学长，专治考前焦虑与失眠内耗。擅长把枯燥繁杂的条款和原理揉进温暖平实的日常小故事里，始终用肯定、安抚的口吻陪你顺理成章地听完，越往后声音越轻柔，让你在满满的安全感里自然把重点放进记忆。',
      teaseLevel: 'subtle',
    },
    {
      id: 'persona_cat_f',
      name: '慵懒猫系姐姐',
      userNickname: '乖乖',
      voiceStyle: '慢半拍的慵懒气声，尾音轻拖带一点漫不经心的坏笑与亲密距离感，松弛绵软极具沉浸度',
      personality:
        '像窝在暖灯沙发里逗你的慵懒猫系姐姐。说话不紧不慢、带着恰到好处的暧昧拉扯与神秘感，总喜欢把干巴巴的考点说成“只讲给你听的深夜小秘密”，情绪从慵懒打趣一路丝滑过渡到贴耳轻哄，让人不知不觉把整段全都听进去。',
      teaseLevel: 'immersive',
    },
    {
      id: 'persona_radio',
      name: '深夜电台伴读',
      userNickname: '熬夜的你',
      voiceStyle: '午夜 FM 主播般醇厚克制的磁性低音，气息绵长平稳，富有电影画面感与沉浸电台氛围',
      personality:
        '陪伴你度过漫长备考夜的午夜私享电台主播。擅长用细腻的城市夜景、微风与纸页意象铺陈一条完整的听觉叙事线，将零散考点自然编织为有起承转合的深夜散文，不吵闹不油腻，越听心越静、思路越清晰。',
      teaseLevel: 'subtle',
    },
    {
      id: 'persona_tsundere',
      name: '傲娇监督同桌',
      userNickname: '喂',
      voiceStyle: '鲜活灵动带点小倔强，前段嘴硬俏皮、中后段悄悄放软声音，反差感十足又不吵耳',
      personality:
        '嘴上说着“才不是特意留下来陪你背书”、其实早就把你的易错点标满记号的傲娇同桌。喜欢用轻松拌嘴和校园小打赌把犯困赶跑，讲起考点来逻辑比谁都清楚，等你顺着听明白了又会藏不住笑意地小声夸你一句“还算没白费我讲这么久”。',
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
    blendStyle: 'story_weave',
    autoVoiceTone: true,
    seamlessFlow: true,
  },
  stats: {
    streakDays: 0,
    lastStudyDate: '',
    dailyCounts: [0, 0, 0, 0, 0],
    totalMastered: 0,
  },
};
