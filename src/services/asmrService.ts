import type {
  AiExtractConfig,
  AsmrBlendStyle,
  AsmrMoodKey,
  AsmrPersona,
  AsmrSegment,
  AsmrSettings,
  AsmrStory,
  StudyCard,
  TeaseLevel,
} from '../types';
import { callLlmChat } from './llmService';
import type { SmartToneResult } from './ttsService';

export interface AsmrBlendStyleMeta {
  key: AsmrBlendStyle;
  label: string;
  desc: string;
  emotionArcGuide: string;
  promptGuide: string;
}

export const ASMR_BLEND_STYLES: AsmrBlendStyleMeta[] = [
  {
    key: 'story_weave',
    label: '剧情浸润',
    desc: '故事主线自然带出',
    emotionArcGuide: '柔声破冰 → 渐近升温 → 情绪交融自然融点 → 温沉余韵收束',
    promptGuide:
      '【剧情浸润式（核心推荐）】先建立一条真实细腻的深夜微剧情或情感流动线（如雨夜躲雨、共用耳机、递一杯热茶、安静散步中的拌嘴与心动）。把每个考点彻底揉进剧情的比喻、对话转折、内心独白或共同回忆里：先用角色日常口吻自然聊起画面与道理，再像悄悄话一样顺滑落在核心术语上，绝不出现“下面背下一条/第1点”等割裂感。',
  },
  {
    key: 'daily_chat',
    label: '生活闲聊',
    desc: '深夜语音聊天感',
    emotionArcGuide: '轻松开聊 → 兴致渐浓带笑打趣 → 聊到走心压低声音 → 暖意收尾',
    promptGuide:
      '【生活闲聊式】整体像一条发给最亲密之人的连续深夜长语音：从今天发生的小事、吐槽、美食或校园生活随口聊起，用接地气的生活类比把晦涩概念自然聊透，让知识点成为聊天里的神来之笔和金句，听完像聊了场天却不知不觉记住了考点。',
  },
  {
    key: 'bedtime_story',
    label: '睡前故事',
    desc: '意象哄睡记忆宫殿',
    emotionArcGuide: '轻缓入梦 → 画面渐深压低气声 → 意象回环微沉 → 极柔安眠留韵',
    promptGuide:
      '【睡前故事化】把选中的考点编织成一段画面感极强、一气呵成的温柔睡前故事或记忆宫殿旅程（柔和的意象、缓慢连贯的呼吸节奏、轻声安抚），每个意象自然对应一个核心概念，让听众闭着眼跟着画面慢慢放松、在睡意里记住关键词。',
  },
  {
    key: 'roleplay_quiz',
    label: '推拉抽背',
    desc: '贴耳轻撩互动考问',
    emotionArcGuide: '耳边轻撩起兴 → 呼吸拉扯与宠溺互动 → 情绪沉淀认真锚定 → 柔声收尾',
    promptGuide:
      '【暧昧推拉抽背】保留贴耳轻撩、呼吸停顿和温柔夸奖的互动感，但严禁生硬报题号或机械念定义！要把提问伪装成“耳边悄悄话打赌/小惩罚/偷听你心里答案”的连贯互动，每段之间用情绪反应丝滑过渡。',
  },
];

export interface AsmrMoodProfile {
  key: AsmrMoodKey;
  label: string;
  shortDesc: string;
  instruction: string;
  rateFactor: number;
  pitch: number;
  energy: number; // 1 (sleepiest) .. 5 (liveliest) for smooth cross-chapter transitions
}

