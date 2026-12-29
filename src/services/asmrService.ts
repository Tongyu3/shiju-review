import type {
  AiExtractConfig,
  AsmrPersona,
  AsmrSegment,
  AsmrSettings,
  AsmrStory,
  StudyCard,
  TeaseLevel,
} from '../types';
import { callLlmChat } from './llmService';

const TEASE_INSTRUCTIONS: Record<TeaseLevel, string> = {
  subtle:
    '氛围克制温柔，像深夜私享电台或安静自习室里的低语陪伴，保持尊重与优雅的亲近感，不油腻。',
  playful:
    '轻撩推拉风格（PG-13 校园恋爱/暧昧陪伴感）：带点耳边悄悄话、轻笑、微微挑逗和俏皮考问，让人心跳微快又忍不住想接着听完，但保持高级含蓄与合规，绝不低俗露骨。',
  immersive:
    '高度沉浸的贴耳角色扮演感：强烈的呼吸感、停顿拉扯、近距离轻声细语和宠溺/傲娇情绪起伏，把枯燥考点伪装成一场让人脸红心跳的深夜私密复习对话（依然保持优雅高级、无露骨违禁内容）。',
};

const FRESH_SCENES = [
  '下雨的深夜自习室最后一排，窗外雨点敲打玻璃，两人靠得很近小声抽背',
  '图书馆闭馆前的靠窗角落，共用一副耳机，在翻书声里压低声音悄悄考问',
  '深夜微暗暖黄台灯旁，书本摊在桌角，贴近耳畔用低语哄睡式顺一遍考点',
  '晚自习结束后的安静林荫长椅，微风吹过，边散步边把零散知识点串成悄悄话',
  '周末午后暖气很足的静谧小咖啡馆，拿铁还冒着热气，在轻松调侃中突击复习',
  '考前夜晚的安静书桌一角，对方手里拿着你的重点笔记，边轻笑逗你边贴耳提示',
];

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

  // Score each card into freshness tiers, then shuffle randomly within each tier!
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

  // Final shuffle on the selected subset so narrative ordering is fresh every single time!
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

function buildLocalFallbackStory(
  deckId: string,
  scopeLabel: string,
  cards: StudyCard[],
  persona: AsmrPersona,
  sceneText: string
): AsmrStory {
  const nick = persona.userNickname || '你';
  const now = Date.now();
  const segments: AsmrSegment[] = [
    {
      id: `seg_${now}_0`,
      act: 'intro',
      cue: `新场景 · ${sceneText.slice(0, 14)}`,
      spokenText: `${nick}，今天换个新氛围复习吧……[笑] 我把「${scopeLabel}」里的重点重新打乱挑了 ${cards.length} 条，凑近一点，听我小声念给你听，可不许走神哦。`,
      pauseAfterSec: 2,
    },
  ];

  cards.forEach((c, idx) => {
    const preview = c.text.slice(0, Math.min(12, Math.floor(c.text.length * 0.4)));
    segments.push({
      id: `seg_${now}_t_${idx}`,
      act: 'tease',
      cue: idx % 2 === 0 ? '轻声考问 · 留白停顿' : '贴耳低语 · 温柔提醒',
      spokenText:
        idx % 2 === 0
          ? `随机抽到这一条……听到「${preview}」的时候，你脑子里第一时间蹦出的是什么？别偷看屏幕，闭眼想两秒。`
          : `嗯，呼吸放慢一点……这一条打乱顺序之后你还能反应过来吗？听好了——${c.text}`,
      pauseAfterSec: idx % 2 === 0 ? 3 : 2,
      highlightedPoint: c.text.slice(0, 26) + (c.text.length > 26 ? '…' : ''),
    });

    if (idx % 2 === 0) {
      segments.push({
        id: `seg_${now}_a_${idx}`,
        act: 'tease',
        cue: '轻笑揭晓 · 完整考点',
        spokenText: `[笑] 反应慢半拍也没关系，我贴着耳朵告诉你——${c.text} 这次记牢了吧？`,
        pauseAfterSec: 2,
        highlightedPoint: c.text.slice(0, 26) + (c.text.length > 26 ? '…' : ''),
      });
    }
  });

  const recapJoined = cards.map((c, i) => `第${i + 1}点，${c.text}`).join(' ');
  segments.push({
    id: `seg_${now}_recap`,
    act: 'recap',
    cue: '终局串联 · 温柔完整复盘',
    spokenText: `好了，刚才把顺序打乱考了你一圈，现在我把今天混搭的这 ${cards.length} 个核心考点重新串成一条完整的线，你跟着我心里默念一遍：${recapJoined} 很棒，今天的新鲜复习就到这里啦，${nick}。`,
    pauseAfterSec: 1,
    highlightedPoint: `完整串联复习（共 ${cards.length} 个混搭考点）`,
  });

  return {
    id: `asmr_${now}`,
    deckId,
    deckTitle: scopeLabel,
    title: `${persona.name} · ${scopeLabel.slice(0, 8)}混搭 #${String(now).slice(-3)}`,
    personaId: persona.id,
    personaName: persona.name,
    cardIds: cards.map((c) => c.id),
    segments,
    createdAt: now,
  };
}

