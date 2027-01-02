export type SwitchMaterialId =
  | 'ice'
  | 'ink'
  | 'moss'
  | 'stone'
  | 'amber'
  | 'celadon'
  | 'sand'
  | 'linen'
  | 'slate';

export type LoopMode = 'deck' | 'single' | 'once';

export interface ExtractedSentence {
  id: string;
  text: string;
  pageHint: string;
  tag: string;
  subcategory: string;
  selected: boolean;
  isKeyPoint: boolean;
  chapterId: string;
  chapterTitle: string;
  clozeTerms?: string[];
}

export interface ExtractedChapter {
  id: string;
  shortTitle: string;
  fullTitle: string;
  sentences: ExtractedSentence[];
}

export interface ImportedDocument {
  id: string;
  subjectId: string;
  subcategory: string;
  fileName: string;
  fileType: 'pdf' | 'docx' | 'pptx' | 'txt';
  importedAt: number;
  chapters: ExtractedChapter[];
}

export interface AnalyzingTask {
  id: string;
  subjectId: string;
  fileName: string;
  fileSize: number;
  startedAt: number;
  stage: string;
  progress: number;
  status: 'analyzing' | 'error';
  errorMessage?: string;
}

export type ReviewRating = 'forgot' | 'fuzzy' | 'mastered';

export type ClozeDifficulty = 'off' | 'low' | 'medium' | 'high';

export interface StudyCard {
  id: string;
  deckId: string;
  subjectId: string;
  subcategory: string;
  chapterTitle: string;
  text: string;
  clozeTerms: string[];
  note: string;
  mastered: boolean;
  reviewStage: number; // Ebbinghaus stage 0..5 (1d, 2d, 4d, 7d, 15d)
  nextReviewAt: number;
  firstStudiedAt?: number;
  lastReviewedAt?: number;
  reviewHistory?: number[];
  practiceCount?: number;
  lastRating?: ReviewRating;
  order: number;
}

export interface StudyDeck {
  id: string;
  subjectId: string;
  subcategory: string;
  title: string;
  sourceFiles: string[];
  createdAt: number;
  updatedAt: number;
}

export interface SubjectSpace {
  id: string;
  name: string;
  subcategories: string[];
}

export interface BreezeVoice {
  id: string;
  name: string;
  style: string;
  voiceCode: string;
  isCustom?: boolean;
}

export type TtsApiProtocol =
  | 'breeze'
  | 'openai'
  | 'siliconflow'
  | 'fish'
  | 'minimax'
  | 'dashscope'
  | 'custom';

export interface TtsConfig {
  provider: 'breeze' | 'system';
  apiProtocol?: TtsApiProtocol;
  apiUrl: string;
  apiKey: string;
  model: string;
  groupId?: string;
  customHeadersJson?: string;
  customBodyTemplate?: string;
  activeVoiceId: string;
  voices: BreezeVoice[];
  smartTone: boolean;
  speed: number;
  pauseSeconds: number;
  loopMode: LoopMode;
}

export interface AiExtractConfig {
  enabled: boolean;
  apiUrl: string;
  apiKey: string;
  model: string;
}

export type TeaseLevel = 'subtle' | 'playful' | 'immersive';

export type AsmrBlendStyle = 'story_weave' | 'daily_chat' | 'roleplay_quiz' | 'bedtime_story';

export type AsmrMoodKey =
  | 'whisper'
  | 'teasing'
  | 'gentle'
  | 'shy_pause'
  | 'playful_laugh'
  | 'serious_soft'
  | 'sleepy_coax'
  | 'vivid_story';

export interface AsmrPersona {
  id: string;
  name: string;
  userNickname: string;
  personality: string;
  voiceStyle?: string; // Distinct vocal texture, pacing & signature cadence
  teaseLevel: TeaseLevel;
  isCustom?: boolean;
}

export interface AsmrSegment {
  id: string;
  act: 'intro' | 'tease' | 'recap';
  cue: string;
  spokenText: string;
  pauseAfterSec: number;
  highlightedPoint?: string;
  voiceMood?: AsmrMoodKey;
  toneInstruction?: string;
  speechRate?: number;
  emotionTransition?: string; // How this segment's emotion flows from the previous segment
}

export interface AsmrStory {
  id: string;
  deckId: string;
  deckTitle: string;
  title: string;
  personaId: string;
  personaName: string;
  cardIds: string[];
  segments: AsmrSegment[];
  blendStyle?: AsmrBlendStyle;
  emotionArc?: string; // Overall emotional trajectory across the full story
  createdAt: number;
}

export interface AsmrSettings {
  mixScope: 'deck' | 'subcategory' | 'subject';
  shuffleCount: number;
  preferUnmastered: boolean;
  avoidRecentRepeat: boolean;
  autoFreshScene: boolean;
  customScenePrompt: string;
  blendStyle?: AsmrBlendStyle;
  autoVoiceTone?: boolean;
  seamlessFlow?: boolean; // Continuous zero-gap playback between narrative chapters
}

export interface StudyStats {
  streakDays: number;
  lastStudyDate: string;
  dailyCounts: number[]; // last 5 days
  totalMastered: number;
}

export interface PlaybackProgress {
  playerMode?: 'standard' | 'asmr';
  deckPositions?: Record<string, number>; // deckId -> last sentence index
  asmrStoryId?: string;
  asmrSegByStory?: Record<string, number>; // storyId -> last segment index
}

export interface FocusSessionProgress {
  queueIds: string[];
  index: number;
  mastered: number;
  fuzzy: number;
  forgot: number;
  retryIds: string[];
  updatedAt: number;
}

export interface StudioDeckPrefs {
  clozeDifficulty: ClozeDifficulty;
  filterMode: 'all' | 'unmastered' | 'cloze';
  chapterFilter: string;
  focusSession?: FocusSessionProgress;
}

export interface AppState {
  theme: 'light' | 'dark';
  switchMaterial: SwitchMaterialId;
  activeSubjectId: string;
  activeSubcategory: string;
  activeDeckId: string;
  subjects: SubjectSpace[];
  documents: ImportedDocument[];
  decks: StudyDeck[];
  cards: StudyCard[];
  tts: TtsConfig;
  aiExtract: AiExtractConfig;
  ebbinghausIntervals: number[]; // Default review day checkpoints e.g. [1, 2, 4, 7, 15, 30]
  ebbinghausByScope?: Record<string, number[]>; // Independent custom curves per subject / subcategory / deck task
  asmrPersonas?: AsmrPersona[];
  activeAsmrPersonaId?: string;
  asmrStories?: AsmrStory[];
  asmrSettings?: AsmrSettings;
  playbackProgress?: PlaybackProgress;
  studioPrefsByDeck?: Record<string, StudioDeckPrefs>;
  stats: StudyStats;
}