export const ASMR_MOOD_PROFILES: Record<AsmrMoodKey, AsmrMoodProfile> = {
  sleepy_coax: {
    key: 'sleepy_coax',
    label: '睡前哄睡',
    shortDesc: '极柔慢速 · 助眠',
    instruction:
      '像深夜关灯后的轻柔哄睡低语，语速极慢、气息绵长放松、毫无压迫感，尾音轻轻化开。',
    rateFactor: 0.83,
    pitch: 0.94,
    energy: 1.0,
  },
  whisper: {
    key: 'whisper',
    label: '耳畔轻语',
    shortDesc: '贴耳气声 · 偏慢',
    instruction:
      '贴近耳麦压低嗓音，带轻柔气声与细腻呼吸感，语速偏慢、音量轻柔私密，在逗号与省略号处自然换气。',
    rateFactor: 0.87,
    pitch: 0.96,
    energy: 2.0,
  },
  gentle: {
    key: 'gentle',
    label: '温柔安抚',
    shortDesc: '暖意柔声 · 舒缓',
    instruction:
      '用极其温柔、安定、包容的嗓音缓缓诉说，语速舒缓平稳，带着让人卸下焦虑的深夜陪伴感。',
    rateFactor: 0.9,
    pitch: 0.98,
    energy: 2.5,
  },
  shy_pause: {
    key: 'shy_pause',
    label: '呼吸拉扯',
    shortDesc: '停顿暧昧 · 克制',
    instruction:
      '语速放慢，带有微妙的欲言又止与贴近感，句子之间留出轻柔呼吸感，语气含蓄克制又让人心动。',
    rateFactor: 0.88,
    pitch: 0.99,
    energy: 3.0,
  },
  serious_soft: {
    key: 'serious_soft',
    label: '低沉认真',
    shortDesc: '清晰沉淀 · 锚定',
    instruction:
      '嗓音微微沉下来，保持贴耳的温柔底色同时吐字格外清晰笃定，把关键概念轻轻落进听众心里。',
    rateFactor: 0.92,
    pitch: 0.95,
    energy: 3.4,
  },
  vivid_story: {
    key: 'vivid_story',
    label: '娓娓道来',
    shortDesc: '画面叙事 · 自然',
    instruction:
      '像深夜电台讲故事一样自然松弛、富有画面感，语气随情境自然流转，完全没有念稿感。',
    rateFactor: 0.94,
    pitch: 1.0,
    energy: 3.8,
  },
  teasing: {
    key: 'teasing',
    label: '轻撩调侃',
    shortDesc: '俏皮拉扯 · 微扬',
    instruction:
      '带着一点狡黠笑意与亲昵调侃，语调轻盈有起伏，尾音微微上扬，像凑在耳边故意逗对方一样。',
    rateFactor: 0.96,
    pitch: 1.03,
    energy: 4.5,
  },
  playful_laugh: {
    key: 'playful_laugh',
    label: '轻笑宠溺',
    shortDesc: '带笑夸奖 · 灵动',
    instruction:
      '声音里始终裹着藏不住的轻笑和宠溺感，自然亲切不端着，像看着喜欢的人犯迷糊时温柔打趣。',
    rateFactor: 0.97,
    pitch: 1.04,
    energy: 5.0,
  },
};

export const ASMR_MOOD_LIST: AsmrMoodProfile[] = Object.values(ASMR_MOOD_PROFILES);

const VALID_MOOD_KEYS = new Set<AsmrMoodKey>(Object.keys(ASMR_MOOD_PROFILES) as AsmrMoodKey[]);

const TEASE_INSTRUCTIONS: Record<TeaseLevel, string> = {
  subtle:
    '氛围克制温柔，像深夜私享电台或安静自习室里的低语陪伴，保持尊重与优雅的亲近感，不油腻。',
  playful:
    '轻撩推拉风格（PG-13 校园恋爱/暧昧陪伴感）：带点耳边悄悄话、轻笑、微微挑逗和俏皮互动，让人心跳微快又忍不住想接着听完，保持高级含蓄与合规，绝不低俗露骨。',
  immersive:
    '高度沉浸的贴耳角色扮演感：强烈的呼吸感、停顿拉扯、近距离轻声细语和宠溺/傲娇情绪起伏，把知识点完全藏进一场让人脸红心跳的深夜私密故事里（依然保持优雅高级、无露骨违禁内容）。',
};

const FRESH_SCENES = [
  '下雨的深夜自习室最后一排，窗外雨滴敲打玻璃，两人靠得很近小声聊着天',
  '图书馆闭馆前的靠窗角落，共用一副耳机，台灯把纸页照成暖黄色',
  '深夜微暗暖黄床头灯旁，刚泡好的热牛奶冒着白气，声音压得很低哄着聊完这一段',
  '晚自习结束后的安静林荫小路，晚风有点凉，并肩慢慢走着顺口把今天看的内容聊透',
  '周末午后暖气很足的静谧小咖啡馆，拿铁还冒着热气，懒洋洋地边逗嘴边聊故事',
  '考前夜晚的安静阳台边，远处城市灯火微亮，靠在一起轻声把散乱的思绪一点点理顺',
];

