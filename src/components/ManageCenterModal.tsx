import React, { useEffect, useRef, useState } from 'react';
import type { BreezeVoice, ImportedDocument, StudyCard, StudyDeck, SubjectSpace } from '../types';
import {
  clearAllAudioCache,
  deleteCachedAudio,
  listCachedEntries,
  type CachedAudioEntry,
} from '../services/audioCache';
import { IconDoc, IconEdit, IconExport, IconTrash, IconUpload } from './Icons';

type ManageTab = 'decks' | 'docs' | 'categories' | 'audio';

interface ManageCenterModalProps {
  subjects: SubjectSpace[];
  documents: ImportedDocument[];
  decks: StudyDeck[];
  cards: StudyCard[];
  voices: BreezeVoice[];
  activeVoiceId: string;
  aiConfigured: boolean;
  ttsConfigured: boolean;
  onClose: () => void;
  onOpenAiConfig: () => void;
  onOpenTtsPlayer: () => void;
  onSelectVoice: (voiceId: string) => void;
  onDeleteVoice: (voiceId: string) => void;
  onRenameDeck: (deckId: string, nextTitle: string) => void;
  onDeleteDeck: (deckId: string) => void;
  onDeleteDocument: (docId: string) => void;
  onDeleteSubcategory: (subjectId: string, subcat: string) => void;
  onDeleteSubject: (subjectId: string) => void;
  onExportBackup: (includeApiKeys: boolean) => void;
  onImportBackup: (rawJson: string) => { ok: boolean; message: string };
  onResetAll: () => void;
}

