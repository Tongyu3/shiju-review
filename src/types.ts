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

export interface TtsConfig {
  provider: 'breeze' | 'system';
  apiUrl: string;
  apiKey: string;
  model: string;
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

export interface AsmrPersona {
  id: string;
  name: string;
  userNickname: string;
  personality: string;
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
  createdAt: number;
}

export interface AsmrSettings {
  mixScope: 'deck' | 'subcategory' | 'subject';
  shuffleCount: number;
  preferUnmastered: boolean;
  avoidRecentRepeat: boolean;
  autoFreshScene: boolean;
  customScenePrompt: string;
}

export interface StudyStats {
  streakDays: number;
  lastStudyDate: string;
  dailyCounts: number[]; // last 5 days
  totalMastered: number;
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
  stats: StudyStats;
}