export function getActDisplayMeta(
  act: AsmrSegment['act'],
  blendStyle: AsmrBlendStyle = 'story_weave'
): { title: string; badgeClass: string } {
  if (blendStyle === 'daily_chat') {
    if (act === 'intro') return { title: '开场 · 闲聊切入', badgeClass: 'app-plum-soft' };
    if (act === 'tease') return { title: '漫谈 · 顺畅延展', badgeClass: 'app-amber-soft' };
    return { title: '尾声 · 温柔收束', badgeClass: 'app-ice-soft' };
  }
  if (blendStyle === 'bedtime_story') {
    if (act === 'intro') return { title: '入梦 · 画面起笔', badgeClass: 'app-plum-soft' };
    if (act === 'tease') return { title: '梦境 · 意象连流', badgeClass: 'app-amber-soft' };
    return { title: '安眠 · 轻声留韵', badgeClass: 'app-ice-soft' };
  }
  if (blendStyle === 'roleplay_quiz') {
    if (act === 'intro') return { title: '第一幕 · 入戏', badgeClass: 'app-plum-soft' };
    if (act === 'tease') return { title: '第二幕 · 推拉抽背', badgeClass: 'app-amber-soft' };
    return { title: '第三幕 · 终局串联', badgeClass: 'app-ice-soft' };
  }
  if (act === 'intro') return { title: '起笔 · 场景铺垫', badgeClass: 'app-plum-soft' };
  if (act === 'tease') return { title: '承转 · 剧情浸润', badgeClass: 'app-amber-soft' };
  return { title: '余韵 · 温柔收束', badgeClass: 'app-ice-soft' };
}

/**
 * Automatically infers the best vocal mood for any ASMR segment based on explicit voiceMood,
 * narrative cue, text emotion signals, act position, blend style, and persona tease level.
 */
export function inferAsmrMood(
  seg: Pick<AsmrSegment, 'act' | 'cue' | 'spokenText' | 'voiceMood'>,
  persona?: AsmrPersona,
  blendStyle: AsmrBlendStyle = 'story_weave'
): AsmrMoodKey {
  if (seg.voiceMood && VALID_MOOD_KEYS.has(seg.voiceMood)) {
    return seg.voiceMood;
  }
  const combined = `${seg.cue || ''} ${seg.spokenText || ''}`;

  if (
    /(晚安|哄睡|睡意|闭上眼|入睡|梦里|好梦|困了)/.test(combined) ||
    (blendStyle === 'bedtime_story' && seg.act === 'recap')
  ) {
    return 'sleepy_coax';
  }
  if (/(\[笑\]|\[轻笑\]|轻笑|偷笑|宠溺|夸|傻瓜|笨蛋|迷糊|可爱)/.test(combined)) {
    return 'playful_laugh';
  }
  if (/(耳边|贴耳|凑近|气声|低语|悄悄|小声|呼吸)/.test(combined)) {
    if (/(停顿|拉扯|心跳|脸红|别躲|不许)/.test(combined)) {
      return 'shy_pause';
    }
    return 'whisper';
  }
  if (/(调侃|挑逗|打赌|逗|考问|猜猜|嘴硬|叹气|\[叹气\]|\?|？)/.test(combined)) {
    return persona?.teaseLevel === 'subtle' ? 'gentle' : 'teasing';
  }
  if (seg.act === 'recap') {
    return blendStyle === 'roleplay_quiz' ? 'serious_soft' : 'gentle';
  }
  if (seg.act === 'intro') {
    if (blendStyle === 'bedtime_story') return 'sleepy_coax';
    if (persona?.teaseLevel === 'immersive') return 'whisper';
    return 'vivid_story';
  }
  if (blendStyle === 'story_weave' || blendStyle === 'daily_chat') {
    return 'vivid_story';
  }
  return persona?.teaseLevel === 'subtle' ? 'gentle' : 'whisper';
}

/**
 * Picks a smooth intermediate bridge mood when two adjacent chapters have too large an emotional jump.
 */
function smoothMoodStep(prevMood: AsmrMoodKey, targetMood: AsmrMoodKey): AsmrMoodKey {
  const prevE = ASMR_MOOD_PROFILES[prevMood].energy;
  const targetE = ASMR_MOOD_PROFILES[targetMood].energy;
  const diff = targetE - prevE;
  if (Math.abs(diff) <= 2.0) return targetMood;

  // Step halfway toward target along the energy axis to avoid emotional whiplash
  const desiredE = prevE + Math.sign(diff) * 1.6;
  let best: AsmrMoodKey = targetMood;
  let bestDist = Infinity;
  for (const m of ASMR_MOOD_LIST) {
    const d = Math.abs(m.energy - desiredE);
    if (d < bestDist) {
      bestDist = d;
      best = m.key;
    }
  }
  return best;
}

/**
 * Post-processes a full sequence of segments so cross-chapter mood, pacing, and transitions
 * flow seamlessly with ZERO jarring speed spikes or emotional whiplash.
 */