/**
 * Calls the user's configured LLM to craft a fresh, randomized Three-Act ASMR story:
 * Act 1 (intro): Fresh rotating scene & persona hook
 * Act 2 (tease): Playful fragmented whispering weaving in shuffled partition keypoints + recall pauses
 * Act 3 (recap): Cohesive full recap tying all chosen keypoints together verbatim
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

  const sceneText = settings.autoFreshScene
    ? chooseFreshScene(settings, recentStories)
    : settings.customScenePrompt.trim() || FRESH_SCENES[0];

  if (!aiConfig.apiUrl.trim() || !aiConfig.apiKey.trim()) {
    return {
      story: buildLocalFallbackStory(deckId, scopeLabel, picked, persona, sceneText),
      usedAi: false,
      notice: '未配置大模型 API，已使用本地三幕式随机混搭模板生成；配置大模型后每次都会创作全新剧情！',
    };
  }

  const pointsText = picked
    .map((c, idx) => `${idx + 1}. [${c.chapterTitle || '知识点'}] ${c.text}`)
    .join('\n');

  const avoidTitles = recentStories
    .slice(0, 4)
    .map((s) => s.title)
    .join('、');

  const systemPrompt = `你是顶级中文 ASMR 语音剧本编剧与高效记忆专家。请把用户提供的【随机打乱混搭】的大学生复习考点，编排成一段全新、有新鲜感、听起来极其上头且能真正帮助记住考点的【三幕式贴耳 ASMR 语音剧本】。

【角色人设】
- 角色名：${persona.name}
- 对听众的称呼：${persona.userNickname || '你'}
- 性格与说话特点：${persona.personality}
- 轻撩与氛围要求：${TEASE_INSTRUCTIONS[persona.teaseLevel]}
- 本次专属新鲜场景设定：${sceneText}
${avoidTitles ? `- 避免与最近听过的标题和套路雷同（最近听过：${avoidTitles}），请给出全新的开场切入点与互动桥段！` : ''}

【三幕式结构硬性要求】
1. 第一幕 (act: "intro")：1~2 段，自然代入上述全新场景与角色人设，迅速抓住听众注意力。
2. 第二幕 (act: "tease")：4~8 段短句，以人设口吻穿插轻撩/调侃/耳边提问，把这些来自不同章节/卡组的考点【断断续续、巧妙串联、自然口语化地融入进去】：先抛钩子或前半句考点并设 2~3 秒停顿让听众心里接词，再柔声揭晓完整关键概念并夸奖或逗一下听众。
3. 第三幕 (act: "recap")：1~2 段，情绪沉淀下来，用温柔清晰的语调把前面埋进去的【全部考点准确、连贯、完整地串联复述一遍】，形成完美的应试记忆闭环。

【朗读适配细节】
- 适合语音合成自然朗读：多用短句、省略号“……”制造呼吸与停顿感；可少量点缀中文语音事件标签如 [笑]、[叹气]（整篇最多 2~3 处）。
- spokenText 里只能写要读出来的台词，不要写旁白括号（例如不要写“（凑近耳边）”），动作/氛围提示请写在 cue 字段里。
- 必须严格返回纯 JSON 对象，不要输出任何额外解释或 markdown 代码块：
{
  "title": "富有画面感且不重复的短标题（14字以内）",
  "segments": [
    {
      "act": "intro" | "tease" | "recap",
      "cue": "氛围/语气提示（如：凑近耳边 · 轻笑）",
      "spokenText": "直接交给语音模型朗读的台词",
      "pauseAfterSec": 2,
      "highlightedPoint": "本段融入的核心考点摘要（无则留空字符串）"
    }
  ]
}`;

  try {
    const res = await callLlmChat(
      aiConfig.apiUrl,
      aiConfig.apiKey,
      {
        model: aiConfig.model || 'deepseek-chat',
        temperature: 0.85,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `分区范围：《${scopeLabel}》（随机种子 ${Date.now() % 9973}）\n请将以下随机打乱混搭的 ${picked.length} 条考点自然融入全新三幕式 ASMR 剧本中：\n${pointsText}`,
          },
        ],
      },
      55000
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
      segments?: Array<{
        act?: string;
        cue?: string;
        spokenText?: string;
        pauseAfterSec?: number;
        highlightedPoint?: string;
      }>;
    };

    const now = Date.now();
    const validSegments: AsmrSegment[] = (parsed.segments || [])
      .filter((s) => s?.spokenText?.trim())
      .map((s, idx) => ({
        id: `seg_ai_${now}_${idx}`,
        act: s.act === 'intro' || s.act === 'recap' ? s.act : 'tease',
        cue: (s.cue || '轻声低语').trim(),
        spokenText: (s.spokenText || '').trim(),
        pauseAfterSec: Math.max(0, Math.min(5, Number(s.pauseAfterSec ?? 2))),
        highlightedPoint: s.highlightedPoint?.trim() || undefined,
      }));

    if (validSegments.length < 2) {
      throw new Error('生成的剧本段落过少');
    }

    return {
      story: {
        id: `asmr_${now}`,
        deckId,
        deckTitle: scopeLabel,
        title: (parsed.title || `${persona.name} · ${scopeLabel}`).trim(),
        personaId: persona.id,
        personaName: persona.name,
        cardIds: picked.map((c) => c.id),
        segments: validSegments,
        createdAt: now,
      },
      usedAi: true,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : '连接失败';
    return {
      story: buildLocalFallbackStory(deckId, scopeLabel, picked, persona, sceneText),
      usedAi: false,
      notice: `大模型生成失败（${errMsg}），已为你先生成本地随机混搭模板剧本，可在「大模型 API」核对配置后重试。`,
    };
  }
}