export const ManageCenterModal: React.FC<ManageCenterModalProps> = ({
  subjects,
  documents,
  decks,
  cards,
  voices,
  activeVoiceId,
  aiConfigured,
  ttsConfigured,
  onClose,
  onOpenAiConfig,
  onOpenTtsPlayer,
  onSelectVoice,
  onDeleteVoice,
  onRenameDeck,
  onDeleteDeck,
  onDeleteDocument,
  onDeleteSubcategory,
  onDeleteSubject,
  onExportBackup,
  onImportBackup,
  onResetAll,
}) => {
  const [tab, setTab] = useState<ManageTab>('decks');
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [audioEntries, setAudioEntries] = useState<Omit<CachedAudioEntry, 'blob'>[]>([]);
  const [includeKeysInBackup, setIncludeKeysInBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [renamingDeckId, setRenamingDeckId] = useState<string | null>(null);
  const [renameDeckVal, setRenameDeckVal] = useState('');
  const backupInputRef = useRef<HTMLInputElement>(null);

  const loadAudioEntries = async () => {
    const entries = await listCachedEntries();
    setAudioEntries(entries);
  };

  useEffect(() => {
    if (tab === 'audio') {
      loadAudioEntries();
    }
  }, [tab]);

  const subjectName = (id: string) => subjects.find((s) => s.id === id)?.name || '未分类';

  const requestDelete = (key: string, action: () => void) => {
    if (confirmKey === key) {
      action();
      setConfirmKey(null);
    } else {
      setConfirmKey(key);
    }
  };

  const totalAudioKB = (
    audioEntries.reduce((sum, e) => sum + (e.sizeBytes || 0), 0) / 1024
  ).toFixed(1);

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[412px] h-[82vh] rounded-t-3xl sheet-surface p-5 flex flex-col gap-3.5"
        style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 20px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold">内容与数据管理中心</h3>
            <p className="text-[11px] app-text-3 mt-0.5">
              点击删除后需再点一次「确认」以防误删
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg ice-surface-2 text-xs app-text-2"
          >
            完成
          </button>
        </div>

        {/* Quick External API Shortcuts (LLM + Breeze TTS) */}
        <div className="grid grid-cols-2 gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={onOpenAiConfig}
            className="p-2.5 rounded-2xl ice-surface-2 flex items-center justify-between gap-2 text-left"
          >
            <div className="min-w-0">
              <div className="font-semibold truncate">大模型 API</div>
              <div className="text-[11px] app-text-3 mt-0.5">
                {aiConfigured ? '已配置 · 点击修改' : '未配置 · 点击接入'}
              </div>
            </div>
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: aiConfigured ? '#4CAF50' : 'var(--app-amber)' }}
            />
          </button>
          <button
            type="button"
            onClick={onOpenTtsPlayer}
            className="p-2.5 rounded-2xl ice-surface-2 flex items-center justify-between gap-2 text-left"
          >
            <div className="min-w-0">
              <div className="font-semibold truncate">Breeze TTS</div>
              <div className="text-[11px] app-text-3 mt-0.5">
                {ttsConfigured ? '已配置 · 音色管理' : '去配置语音接口'}
              </div>
            </div>
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: ttsConfigured ? '#4CAF50' : 'var(--app-amber)' }}
            />
          </button>
        </div>

        {/* 4-Tab Switcher */}
        <div className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl ice-surface-2 text-xs shrink-0">
          {(
            [
              { key: 'decks', label: `卡组(${decks.length})` },
              { key: 'docs', label: `文档(${documents.length})` },
              { key: 'categories', label: `分类(${subjects.length})` },
              { key: 'audio', label: '语音库' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setTab(item.key);
                setConfirmKey(null);
              }}
              className={`py-1.5 rounded-xl font-medium transition ${
                tab === item.key ? 'app-ink-bg' : 'app-text-2'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Content List */}
        <div className="flex-1 overflow-y-auto no-scrollbar space-y-2.5 text-xs">
          {/* 1. DECKS */}
          {tab === 'decks' && (
            <>
              {decks.length === 0 ? (
                <div className="p-8 text-center app-text-3">暂无复习卡组</div>
              ) : (
                decks.map((deck) => {
                  const count = cards.filter((c) => c.deckId === deck.id).length;
                  const key = `deck_${deck.id}`;
                  const confirming = confirmKey === key;
                  return (
                    <div
                      key={deck.id}
                      className="p-3 rounded-2xl ice-surface-2 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{deck.title}</div>
                          <div className="text-[11px] app-text-3 mt-0.5">
                            {subjectName(deck.subjectId)} · {deck.subcategory} · {count} 张句卡
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (renamingDeckId === deck.id) {
                                setRenamingDeckId(null);
                              } else {
                                setRenamingDeckId(deck.id);
                                setRenameDeckVal(deck.title);
                              }
                            }}
                            title="重命名卡组"
                            className="p-1.5 rounded-xl ice-card app-text-2"
                          >
                            <IconEdit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => requestDelete(key, () => onDeleteDeck(deck.id))}
                            className={`px-2.5 py-1.5 rounded-xl font-medium shrink-0 inline-flex items-center gap-1 transition ${
                              confirming ? 'bg-red-500 text-white' : 'ice-card app-amber'
                            }`}
                          >
                            <IconTrash className="w-3.5 h-3.5" />
                            <span>{confirming ? '确认删除' : '删除'}</span>
                          </button>
                        </div>
                      </div>
                      {renamingDeckId === deck.id && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={renameDeckVal}
                            onChange={(e) => setRenameDeckVal(e.target.value)}
                            className="flex-1 px-2.5 py-1.5 rounded-xl ice-card focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (renameDeckVal.trim()) {
                                onRenameDeck(deck.id, renameDeckVal.trim());
                              }
                              setRenamingDeckId(null);
                            }}
                            className="px-3 py-1.5 rounded-xl app-ink-bg font-semibold shrink-0"
                          >
                            保存
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}

          {/* 2. IMPORTED DOCUMENTS */}
          {tab === 'docs' && (
            <>
              {documents.length === 0 ? (
                <div className="p-8 text-center app-text-3">暂无已导入文档</div>
              ) : (
                documents.map((doc) => {
                  const sentCount = doc.chapters.reduce((s, c) => s + c.sentences.length, 0);
                  const key = `doc_${doc.id}`;
                  const confirming = confirmKey === key;
                  return (
                    <div
                      key={doc.id}
                      className="p-3 rounded-2xl ice-surface-2 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl app-ice-soft flex items-center justify-center shrink-0">
                          <IconDoc className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{doc.fileName}</div>
                          <div className="text-[11px] app-text-3 mt-0.5">
                            {subjectName(doc.subjectId)} · {doc.chapters.length} 章 · {sentCount} 句
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => requestDelete(key, () => onDeleteDocument(doc.id))}
                        className={`px-2.5 py-1.5 rounded-xl font-medium shrink-0 inline-flex items-center gap-1 transition ${
                          confirming ? 'bg-red-500 text-white' : 'ice-card app-amber'
                        }`}
                      >
                        <IconTrash className="w-3.5 h-3.5" />
                        <span>{confirming ? '确认' : '删除'}</span>
                      </button>
                    </div>
                  );
                })
              )}
            </>
          )}

          {/* 3. SUBJECTS & SUBCATEGORIES */}
          {tab === 'categories' && (
            <>
              {subjects.map((subj) => {
                const key = `subj_${subj.id}`;
                const confirming = confirmKey === key;
                const canDeleteSubj = subjects.length > 1;
                const customSubcats = subj.subcategories.filter((sc) => sc !== '全部');

                return (
                  <div key={subj.id} className="p-3.5 rounded-2xl ice-surface-2 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{subj.name}</span>
                      {canDeleteSubj ? (
                        <button
                          type="button"
                          onClick={() => requestDelete(key, () => onDeleteSubject(subj.id))}
                          className={`px-2.5 py-1 rounded-lg font-medium inline-flex items-center gap-1 ${
                            confirming ? 'bg-red-500 text-white' : 'ice-card app-amber'
                          }`}
                        >
                          <IconTrash className="w-3 h-3" />
                          <span>{confirming ? '确认删学科' : '删学科'}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] app-text-3">至少保留 1 个学科</span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {customSubcats.length === 0 ? (
                        <span className="text-[11px] app-text-3">暂无子分类</span>
                      ) : (
                        customSubcats.map((sc) => {
                          const scKey = `sc_${subj.id}_${sc}`;
                          const scConfirm = confirmKey === scKey;
                          return (
                            <button
                              key={sc}
                              type="button"
                              onClick={() =>
                                requestDelete(scKey, () => onDeleteSubcategory(subj.id, sc))
                              }
                              className={`px-2.5 py-1 rounded-full inline-flex items-center gap-1 transition ${
                                scConfirm ? 'bg-red-500 text-white' : 'ice-card app-text-2'
                              }`}
                            >
                              <span>{scConfirm ? `删「${sc}」?` : sc}</span>
                              <span className="opacity-70">×</span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {/* 4. VOICES & LOCAL AUDIO CACHE */}
          {tab === 'audio' && (
            <>
              {/* Voice Management Section */}
              <div className="p-3.5 rounded-2xl ice-surface-2 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">已添加音色管理（{voices.length}）</div>
                    <div className="text-[11px] app-text-3 mt-0.5">
                      点击音色切换使用，点击右侧按钮可删除不需要的音色
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenTtsPlayer}
                    className="px-2.5 py-1 rounded-lg ice-card app-ice font-medium shrink-0"
                  >
                    去添加
                  </button>
                </div>

                <div className="space-y-1.5">
                  {voices.map((v) => {
                    const isAct = v.id === activeVoiceId;
                    const vKey = `voice_${v.id}`;
                    const vConfirm = confirmKey === vKey;
                    const canDelete = voices.length > 1;
                    return (
                      <div
                        key={v.id}
                        className={`p-2.5 rounded-xl flex items-center justify-between gap-2 transition ${
                          isAct ? 'app-ice-soft' : 'ice-card'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectVoice(v.id)}
                          className="flex-1 min-w-0 text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold truncate">{v.name}</span>
                            <span className="text-[10px] app-text-3 shrink-0">{v.style}</span>
                            {isAct && (
                              <span className="text-[10px] font-semibold app-ice shrink-0">
                                当前
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] app-text-3 font-mono truncate mt-0.5">
                            {v.voiceCode}
                          </div>
                        </button>
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => requestDelete(vKey, () => onDeleteVoice(v.id))}
                            className={`px-2 py-1 rounded-lg font-medium shrink-0 inline-flex items-center gap-1 ${
                              vConfirm ? 'bg-red-500 text-white' : 'ice-surface-2 app-amber'
                            }`}
                          >
                            <IconTrash className="w-3 h-3" />
                            <span>{vConfirm ? '确认' : '删除'}</span>
                          </button>
                        ) : (
                          <span className="text-[10px] app-text-3 shrink-0">保留1个</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 rounded-2xl ice-surface-2 flex items-center justify-between">
                <div>
                  <div className="font-semibold">本地语音缓存（省 Breeze 额度）</div>
                  <div className="text-[11px] app-text-3 mt-0.5">
                    共 {audioEntries.length} 条音频 · 占用 {totalAudioKB} KB
                  </div>
                </div>
                {audioEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      requestDelete('clear_audio', async () => {
                        await clearAllAudioCache();
                        await loadAudioEntries();
                      })
                    }
                    className={`px-2.5 py-1.5 rounded-xl font-medium ${
                      confirmKey === 'clear_audio' ? 'bg-red-500 text-white' : 'ice-card app-amber'
                    }`}
                  >
                    {confirmKey === 'clear_audio' ? '确认清空' : '全部清空'}
                  </button>
                )}
              </div>

              {audioEntries.length === 0 ? (
                <div className="p-8 text-center app-text-3">
                  暂无已缓存语音，使用 Breeze TTS 朗读后会自动存入这里
                </div>
              ) : (
                audioEntries.map((entry) => {
                  const key = `audio_${entry.cacheKey}`;
                  const confirming = confirmKey === key;
                  return (
                    <div
                      key={entry.cacheKey}
                      className="p-3 rounded-2xl ice-surface-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{entry.textPreview}</div>
                        <div className="text-[11px] app-text-3 mt-0.5">
                          音色：{entry.voiceCode} · {(entry.sizeBytes / 1024).toFixed(1)} KB
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          requestDelete(key, async () => {
                            await deleteCachedAudio(entry.cacheKey);
                            await loadAudioEntries();
                          })
                        }
                        className={`px-2.5 py-1.5 rounded-xl font-medium shrink-0 ${
                          confirming ? 'bg-red-500 text-white' : 'ice-card app-amber'
                        }`}
                      >
                        {confirming ? '确认' : '删除'}
                      </button>
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>

        {/* Footer Backup / Restore & Danger Action */}
        <div className="pt-2.5 border-t app-hairline space-y-2 text-xs shrink-0">
          <input
            ref={backupInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              file
                .text()
                .then((txt) => {
                  const res = onImportBackup(txt);
                  setBackupNotice(res.message);
                })
                .catch(() => setBackupNotice('读取备份文件失败'));
              e.target.value = '';
            }}
          />

          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] app-text-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeKeysInBackup}
                onChange={(e) => setIncludeKeysInBackup(e.target.checked)}
              />
              <span>备份含 API 密钥</span>
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onExportBackup(includeKeysInBackup);
                  setBackupNotice('已导出整库备份 JSON（含文档、卡组、曲线与人设）');
                }}
                className="px-2.5 py-1.5 rounded-xl app-ice-soft font-medium inline-flex items-center gap-1"
              >
                <IconExport className="w-3 h-3" />
                <span>导出备份</span>
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-xl ice-surface-2 font-medium inline-flex items-center gap-1"
              >
                <IconUpload className="w-3 h-3" />
                <span>导入恢复</span>
              </button>
            </div>
          </div>

          {backupNotice && (
            <div className="px-2.5 py-1.5 rounded-xl ice-surface-2 text-[11px] app-text-2">
              {backupNotice}
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="app-text-3">恢复初始空白状态</span>
            <button
              type="button"
              onClick={() => requestDelete('reset_all', onResetAll)}
              className={`px-3 py-1.5 rounded-xl font-medium ${
                confirmKey === 'reset_all' ? 'bg-red-500 text-white' : 'ice-surface-2 app-amber'
              }`}
            >
              {confirmKey === 'reset_all' ? '再次点击确认重置' : '重置全部数据'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