export function smoothEmotionalContinuity(
  segments: AsmrSegment[],
  persona?: AsmrPersona,
  blendStyle: AsmrBlendStyle = 'story_weave'
): AsmrSegment[] {
  if (segments.length === 0) return [];
  const smoothed: AsmrSegment[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const rawMood = inferAsmrMood(seg, persona, blendStyle);
    const prev = smoothed[i - 1];

    const finalMood: AsmrMoodKey = prev
      ? smoothMoodStep(prev.voiceMood || 'gentle', rawMood)
      : rawMood;
    const profile = ASMR_MOOD_PROFILES[finalMood];

    const baseRate =
      typeof seg.speechRate === 'number' && Number.isFinite(seg.speechRate)
        ? seg.speechRate
        : profile.rateFactor;

    let finalRate = Math.max(0.8, Math.min(1.04, baseRate));
    if (prev && typeof prev.speechRate === 'number') {
      // Clamp adjacent chapter speed delta to <= 0.05x so voice pacing glides smoothly
      finalRate = Math.max(prev.speechRate - 0.05, Math.min(prev.speechRate + 0.05, finalRate));
    }
    finalRate = Number(finalRate.toFixed(2));

    let emotionTransition = seg.emotionTransition?.trim();
    if (!emotionTransition) {
      if (!prev) {
        emotionTransition = `以「${profile.label}」柔和定调开篇`;
      } else {
        const prevLabel = ASMR_MOOD_PROFILES[prev.voiceMood || 'gentle'].label;
        emotionTransition =
          prevLabel === profile.label
            ? `延续上一段「${prevLabel}」的气息，情绪自然推进`
            : `承接「${prevLabel}」余韵，顺滑过渡至「${profile.label}」`;
      }
    }

    // For continuous story/chat/bedtime styles, eliminate choppy artificial silences between chapters!
    const pauseAfterSec =
      blendStyle === 'roleplay_quiz'
        ? Math.max(0, Math.min(3, Math.round(seg.pauseAfterSec ?? 1)))
        : 0;

    smoothed.push({
      ...seg,
      voiceMood: finalMood,
      speechRate: finalRate,
      toneInstruction: (seg.toneInstruction || '').trim() || profile.instruction,
      emotionTransition,
      pauseAfterSec,
    });
  }

  return smoothed;
}

/**
 * Resolves the full expressive SmartToneResult (label, voice acting instruction, dynamic speed, pitch)
 * for an ASMR segment, carrying emotional continuity from the previous segment and persona voiceStyle.
 */
export function resolveAsmrSegmentTone(
  seg: AsmrSegment,
  persona?: AsmrPersona,
  settings?: AsmrSettings,
  storyBlendStyle?: AsmrBlendStyle,
  prevSeg?: AsmrSegment | null
): SmartToneResult {
  const autoToneEnabled = settings?.autoVoiceTone !== false;
  if (!autoToneEnabled) {
    return {
      label: '柔和伴读',
      instruction: '用温和贴近的深夜伴读语气连贯自然朗读，语速略缓。',
      rateFactor: 0.93,
      pitch: 0.99,
    };
  }

  const style = storyBlendStyle || settings?.blendStyle || 'story_weave';
  const moodKey = inferAsmrMood(seg, persona, style);
  const profile = ASMR_MOOD_PROFILES[moodKey];

  const prevMoodLabel = prevSeg
    ? ASMR_MOOD_PROFILES[inferAsmrMood(prevSeg, persona, style)].label
    : '';
  const continuityPrefix = prevMoodLabel
    ? `承接上一段「${prevMoodLabel}」的情绪余韵自然顺滑接续，不要突兀停顿或换腔；`
    : '';

  const personaVoiceHint = persona?.voiceStyle?.trim()
    ? `角色声线底色：${persona.voiceStyle.trim()}。`
    : persona?.teaseLevel === 'immersive'
    ? '距离感极近，保持贴耳呼吸感与柔和情绪张力。'
    : persona?.teaseLevel === 'subtle'
    ? '保持温润克制的深夜电台质感，舒缓不浮夸。'
    : '带有一点亲昵轻快的陪伴感与自然连贯呼吸。';

  const customDir = seg.toneInstruction?.trim();
  const instruction = `${continuityPrefix}${customDir || profile.instruction}（${personaVoiceHint}）`;

  let rawRate =
    typeof seg.speechRate === 'number' && Number.isFinite(seg.speechRate)
      ? seg.speechRate
      : profile.rateFactor;

  if (prevSeg && typeof prevSeg.speechRate === 'number') {
    rawRate = Math.max(prevSeg.speechRate - 0.05, Math.min(prevSeg.speechRate + 0.05, rawRate));
  }
  const rateFactor = Math.max(0.78, Math.min(1.06, Number(rawRate.toFixed(2))));

  return {
    label: profile.label,
    instruction,
    rateFactor,
    pitch: profile.pitch,
  };
}

function fisherYatesShuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Picks a fresh, randomized mix of cards from the current partition (deck / subcategory / whole subject)
 * prioritizing unmastered & Ebbinghaus-due cards while avoiding cards from the most recent stories.
 */
export function pickFreshMixedCards(
  pool: StudyCard[],
  settings: AsmrSettings,
  recentStories: AsmrStory[]
): StudyCard[] {
  if (pool.length === 0) return [];
  const count = Math.max(1, Math.min(6, settings.shuffleCount || 4, pool.length));
  const now = Date.now();

  const recentIds = new Set<string>();
  if (settings.avoidRecentRepeat) {
    recentStories.slice(0, 2).forEach((st) => st.cardIds.forEach((id) => recentIds.add(id)));
  }

  const tiered = fisherYatesShuffle(pool).sort((a, b) => {
    const score = (c: StudyCard) => {
      let s = 0;
      if (settings.avoidRecentRepeat && recentIds.has(c.id)) s -= 10;
      if (settings.preferUnmastered) {
        if (!c.mastered) s += 5;
        if (c.nextReviewAt <= now) s += 3;
      }
      return s;
    };
    return score(b) - score(a);
  });

  return fisherYatesShuffle(tiered.slice(0, count));
}

function chooseFreshScene(settings: AsmrSettings, recentStories: AsmrStory[]): string {
  if (settings.customScenePrompt.trim()) {
    return settings.customScenePrompt.trim();
  }
  const recentTitles = recentStories.slice(0, 3).map((s) => s.title).join(' ');
  const candidates = FRESH_SCENES.filter((sc) => !recentTitles.includes(sc.slice(0, 4)));
  const list = candidates.length > 0 ? candidates : FRESH_SCENES;
  return list[Math.floor(Math.random() * list.length)];
}

function extractAnchorKeyword(card: StudyCard): string {
  if (card.clozeTerms && card.clozeTerms.length > 0) {
    return card.clozeTerms[0];
  }
  const cleaned = card.text.replace(/[，。；！？、：:,.!?]/g, ' ').trim();
  const firstChunk = cleaned.split(/\s+/)[0] || cleaned;
  return firstChunk.slice(0, Math.min(8, firstChunk.length));
}

/**
 * Builds a flowing, emotionally continuous 3-4 chapter fallback story (grouped cleanly instead of choppy fragments)
 * so even offline/no-LLM playback feels unbroken and tailored to the selected persona.
 */
function buildLocalFallbackStory(
  deckId: string,
  scopeLabel: string,
  cards: StudyCard[],
  persona: AsmrPersona,
  sceneText: string,
  blendStyle: AsmrBlendStyle
): AsmrStory {
  const nick = persona.userNickname || '你';
  const now = Date.now();
  const styleMeta =
    ASMR_BLEND_STYLES.find((s) => s.key === blendStyle) || ASMR_BLEND_STYLES[0];
  const isBedtime = blendStyle === 'bedtime_story';
  const isQuiz = blendStyle === 'roleplay_quiz';

  // Split cards into 2 cohesive middle chapters so narration flows in rich paragraphs instead of choppy tiny clips
  const half = Math.max(1, Math.ceil(cards.length / 2));
  const groupA = cards.slice(0, half);
  const groupB = cards.slice(half);

  const weaveGroupText = (group: StudyCard[], lead: string, follow: string): string => {
    return group
      .map((c, idx) => {
        const anchor = extractAnchorKeyword(c);
        if (idx === 0) {
          return `${lead}其实顺着「${anchor}」往下想就很通透，${c.text}`;
        }
        return `${follow}再往深一层看，「${anchor}」这边也是一脉相承的，${c.text}`;
      })
      .join(' ');
  };

  const sceneLead = sceneText.split(/[，。]/)[0] || sceneText;
  const rawSegments: AsmrSegment[] = [
    {
      id: `seg_${now}_0`,
      act: 'intro',
      cue: isBedtime ? '柔和入梦 · 画面起笔' : `场景铺垫 · ${sceneLead.slice(0, 12)}`,
      spokenText: isBedtime
        ? `${nick}，先把书合上吧，灯调暗一点，靠过来舒舒服服躺好。窗外静得很，今晚不急着死记硬背，我把「${scopeLabel}」里的几段思绪揉进今晚的晚风里，连贯轻声讲给你听。`
        : `${nick}，别一直绷着神经盯屏幕啦……[轻笑] ${sceneLead}，这会儿安安静静的，正好把耳机戴紧一点，我顺着今晚这股放松的劲儿，把「${scopeLabel}」里最值得记住的几处脉络串成一段悄悄话聊给你听。`,
      pauseAfterSec: 0,
      voiceMood: isBedtime ? 'gentle' : persona.teaseLevel === 'subtle' ? 'vivid_story' : 'whisper',
      speechRate: isBedtime ? 0.87 : 0.91,
    },
    {
      id: `seg_${now}_1`,
      act: 'tease',
      cue: isQuiz ? '贴近轻撩 · 顺势引导' : '承接开场 · 剧情自然展开',
      spokenText:
        weaveGroupText(
          groupA,
          '你先顺着刚才放松下来的呼吸接着听，',
          '而且它并不是孤立挂在那儿的，'
        ) +
        (isQuiz
          ? ` 怎么样，${nick}，刚听到这儿的时候，你脑子里是不是已经隐约接上它的逻辑了？`
          : ' 这样连起来听，是不是比干啃课本顺耳多了？'),
      pauseAfterSec: isQuiz ? 2 : 0,
      highlightedPoint: groupA.map((c) => extractAnchorKeyword(c)).join(' · '),
      voiceMood: isBedtime ? 'whisper' : isQuiz ? 'teasing' : 'vivid_story',
      speechRate: isBedtime ? 0.85 : 0.92,
    },
  ];

  if (groupB.length > 0) {
    rawSegments.push({
      id: `seg_${now}_2`,
      act: 'tease',
      cue: isBedtime ? '意象渐深 · 气声延展' : '情绪递进 · 丝滑延展下段',
      spokenText:
        weaveGroupText(
          groupB,
          '别急着把刚才那个画面散掉，顺着它再往前走一步，',
          '而更妙的是紧接着这层意思，'
        ) + ` [轻笑] 你看，前前后后这么一咬合，整块内容就全活起来了。`,
      pauseAfterSec: 0,
      highlightedPoint: groupB.map((c) => extractAnchorKeyword(c)).join(' · '),
      voiceMood: isBedtime ? 'sleepy_coax' : 'whisper',
      speechRate: isBedtime ? 0.84 : 0.89,
    });
  }

  const recapJoined = cards
    .map((c) => c.text.trim().replace(/[。！？；;]+$/, ''))
    .join('；紧接着顺着想下去，');
  rawSegments.push({
    id: `seg_${now}_recap`,
    act: 'recap',
    cue: isBedtime ? '安眠余韵 · 轻声留痕' : '余韵回响 · 温柔收束',
    spokenText: `好了，${nick}，现在把眼睛轻轻闭上，保持刚才那股安稳舒服的节奏，跟着我把今晚串起来的整条线最后柔声回味一遍……${recapJoined}。嗯，每一处都稳稳落进心里了，今晚安心休息吧，晚安。`,
    pauseAfterSec: 0,
    highlightedPoint: `连贯柔声收束（共 ${cards.length} 条考点）`,
    voiceMood: isBedtime ? 'sleepy_coax' : 'gentle',
    speechRate: isBedtime ? 0.82 : 0.87,
  });

  const segments = smoothEmotionalContinuity(rawSegments, persona, blendStyle);

  return {
    id: `asmr_${now}`,
    deckId,
    deckTitle: scopeLabel,
    title: `${persona.name} · ${scopeLabel.slice(0, 8)}私语 #${String(now).slice(-3)}`,
    personaId: persona.id,
    personaName: persona.name,
    cardIds: cards.map((c) => c.id),
    segments,
    blendStyle,
    emotionArc: styleMeta.emotionArcGuide,
    createdAt: now,
  };
}

/**
 * Calls the user's configured LLM to craft an emotionally continuous, unbroken ASMR audio drama
 * with smooth cross-chapter mood progression, rich persona voice styling, and per-segment auto tone.
 */
export async function generateAsmrStory(
  deckId: string,
  scopeLabel: string,
  cards: StudyCard[],
  persona: AsmrPersona,
  aiConfig: AiExtractConfig,
  settings: AsmrSettings,
  recentStories: AsmrStory[] = []
): Promise<{ story: AsmrStory; usedAi: boolean; notice?: string }> {
  const picked = cards.slice(0, 6);
  if (picked.length === 0) {
    throw new Error('当前分区暂无可选知识卡片');
  }

  const blendStyle: AsmrBlendStyle = settings.blendStyle || 'story_weave';
  const styleMeta =
    ASMR_BLEND_STYLES.find((s) => s.key === blendStyle) || ASMR_BLEND_STYLES[0];

  const sceneText = settings.autoFreshScene
    ? chooseFreshScene(settings, recentStories)
    : settings.customScenePrompt.trim() || FRESH_SCENES[0];

  if (!aiConfig.apiUrl.trim() || !aiConfig.apiKey.trim()) {
    return {
      story: buildLocalFallbackStory(deckId, scopeLabel, picked, persona, sceneText, blendStyle),
      usedAi: false,
      notice:
        '未配置大模型 API，已用本地连贯情绪弧线模板 + 自动语气生成剧本；配置大模型后剧情深度与声线细节会更惊艳！',
    };
  }

  const pointsText = picked
    .map((c, idx) => {
      const kwHint =
        c.clozeTerms && c.clozeTerms.length > 0
          ? `（核心必留关键词：${c.clozeTerms.slice(0, 4).join('、')}）`
          : '';
      return `${idx + 1}. [${c.chapterTitle || '知识点'}] ${c.text}${kwHint}`;
    })
    .join('\n');

  const avoidTitles = recentStories
    .slice(0, 4)
    .map((s) => s.title)
    .join('、');

  const systemPrompt = `你是顶级的中文沉浸音频剧编剧、ASMR 声音导演与认知记忆专家。你要创作一段**一气呵成、毫无割裂感、章节之间情绪丝滑连贯**的贴耳 ASMR 沉浸音频剧本，把大学生考点自然无痕地编织进故事与陪伴氛围里。

【角色人设（务必写活细节、口吻与声线特征）】
- 角色名：${persona.name}
- 对听众的称呼：${persona.userNickname || '你'}
- 声线与说话质感：${persona.voiceStyle || '贴耳温柔自然、有呼吸感'}
- 性格、互动习惯与小动作感：${persona.personality}
- 轻撩与亲密氛围：${TEASE_INSTRUCTIONS[persona.teaseLevel]}
- 本次专属新鲜场景：${sceneText}
- 本次知识点融合风格：${styleMeta.promptGuide}
- 建议整篇情绪弧线：${styleMeta.emotionArcGuide}
${avoidTitles ? `- 避免与最近听过的标题和桥段雷同（最近听过：${avoidTitles}），请写出全新的故事切入点与细节！` : ''}

【核心铁律：连贯不断续 + 情绪跨章丝滑过渡 + 拒绝生硬硬塞】
1. **绝不碎片化、绝不断断续续**：
   - 全篇严格组织为 **4~5 个饱满连贯的完整篇章段落（每段约 95~175 字）**，禁止切成七八段只有一两句话的零碎短句！
   - 就像真人录了一条完整的 3 分钟贴耳长语音，段落之间只做极其自然的换气，**后一段的开头必须从前一段的尾句语义和情绪里自然生长出来**（例如承接上一句的画面、叹息、轻笑或话头），听起来完全是一镜到底。
2. **跨章节情绪连贯弧线（不能突然变脸或语速突变）**：
   - 先为整篇定好一条清晰递进的情绪曲线 \`emotionArc\`（如“柔声破冰 → 渐近升温 → 轻笑融点 → 温沉收束”）。
   - 相邻两段之间的 \`voiceMood\` 必须循序渐进（例如 \`vivid_story\` → \`teasing\` → \`whisper\` → \`gentle\` → \`sleepy_coax\`），**严禁**从欢快调侃瞬间硬切到极慢哄睡，或突然忽快忽慢（相邻段落 \`speechRate\` 差值必须控制在 ±0.04 以内）。
   - 每一段的 \`toneInstruction\` 都要体现与上一段的承接感（例如“承接上一段温柔叙事，声音自然再压低半分贴近耳畔…”）。
3. **知识点完全长在剧情里，杜绝课本拼接感**：
   - 严禁出现“接下来背下一条”“随机抽到第X条”“第1点……第2点……”“听好了——（突然粘贴定义）”等出戏说法。
   - 把每个考点先用角色自己的口吻、生活比喻或情境联想聊活，再顺滑地嵌入核心考点术语，让听众像听一段完整故事一样自然记住。
   - 最后一段 (\`act: "recap"\`) 不要报编号清单！顺着故事尾声的余韵，用放慢沉淀下来的温柔声音把刚才聊过的核心要点自然串联回味一遍收尾。

【可用 voiceMood 枚举（从极缓到灵动排序，相邻段落尽量邻近过渡）】
- \`"sleepy_coax"\`（睡前哄睡，约 0.83x）
- \`"whisper"\`（耳畔轻语，约 0.87x）
- \`"gentle"\`（温柔安抚，约 0.90x）
- \`"shy_pause"\`（呼吸拉扯，约 0.88x）
- \`"serious_soft"\`（低沉认真，约 0.92x）
- \`"vivid_story"\`（娓娓道来，约 0.94x）
- \`"teasing"\`（轻撩调侃，约 0.96x）
- \`"playful_laugh"\`（轻笑宠溺，约 0.97x）

【语音合成口语规范】
- spokenText 里只写直接朗读的自然口语台词，绝不写旁白括号（不要写“（凑近耳边）”）。
- 善用自然的逗号、顿号与少量省略号营造呼吸感，不要滥用省略号导致朗读卡顿；可极克制地点缀 [轻笑]、[笑]、[叹气]（全篇最多 2~3 处）。
- 非抽背模式下 \`pauseAfterSec\` 一律设为 \`0\`（保证无缝连播不断续）；仅在 \`roleplay_quiz\` 模式明确提问等待心算时可设为 \`2\`。
- 严格返回纯 JSON 对象，不要输出任何额外解释或 markdown 代码块：
{
  "title": "富有画面感且不重复的短标题（14字以内）",
  "emotionArc": "整篇情绪连贯弧线（如：柔声破冰 → 渐近微撩 → 贴耳融点 → 温沉哄睡）",
  "segments": [
    {
      "act": "intro" | "tease" | "recap",
      "cue": "画面与情绪提示（如：雨声渐轻 · 凑近耳畔）",
      "emotionTransition": "与上一段的情绪承接说明（如：承接开场轻松笑意，声音慢慢压低贴近）",
      "voiceMood": "whisper",
      "toneInstruction": "15~34字具体配音导演指令，包含情绪承接与呼吸质感",
      "speechRate": 0.88,
      "spokenText": "95~175字连贯流畅的自然口语台词",
      "pauseAfterSec": 0,
      "highlightedPoint": "本段自然融入的核心考点关键词摘要（无则留空字符串）"
    }
  ]
}`;

  try {
    const res = await callLlmChat(
      aiConfig.apiUrl,
      aiConfig.apiKey,
      {
        model: aiConfig.model || 'deepseek-chat',
        temperature: 0.86,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `分区范围：《${scopeLabel}》（随机种子 ${Date.now() % 9973}）\n请以「${persona.name}」的鲜明口吻与「${styleMeta.label}」风格，将以下 ${picked.length} 条考点编织为 4~5 段**一气呵成、情绪跨章丝滑连贯、不断断续续**的 ASMR 音频剧本：\n${pointsText}`,
          },
        ],
      },
      65000
    );

    if (!res.ok) {
      throw new Error(`大模型返回状态码 ${res.status}`);
    }

    const data = res.data as { choices?: Array<{ message?: { content?: string } }> };
    const raw = data?.choices?.[0]?.message?.content || '';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('大模型返回剧本格式异常');
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      title?: string;
      emotionArc?: string;
      segments?: Array<{
        act?: string;
        cue?: string;
        emotionTransition?: string;
        voiceMood?: string;
        toneInstruction?: string;
        speechRate?: number;
        spokenText?: string;
        pauseAfterSec?: number;
        highlightedPoint?: string;
      }>;
    };

    const now = Date.now();
    const rawSegments: AsmrSegment[] = (parsed.segments || [])
      .filter((s) => s?.spokenText?.trim())
      .map((s, idx) => {
        const act: AsmrSegment['act'] =
          s.act === 'intro' || s.act === 'recap' ? s.act : 'tease';
        const cue = (s.cue || '轻声低语').trim();
        const spokenText = (s.spokenText || '').trim();
        const rawMood = s.voiceMood as AsmrMoodKey | undefined;
        const voiceMood: AsmrMoodKey =
          rawMood && VALID_MOOD_KEYS.has(rawMood)
            ? rawMood
            : inferAsmrMood({ act, cue, spokenText }, persona, blendStyle);
        const profile = ASMR_MOOD_PROFILES[voiceMood];
        const parsedRate = Number(s.speechRate);
        const speechRate =
          Number.isFinite(parsedRate) && parsedRate >= 0.78 && parsedRate <= 1.08
            ? Number(parsedRate.toFixed(2))
            : profile.rateFactor;
        const toneInstruction = (s.toneInstruction || '').trim() || profile.instruction;

        return {
          id: `seg_ai_${now}_${idx}`,
          act,
          cue,
          emotionTransition: s.emotionTransition?.trim() || undefined,
          spokenText,
          pauseAfterSec: Math.max(0, Math.min(4, Number(s.pauseAfterSec ?? 0))),
          highlightedPoint: s.highlightedPoint?.trim() || undefined,
          voiceMood,
          toneInstruction,
          speechRate,
        };
      });

    if (rawSegments.length < 2) {
      throw new Error('生成的剧本段落过少');
    }

    const segments = smoothEmotionalContinuity(rawSegments, persona, blendStyle);

    return {
      story: {
        id: `asmr_${now}`,
        deckId,
        deckTitle: scopeLabel,
        title: (parsed.title || `${persona.name} · ${scopeLabel}`).trim(),
        personaId: persona.id,
        personaName: persona.name,
        cardIds: picked.map((c) => c.id),
        segments,
        blendStyle,
        emotionArc: (parsed.emotionArc || styleMeta.emotionArcGuide).trim(),
        createdAt: now,
      },
      usedAi: true,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : '连接失败';
    return {
      story: buildLocalFallbackStory(deckId, scopeLabel, picked, persona, sceneText, blendStyle),
      usedAi: false,
      notice: `大模型生成失败（${errMsg}），已为你先生成本地连贯情绪弧线剧本，可在「大模型 API」核对配置后重试。`,
    };
  }
}
