import {
  SaveGameData,
  KnowledgeBase,
  GameMessage,
  WorldSettings,
  NPC,
  Skill,
  StatusEffect,
  WorldLoreEntry,
  GameLocation,
  LorebookEntry,
  CoreMemory,
  GenreType,
  GENRE_VALUES_FOR_TYPE,
  VectorStore,
  VectorMetadata,
  RealmBaseStatDefinition,
  AiContextEntry,
  TurnHistoryEntry,
  StartingSkill,
} from '../types';
import {
  INITIAL_KNOWLEDGE_BASE,
  DEFAULT_PLAYER_STATS,
  DEFAULT_WORLD_SETTINGS,
  APP_VERSION,
  MAX_AUTO_SAVE_SLOTS,
  DEFAULT_EMBEDDING_MODEL_ID,
  TURNS_PER_PAGE,
  DEFAULT_TIERED_STATS,
} from '../constants';
import * as GameTemplates from '../templates';
import { generateUniverseId } from './SacredTimelineService';
import { applyAutoLayout } from '../utils/tagProcessors/locationTagProcessor';
import { getApiSettings } from './apiService';
import { generateEmbeddingsWithRetry } from './embeddingService';
import { calculateRealmBaseStats, calculateEffectiveStats } from '../utils/gameLogicUtils';
import { isSillyTavernCardJson } from './sillyTavernCardService';

export type DetectedFileKind =
  | 'NATIVE_SAVE'
  | 'NATIVE_PRESET'
  | 'BMS_SAVE'
  | 'BMS_PRESET'
  | 'SILLYTAVERN_CARD'
  | 'UNKNOWN';

export interface BmsCharacterStat {
  description: string;
  effect: string;
  source: string;
  cure: string;
  type: 'GOOD' | 'BAD' | 'INJURY' | 'NEUTRAL' | 'SPECIAL' | 'NSFW' | 'KNOWLEDGE';
  duration?: number;
  value?: any; // Legacy format support
}

export interface BmsGameTurn {
  playerAction: string | null;
  storyText: string;
  choices: string[];
  tokenCount?: number;
  omniscientInterlude?: { title: string; text: string };
  vectorizationLogs?: string[];
}

export interface BmsNpc {
  id: string;
  name: string;
  gender: string;
  personality: string;
  relationship: string;
  status: string;
  lastInteractionSummary: string;
  stats?: Record<string, BmsCharacterStat>;
  isProtected?: boolean;
  sortOrder?: number;
  embedding?: number[];
}

export interface BmsSkill {
  name: string;
  description?: string;
  abilities?: any[];
}

export interface BmsChronicleEntry {
  turnNumber: number;
  timestamp: string;
  isoTimestamp?: string;
  summary: string;
  richSummary?: string;
  embedding?: number[];
  rawEmbedding?: number[];
  richEmbedding?: number[];
}

export interface BmsWorldContext {
  genre: string;
  description: string;
  isNsfw: boolean;
  narrativePerspective?: string;
  character: {
    name: string;
    gender?: string;
    customGender?: string;
    personality?: string;
    biography?: string;
    skills?: any;
  };
}

export interface BmsAiSettings {
  isLogicModeOn: boolean;
  lustModeFlavor: string | null;
  npcMindset: string;
  isConscienceModeOn: boolean;
  isStrictInterpretationOn: boolean;
  destinyCompassMode: string;
  flowOfDestinyInterval: number;
  debugMode: boolean;
}

export interface BmsKnowledgeGraph {
  nodes: Array<{
    id?: string;
    label?: string;
    name?: string;
    type?: 'PERSON' | 'PLACE' | 'ITEM' | 'EVENT' | 'CONCEPT' | string;
    description?: string;
    [key: string]: any;
  }>;
  edges: Array<{
    source?: string;
    target?: string;
    relation?: string;
    label?: string;
    [key: string]: any;
  }>;
}

export interface BmsGameState {
  history: BmsGameTurn[];
  playerStats: Record<string, BmsCharacterStat>;
  worldContext: BmsWorldContext;
  npcs: BmsNpc[];
  playerSkills: BmsSkill[];
  plotChronicle: string;
  aiSettings: BmsAiSettings;
  chronicleHistory: BmsChronicleEntry[];
  turnSinceLastWorldTurn: number;
  playerStatOrder?: string[];
  structuredState?: string;
  knowledgeGraph?: BmsKnowledgeGraph;
  recentPrompts?: string[];
}

export interface ExternalDetectionResult {
  kind: DetectedFileKind;
  data?: any;
  reason?: string;
}

export interface BmsConversionSummary {
  sourceFormat: 'BMS-TG';
  characterName: string;
  genre: string;
  turnCount: number;
  npcCount: number;
  skillCount: number;
  statusEffectCount: number;
  specialItemCount: number;
  knowledgeLoreCount: number;
  locationCount: number;
  acceptedVectorCount: number;
  mismatchedVectorCount: number;
  missingVectorCount: number;
  expectedEmbeddingDim: number;
  pendingRevectorizeItems: Array<{ text: string; metadata: VectorMetadata }>;
}

export interface BmsConvertedSaveResult {
  saveData: Omit<SaveGameData, 'id' | 'timestamp'> & { name: string };
  summary: BmsConversionSummary;
}

export const PENDING_EXTERNAL_PRESET_KEY = 'pending_external_world_preset_v1';

const DEFAULT_BMS_AI_SETTINGS: BmsAiSettings = {
  isLogicModeOn: true,
  lustModeFlavor: null,
  npcMindset: 'DEFAULT',
  isConscienceModeOn: false,
  isStrictInterpretationOn: false,
  destinyCompassMode: 'NORMAL',
  flowOfDestinyInterval: 3,
  debugMode: false,
};

/**
 * Step 1 helper: Safe cross-platform JSON file validation (handles empty file.type on Android/Windows).
 */
export function isSupportedImportFile(file: File): { ok: boolean; isJson: boolean; isGzip: boolean; isPng: boolean } {
  const lowerName = (file.name || '').toLowerCase();
  const isGzip =
    lowerName.endsWith('.gz') ||
    lowerName.endsWith('.sav.gz') ||
    file.type === 'application/gzip' ||
    file.type === 'application/x-gzip';
  const isJson = file.type === 'application/json' || lowerName.endsWith('.json');
  const isPng = file.type === 'image/png' || lowerName.endsWith('.png');
  return { ok: isJson || isGzip || isPng, isJson, isGzip, isPng };
}

/**
 * Returns expected vector dimension for the currently configured embedding model.
 * - bge-micro-v2: 384
 * - gemini-embedding-001 / text-embedding-004: 768
 */
export function getExpectedEmbeddingDimension(): number {
  try {
    const settings = getApiSettings();
    const model = (settings?.embeddingModel || DEFAULT_EMBEDDING_MODEL_ID).toLowerCase();
    if (model.includes('bge-micro') || model.includes('taylorai')) {
      return 384;
    }
    return 768;
  } catch {
    return 768;
  }
}

/**
 * Step 2: Detect file kind (Native Save vs Native Preset vs BMS-TG Save vs BMS-TG Preset vs Unknown).
 */
export function detectExternalJsonFile(rawText: string): ExternalDetectionResult {
  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { kind: 'UNKNOWN', reason: 'Nội dung không phải JSON hợp lệ.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { kind: 'UNKNOWN', reason: 'Root JSON không phải là Object.' };
  }

  // 1. Check Native Save of Phi Thăng Giả
  if (
    parsed.knowledgeBase &&
    typeof parsed.knowledgeBase === 'object' &&
    Array.isArray(parsed.gameMessages) &&
    typeof parsed.name === 'string'
  ) {
    return { kind: 'NATIVE_SAVE', data: parsed };
  }

  // 2. Check BMS-TG Save (GameState)
  const hasHistory =
    Array.isArray(parsed.history) &&
    parsed.history.every(
      (turn: any) =>
        turn &&
        typeof turn === 'object' &&
        typeof turn.storyText === 'string' &&
        Array.isArray(turn.choices)
    );
  const hasPlayerStats =
    parsed.playerStats &&
    typeof parsed.playerStats === 'object' &&
    !Array.isArray(parsed.playerStats);
  const hasWorldContext =
    parsed.worldContext &&
    typeof parsed.worldContext === 'object' &&
    typeof parsed.worldContext.genre === 'string' &&
    typeof parsed.worldContext.description === 'string' &&
    typeof parsed.worldContext.isNsfw === 'boolean' &&
    parsed.worldContext.character &&
    typeof parsed.worldContext.character.name === 'string';

  if (hasHistory && hasPlayerStats && hasWorldContext) {
    return { kind: 'BMS_SAVE', data: hydrateBmsSave(parsed) };
  }

  // 3. Check BMS-TG World Preset (WorldCreationState)
  const isBmsPreset =
    !('history' in parsed) &&
    typeof parsed.genre === 'string' &&
    typeof parsed.description === 'string' &&
    typeof parsed.isNsfw === 'boolean' &&
    parsed.character &&
    typeof parsed.character.name === 'string';

  if (isBmsPreset) {
    return { kind: 'BMS_PRESET', data: parsed };
  }

  // 4. Check Native WorldSettings Preset
  if (typeof parsed.theme === 'string' && typeof parsed.playerName === 'string') {
    return { kind: 'NATIVE_PRESET', data: parsed };
  }

  // 5. Check SillyTavern Character Card JSON (V1 / V2 / V3)
  if (isSillyTavernCardJson(parsed)) {
    return { kind: 'SILLYTAVERN_CARD', data: parsed };
  }

  return {
    kind: 'UNKNOWN',
    reason: 'Không khớp cấu trúc Save, Preset hay Character Card SillyTavern.',
  };
}

/**
 * Step 3: Hydrate & normalize legacy fields of BMS-TG Save.
 */
export function hydrateBmsSave(rawSave: any): BmsGameState {
  const save = { ...rawSave };

  save.aiSettings = {
    ...DEFAULT_BMS_AI_SETTINGS,
    ...(save.aiSettings || {}),
  };

  if (save.turnSinceLastWorldTurn === undefined) {
    save.turnSinceLastWorldTurn = 0;
  }
  if (!save.plotChronicle || typeof save.plotChronicle !== 'string') {
    save.plotChronicle = '';
  }
  if (!Array.isArray(save.playerSkills)) save.playerSkills = [];
  if (!Array.isArray(save.chronicleHistory)) save.chronicleHistory = [];
  if (!Array.isArray(save.npcs)) save.npcs = [];

  // Normalize legacy playerStats entries (converting `.value` format to structured CharacterStat)
  const normalizedStats: Record<string, BmsCharacterStat> = {};
  const rawStats = save.playerStats && typeof save.playerStats === 'object' ? save.playerStats : {};
  for (const [key, val] of Object.entries(rawStats)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const statObj = val as any;
      if ('value' in statObj && statObj.description === undefined) {
        normalizedStats[key] = {
          description: String(statObj.value ?? ''),
          effect: String(statObj.effect ?? ''),
          source: String(statObj.source ?? 'Dữ liệu cũ'),
          cure: String(statObj.cure ?? ''),
          type: statObj.type || 'NEUTRAL',
          duration: statObj.duration,
        };
      } else {
        normalizedStats[key] = {
          description: String(statObj.description ?? ''),
          effect: String(statObj.effect ?? ''),
          source: String(statObj.source ?? ''),
          cure: String(statObj.cure ?? ''),
          type: statObj.type || 'NEUTRAL',
          duration: statObj.duration,
        };
      }
    } else {
      normalizedStats[key] = {
        description: String(val ?? ''),
        effect: '',
        source: 'Dữ liệu cũ',
        cure: '',
        type: 'NEUTRAL',
      };
    }
  }
  save.playerStats = normalizedStats;

  // Normalize NPC order and isProtected flag
  const hasLegacyNpcOrder = save.npcs.some((npc: any) => npc?.sortOrder === undefined);
  if (hasLegacyNpcOrder) {
    save.npcs = [...save.npcs]
      .filter((npc: any) => npc && typeof npc === 'object')
      .sort((a: any, b: any) => String(a.name || '').localeCompare(String(b.name || '')))
      .map((npc: any, index: number) => ({
        ...npc,
        isProtected: Boolean(npc.isProtected),
        sortOrder: index,
      }));
  } else {
    save.npcs = [...save.npcs]
      .filter((npc: any) => npc && typeof npc === 'object')
      .map((npc: any) => ({ ...npc, isProtected: Boolean(npc.isProtected) }))
      .sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }

  // Normalize playerStatOrder
  if (!Array.isArray(save.playerStatOrder)) {
    save.playerStatOrder = Object.keys(save.playerStats).sort((a, b) => a.localeCompare(b));
  }

  return save as BmsGameState;
}

function mapBmsGenre(rawGenre: string): {
  genre: GenreType;
  customGenreName: string;
  isCultivation: boolean;
  tutienhiep: number;
} {
  const lower = (rawGenre || '').toLowerCase().trim();

  const matches: Array<{ keywords: string[]; genre: GenreType; isCultivation: boolean; tutienhiep: number }> = [
    { keywords: ['tu tiên', 'tiên hiệp', 'tu chân'], genre: 'Tu Tiên (Mặc định)', isCultivation: true, tutienhiep: 1 },
    { keywords: ['kiếm hiệp', 'võ hiệp', 'giang hồ'], genre: 'Kiếm Hiệp', isCultivation: true, tutienhiep: 0 },
    { keywords: ['huyền huyễn', 'huyền ảo', 'đông phương'], genre: 'Huyền Huyễn', isCultivation: true, tutienhiep: 0 },
    { keywords: ['khoa huyễn', 'sci-fi', 'tương lai', 'vũ trụ'], genre: 'Khoa Huyễn', isCultivation: false, tutienhiep: 0 },
    { keywords: ['đô thị', 'hiện đại', 'đời thường'], genre: 'Đô Thị', isCultivation: false, tutienhiep: 0 },
    { keywords: ['võng du', 'game', 'trò chơi'], genre: 'Võng Du', isCultivation: true, tutienhiep: 0 },
    { keywords: ['dị giới', 'isekai', 'xuyên không'], genre: 'Dị Giới', isCultivation: true, tutienhiep: 0 },
    { keywords: ['mạt thế', 'tận thế', 'zombie', 'hậu tận thế'], genre: 'Mạt Thế', isCultivation: false, tutienhiep: 0 },
    { keywords: ['fantasy', 'phương tây', 'ma pháp', 'phép thuật'], genre: 'Phương Tây Fantasy', isCultivation: true, tutienhiep: 0 },
    { keywords: ['kinh dị', 'tâm linh', 'ma quái', 'linh dị'], genre: 'Kinh Dị/Tâm Linh', isCultivation: false, tutienhiep: 0 },
    { keywords: ['lịch sử', 'quân sự', 'chiến tranh', 'cổ đại'], genre: 'Lịch Sử/Quân Sự', isCultivation: false, tutienhiep: 0 },
    { keywords: ['cung đấu', 'gia đấu', 'hậu cung', 'triều đình'], genre: 'Cung Đấu/Gia Đấu', isCultivation: false, tutienhiep: 0 },
  ];

  for (const item of matches) {
    if (item.keywords.some((kw) => lower.includes(kw))) {
      return {
        genre: item.genre,
        customGenreName: '',
        isCultivation: item.isCultivation,
        tutienhiep: item.tutienhiep,
      };
    }
  }

  const exact = GENRE_VALUES_FOR_TYPE.find((g) => g.toLowerCase() === lower);
  if (exact) {
    return {
      genre: exact,
      customGenreName: '',
      isCultivation: exact === 'Tu Tiên (Mặc định)' || exact === 'Huyền Huyễn' || exact === 'Kiếm Hiệp',
      tutienhiep: exact === 'Tu Tiên (Mặc định)' ? 1 : 0,
    };
  }

  return {
    genre: 'Khác (Tự định nghĩa)',
    customGenreName: rawGenre || 'Tùy Chỉnh',
    isCultivation: false,
    tutienhiep: 0,
  };
}

function normalizeGender(gender?: string, customGender?: string): 'Nam' | 'Nữ' | 'Khác' {
  const g = (gender || customGender || '').toLowerCase().trim();
  if (g === 'nam' || g === 'male') return 'Nam';
  if (g === 'nữ' || g === 'nu' || g === 'female') return 'Nữ';
  return 'Khác';
}

function normalizeNpcGender(gender?: string): 'Nam' | 'Nữ' | 'Khác' | 'Không rõ' {
  const g = (gender || '').toLowerCase().trim();
  if (g === 'nam' || g === 'male') return 'Nam';
  if (g === 'nữ' || g === 'nu' || g === 'female') return 'Nữ';
  if (g === 'khác' || g === 'other') return 'Khác';
  return 'Không rõ';
}

/**
 * Converts a BMS-TG WorldCreationState preset into Phi Thăng Giả WorldSettings.
 */
export function convertBmsPresetToWorldSettings(worldContext: BmsWorldContext): WorldSettings {
  const genreMapped = mapBmsGenre(worldContext.genre);
  const char = worldContext.character || { name: 'Nhân Vật Chính' };
  const playerGender = normalizeGender(char.gender, char.customGender);

  let startingTraits = '';
  const startingSkills: StartingSkill[] = [];

  if (typeof char.skills === 'string') {
    startingTraits = char.skills;
  } else if (Array.isArray(char.skills)) {
    const names: string[] = [];
    char.skills.forEach((sk: any) => {
      if (typeof sk === 'string') {
        names.push(sk);
        startingSkills.push({
          name: sk,
          description: sk,
          skillType: GameTemplates.SkillType.KHAC,
          manaCost: 0,
          damageMultiplier: 0.16,
          baseDamage: 10,
        });
      } else if (sk && typeof sk === 'object' && sk.name) {
        names.push(sk.name);
        startingSkills.push({
          name: sk.name,
          description: sk.description || sk.name,
          skillType: GameTemplates.SkillType.KHAC,
          specialEffects: Array.isArray(sk.abilities) ? sk.abilities.join('; ') : undefined,
          manaCost: 0,
          damageMultiplier: 0.16,
          baseDamage: 10,
        });
      }
    });
    startingTraits = names.join(', ');
  }

  const defaultMajors = genreMapped.isCultivation
    ? 'Phàm Nhân - Luyện Khí - Trúc Cơ - Kim Đan - Nguyên Anh - Hóa Thần'
    : 'Người Thường - Tân Thủ - Tinh Anh - Cao Thủ - Tông Sư';
  const defaultMinors = 'Sơ Kỳ - Trung Kỳ - Hậu Kỳ - Đỉnh Phong';
  const parsedMajors = defaultMajors.split(' - ').map((name) => ({ name, levels: 4 }));
  const parsedMinors = defaultMinors.split(' - ');
  const initialRealm = `${parsedMajors[0].name} ${parsedMinors[0]}`;

  return {
    ...DEFAULT_WORLD_SETTINGS,
    saveGameName: `[BMS-TG] ${char.name || 'Tân Đạo Hữu'}`,
    theme: worldContext.genre || 'Phiêu lưu tự do',
    settingDescription: worldContext.description || '',
    writingStyle: worldContext.narrativePerspective
      ? `Góc nhìn: ${worldContext.narrativePerspective}. Văn phong mạch lạc, giàu miêu tả.`
      : 'Tự nhiên, mạch lạc, nhập vai sâu sắc.',
    difficulty: 'Thường',
    currencyName: genreMapped.tutienhiep === 1 ? 'Linh Thạch' : 'Tiền',
    playerName: char.name || 'Nhân Vật Chính',
    originalPlayerName: char.name || 'Nhân Vật Chính',
    playerGender,
    playerRace: 'Nhân Tộc',
    playerPersonality: char.personality || 'Bình tĩnh, cơ trí',
    playerPersonalityCore: char.personality || '',
    playerBackstory: char.biography || '',
    playerGoal: 'Tiếp tục hành trình và khám phá thế giới.',
    playerStartingTraits: startingTraits,
    startingSkills,
    nsfwMode: Boolean(worldContext.isNsfw),
    genre: genreMapped.genre,
    customGenreName: genreMapped.customGenreName,
    isCultivationEnabled: genreMapped.isCultivation,
    Tutienhiep: genreMapped.tutienhiep,
    cultivationSystem: {
      majorRealmsRaw: defaultMajors,
      minorRealmsRaw: defaultMinors,
      parsedMajors,
      parsedMinors,
      isReady: true,
    },
    daiCanhGioi: parsedMajors.map((m) => m.name),
    tieuCanhGioi: parsedMinors,
    raceCultivationSystems: [
      {
        id: 'race-bms-human',
        raceName: 'Nhân Tộc',
        realmSystem: defaultMajors,
      },
    ],
    yeuThuRealmSystem: defaultMajors,
    canhGioiKhoiDau: initialRealm,
    startingDate: { day: 1, month: 1, year: 1, timeOfDay: 'Sáng' },
    startingCurrency: 100,
  };
}

/**
 * Step 4 & 5: Converts a hydrated BMS-TG Save into Phi Thăng Giả SaveGameData.
 */
export function convertBmsSaveToNativeSave(
  bms: BmsGameState,
  originalFilename?: string
): BmsConvertedSaveResult {
  const worldConfig = convertBmsPresetToWorldSettings(bms.worldContext);
  const playerName = worldConfig.playerName;
  const history = Array.isArray(bms.history) ? bms.history : [];
  const totalTurns = history.length;

  // 1. Build GameMessage[] from BMS history
  const gameMessages: GameMessage[] = [];
  const baseTimestamp = Date.now() - totalTurns * 60000;

  history.forEach((turn, idx) => {
    const turnNumber = idx + 1;
    const turnTs = baseTimestamp + idx * 60000;

    if (turn.playerAction && turn.playerAction.trim()) {
      gameMessages.push({
        id: `bms-act-${turnNumber}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'player_action',
        content: turn.playerAction.trim(),
        isPlayerInput: true,
        timestamp: turnTs,
        turnNumber,
      });
    }

    let storyContent = turn.storyText || '';
    if (turn.omniscientInterlude && turn.omniscientInterlude.text) {
      const title = turn.omniscientInterlude.title
        ? `: ${turn.omniscientInterlude.title}`
        : '';
      storyContent += `\n\n---\n**[Nhãn Quan Toàn Tri${title}]**\n${turn.omniscientInterlude.text}`;
    }

    const mappedChoices = Array.isArray(turn.choices)
      ? turn.choices
          .filter((c) => c !== null && c !== undefined && String(c).trim() !== '')
          .map((c: any) => ({
            text: typeof c === 'string' ? c : c?.text || String(c),
          }))
      : [];

    gameMessages.push({
      id: `bms-nar-${turnNumber}-${Math.random().toString(36).slice(2, 7)}`,
      type: 'narration',
      content: storyContent,
      choices: mappedChoices,
      timestamp: turnTs + 1000,
      turnNumber,
    });
  });

  // 2. Map playerStats (StatusEffects, Inventory items, Knowledge/Lore)
  const activeStatusEffects: StatusEffect[] = [];
  const inventory: GameTemplates.InventoryItem[] = [];
  const worldLore: WorldLoreEntry[] = [];
  const coreMemories: CoreMemory[] = [];

  const statKeys =
    Array.isArray(bms.playerStatOrder) && bms.playerStatOrder.length > 0
      ? [
          ...bms.playerStatOrder.filter((k) => k in bms.playerStats),
          ...Object.keys(bms.playerStats).filter((k) => !bms.playerStatOrder!.includes(k)),
        ]
      : Object.keys(bms.playerStats || {});

  statKeys.forEach((statName, idx) => {
    const stat = bms.playerStats[statName];
    if (!stat) return;

    const fullDescParts = [
      stat.description,
      stat.effect ? `Ảnh hưởng: ${stat.effect}` : '',
      stat.source ? `Nguồn: ${stat.source}` : '',
      stat.cure ? `Cách hóa giải: ${stat.cure}` : '',
    ].filter(Boolean);
    const fullDesc = fullDescParts.join(' | ') || statName;

    if (stat.type === 'SPECIAL') {
      inventory.push({
        id: `bms-item-${idx}-${Date.now()}`,
        name: statName,
        description: fullDesc,
        category: GameTemplates.ItemCategory.MISCELLANEOUS,
        rarity: GameTemplates.ItemRarity.HIEM,
        quantity: 1,
        usable: true,
        consumable: false,
      });
    } else if (stat.type === 'KNOWLEDGE') {
      worldLore.push({
        id: `bms-lore-${idx}-${Date.now()}`,
        title: statName,
        content: fullDesc,
      });
      coreMemories.push({
        id: `bms-mem-${idx}-${Date.now()}`,
        text: `[Tri thức] ${statName}: ${fullDesc}`,
        strength: 80,
        turn: totalTurns,
        entityId: 'player',
      });
    } else {
      const effectType: StatusEffect['type'] =
        stat.type === 'GOOD'
          ? 'buff'
          : stat.type === 'BAD' || stat.type === 'INJURY'
          ? 'debuff'
          : 'neutral';
      activeStatusEffects.push({
        id: `bms-stat-${idx}-${Date.now()}`,
        name: statName,
        description: fullDesc,
        type: effectType,
        durationTurns: stat.duration !== undefined ? stat.duration : -1,
        statModifiers: {},
        specialEffects: stat.effect ? [stat.effect] : [],
        source: stat.source || undefined,
      });
    }
  });

  // 3. Map playerSkills
  const playerSkills: Skill[] = (bms.playerSkills || []).map((sk, idx) => {
    const abilityList = Array.isArray(sk.abilities)
      ? sk.abilities.map((ab: any) =>
          typeof ab === 'string' ? ab : ab?.name || ab?.description || JSON.stringify(ab)
        )
      : [];
    return {
      id: `bms-skill-${idx}-${Date.now()}`,
      name: sk.name || `Kỹ năng ${idx + 1}`,
      description: sk.description || '',
      skillType: worldConfig.isCultivationEnabled
        ? GameTemplates.SkillType.LINH_KI
        : GameTemplates.SkillType.KHAC,
      detailedEffect: abilityList.join('; ') || sk.description || '',
      otherEffects: abilityList,
      manaCost: 0,
      damageMultiplier: 0.16,
      baseDamage: 10,
      healingAmount: 0,
      healingMultiplier: 0,
      level: 1,
      exp: 0,
      proficiency: 0,
      maxProficiency: 100,
      proficiencyTier: 'Sơ Nhập',
    };
  });

  // 4. Map NPCs + Vector checking (Step 5)
  const expectedDim = getExpectedEmbeddingDimension();
  const ragStore: VectorStore = { vectors: [], metadata: [] };
  const pendingRevectorizeItems: Array<{ text: string; metadata: VectorMetadata }> = [];
  let acceptedVectorCount = 0;
  let mismatchedVectorCount = 0;
  let missingVectorCount = 0;

  const discoveredNPCs: NPC[] = (bms.npcs || []).map((npc, idx) => {
    const npcId = npc.id || `bms-npc-${idx}`;
    const npcStatsSummary =
      npc.stats && Object.keys(npc.stats).length > 0
        ? Object.entries(npc.stats)
            .map(([k, v]) => `${k}: ${v?.description || ''}`)
            .join('; ')
        : '';

    const descriptionParts = [
      npc.personality ? `Tính cách: ${npc.personality}` : '',
      npc.status ? `Trạng thái: ${npc.status}` : '',
      npc.lastInteractionSummary ? `Tương tác gần nhất: ${npc.lastInteractionSummary}` : '',
      npcStatsSummary ? `Chi tiết: ${npcStatsSummary}` : '',
    ].filter(Boolean);

    const mappedNpc: NPC = {
      id: npcId,
      name: npc.name || `NPC ${idx + 1}`,
      gender: normalizeNpcGender(npc.gender),
      race: 'Nhân Tộc',
      description: descriptionParts.join('\n') || 'Nhân vật từ save BMS-TG.',
      personality: npc.personality || '',
      personalityTraits: npc.personality ? [npc.personality] : [],
      affinity: npc.isProtected ? 40 : 0,
      relationshipToPlayer: npc.relationship || 'Chưa rõ',
      relationships: npc.relationship
        ? [{ targetId: 'player', targetName: playerName, type: npc.relationship }]
        : [],
      status: npc.status || 'Bình thường',
      realm: worldConfig.canhGioiKhoiDau,
      isEssential: Boolean(npc.isProtected),
      history: npc.lastInteractionSummary ? [npc.lastInteractionSummary] : [],
    };

    const npcEmbeddingText = `Nhân vật (npc): ${mappedNpc.name} (ID: ${npcId}). Mô tả: ${mappedNpc.description}. Mối quan hệ: ${mappedNpc.relationshipToPlayer}.`;
    if (Array.isArray(npc.embedding) && npc.embedding.length > 0) {
      if (npc.embedding.length === expectedDim) {
        ragStore.vectors.push(npc.embedding);
        ragStore.metadata.push({
          entityId: npcId,
          entityType: 'npc',
          text: npcEmbeddingText,
        });
        acceptedVectorCount++;
      } else {
        mismatchedVectorCount++;
        pendingRevectorizeItems.push({
          text: npcEmbeddingText,
          metadata: { entityId: npcId, entityType: 'npc', text: npcEmbeddingText },
        });
      }
    }

    return mappedNpc;
  });

  // 5. Map KnowledgeGraph (Lore Map)
  const discoveredLocations: GameLocation[] = [];
  const lorebook: LorebookEntry[] = [];

  if (bms.knowledgeGraph && Array.isArray(bms.knowledgeGraph.nodes)) {
    bms.knowledgeGraph.nodes.forEach((node, idx) => {
      const label = node.label || node.name || node.id || `Thực thể ${idx + 1}`;
      const nodeType = String(node.type || '').toUpperCase();
      const nodeDesc = node.description || '';

      if (nodeType === 'PLACE') {
        if (!discoveredLocations.some((l) => l.name.toLowerCase() === label.toLowerCase())) {
          discoveredLocations.push({
            id: node.id || `bms-loc-${idx}`,
            name: label,
            description: nodeDesc || `Địa điểm được ghi nhận trong đồ thị tri thức BMS-TG.`,
            visited: true,
            isSafeZone: true,
            locationType: GameTemplates.LocationType.DEFAULT,
          });
        }
      } else if (nodeType === 'CONCEPT' || nodeType === 'EVENT' || nodeType === 'ITEM') {
        worldLore.push({
          id: `bms-kg-${idx}-${Date.now()}`,
          title: `[${nodeType}] ${label}`,
          content: nodeDesc || label,
        });
        lorebook.push({
          id: `bms-lb-${idx}-${Date.now()}`,
          keywords: [label],
          content: nodeDesc || `${nodeType}: ${label}`,
          isActive: true,
        });
      } else if (nodeType === 'PERSON') {
        const existingNpc = discoveredNPCs.find(
          (n) => n.name.toLowerCase() === label.toLowerCase()
        );
        if (existingNpc && nodeDesc && !existingNpc.description.includes(nodeDesc)) {
          existingNpc.description = `${existingNpc.description}\n${nodeDesc}`.trim();
        }
      }
    });

    if (Array.isArray(bms.knowledgeGraph.edges) && bms.knowledgeGraph.edges.length > 0) {
      const edgeSummary = bms.knowledgeGraph.edges
        .slice(0, 60)
        .map((e) => `${e.source || '?'} -[${e.relation || e.label || 'liên quan'}]-> ${e.target || '?'}`)
        .join('\n');
      if (edgeSummary) {
        worldLore.push({
          id: `bms-kg-edges-${Date.now()}`,
          title: 'Quan Hệ Đồ Thị Tri Thức (BMS-TG)',
          content: edgeSummary,
        });
      }
    }
  }

  // 6. Map chronicleHistory -> ragHistoryLog & RAG VectorStore (with Step 5 dimension check)
  const ragHistoryLog: NonNullable<KnowledgeBase['ragHistoryLog']> = [];

  (bms.chronicleHistory || []).forEach((entry, idx) => {
    const turn = typeof entry.turnNumber === 'number' ? entry.turnNumber : idx + 1;
    const textForRag = entry.richSummary || entry.summary || '';
    const rawVec = entry.richEmbedding || entry.rawEmbedding || entry.embedding;

    ragHistoryLog.push({
      turn,
      timestamp: entry.isoTimestamp || entry.timestamp || new Date().toISOString(),
      content: textForRag,
      type: 'flash_agent',
      summary: entry.summary,
      richSummary: entry.richSummary,
      embeddingDim: Array.isArray(rawVec) ? rawVec.length : undefined,
    });

    if (textForRag.trim()) {
      const meta: VectorMetadata = {
        entityId: `bms-chronicle-${turn}-${idx}`,
        entityType: 'turn',
        turn,
        text: `[Lượt ${turn}] ${textForRag}`,
      };

      if (Array.isArray(rawVec) && rawVec.length > 0) {
        if (rawVec.length === expectedDim) {
          ragStore.vectors.push(rawVec);
          ragStore.metadata.push(meta);
          acceptedVectorCount++;
        } else {
          mismatchedVectorCount++;
          pendingRevectorizeItems.push({ text: meta.text, metadata: meta });
        }
      } else {
        missingVectorCount++;
        pendingRevectorizeItems.push({ text: meta.text, metadata: meta });
      }
    }
  });

  // Fallback: If chronicleHistory was empty or didn't cover turns, prepare text chunks from history turns for optional re-vectorization
  if ((bms.chronicleHistory || []).length === 0 && history.length > 0) {
    history.forEach((turn, idx) => {
      const turnNum = idx + 1;
      const chunkText = `[Lượt ${turnNum}] ${turn.playerAction ? `Hành động: ${turn.playerAction}. ` : ''}${turn.storyText || ''}`.trim();
      if (chunkText) {
        missingVectorCount++;
        pendingRevectorizeItems.push({
          text: chunkText.slice(0, 1200),
          metadata: {
            entityId: `bms-turn-${turnNum}`,
            entityType: 'turn',
            turn: turnNum,
            text: chunkText.slice(0, 1200),
          },
        });
      }
    });
  }

  // 7. Build pagination & summaries
  const pageSummaries: Record<number, string> = {};
  if (bms.plotChronicle && bms.plotChronicle.trim()) {
    pageSummaries[1] = bms.plotChronicle.trim();
  }

  const currentPageHistory: number[] = [];
  const totalPages = Math.max(1, Math.ceil(Math.max(1, totalTurns) / TURNS_PER_PAGE));
  for (let p = 0; p < totalPages; p++) {
    currentPageHistory.push(p * TURNS_PER_PAGE + 1);
  }

  // 8. Build recent turn context (currentTurnLog) from last 5 turns
  const currentTurnLog: AiContextEntry[] = [];
  history.slice(-5).forEach((turn) => {
    if (turn.playerAction && turn.playerAction.trim()) {
      currentTurnLog.push({ role: 'user', text: turn.playerAction.trim() });
    }
    if (turn.storyText && turn.storyText.trim()) {
      currentTurnLog.push({ role: 'model', text: turn.storyText.trim() });
    }
  });

  // 9. Build turnHistory stubs matching turn count
  const turnHistory: TurnHistoryEntry[] = history.map((_, idx) => ({
    turnNumber: idx + 1,
    type: 'delta',
  }));

  // 10. Compute realm base stats
  const realmProgression = worldConfig.cultivationSystem.parsedMajors.map((m) => m.name);
  const minorProgression = worldConfig.cultivationSystem.parsedMinors;
  const generatedBaseStats: Record<string, RealmBaseStatDefinition> = {};
  realmProgression.forEach((realmName, index) => {
    generatedBaseStats[realmName] =
      DEFAULT_TIERED_STATS[Math.min(index, DEFAULT_TIERED_STATS.length - 1)];
  });

  const baseStats = calculateRealmBaseStats(
    worldConfig.canhGioiKhoiDau,
    realmProgression,
    generatedBaseStats,
    minorProgression
  );

  // 11. Assemble KnowledgeBase
  let kb: KnowledgeBase = {
    ...JSON.parse(JSON.stringify(INITIAL_KNOWLEDGE_BASE)),
    universeId: generateUniverseId(),
    worldConfig,
    Tutienhiep: worldConfig.Tutienhiep ?? 0,
    realmProgressionList: realmProgression,
    minorRealmProgressionList: minorProgression,
    currentRealmBaseStats: generatedBaseStats,
    worldRealmBase: worldConfig.canhGioiKhoiDau,
    playerStats: {
      ...DEFAULT_PLAYER_STATS,
      name: playerName,
      originalPlayerName: playerName,
      realm: worldConfig.canhGioiKhoiDau,
      ...baseStats,
      sinhLuc: baseStats.baseMaxSinhLuc,
      maxSinhLuc: baseStats.baseMaxSinhLuc,
      linhLuc: baseStats.baseMaxLinhLuc,
      maxLinhLuc: baseStats.baseMaxLinhLuc,
      sucTanCong: baseStats.baseSucTanCong,
      maxKinhNghiem: baseStats.baseMaxKinhNghiem,
      currency: worldConfig.startingCurrency ?? 100,
      turn: totalTurns,
      Tutienhiep: worldConfig.Tutienhiep ?? 0,
      activeStatusEffects,
      description: worldConfig.playerBackstory || undefined,
    },
    inventory,
    playerSkills,
    discoveredNPCs,
    discoveredLocations,
    currentLocationId: discoveredLocations[0]?.id,
    worldLore,
    lorebook,
    coreMemories,
    pageSummaries,
    currentPageHistory,
    lastSummarizedTurn: bms.plotChronicle ? totalTurns : 0,
    turnHistory,
    ragVectorStore: ragStore,
    ragHistoryLog,
    currentTurnLog,
    flashState: bms.structuredState
      ? {
          currentState: bms.structuredState,
          recentChanges: [],
          lastUpdateTurn: totalTurns,
        }
      : undefined,
    autoSaveSlotIds: Array(MAX_AUTO_SAVE_SLOTS).fill(null),
    manualSaveName: `[BMS-TG] ${playerName}`,
    isCustomInputAllowed: true,
    isNsfwSceneActive: false,
  };

  if (kb.discoveredLocations.length > 0) {
    try {
      kb = applyAutoLayout(kb);
    } catch (e) {
      console.warn('[BMS Import] applyAutoLayout skipped:', e);
    }
  }

  kb.playerStats = calculateEffectiveStats(kb.playerStats, kb.equippedItems, kb.inventory);

  const cleanFileBase = originalFilename
    ? originalFilename.replace(/\.json$/i, '')
    : `BMS-TG-${playerName}`;

  const saveData: Omit<SaveGameData, 'id' | 'timestamp'> & { name: string } = {
    name: `[BMS-TG] ${cleanFileBase}`,
    knowledgeBase: kb,
    gameMessages,
    appVersion: APP_VERSION,
  };

  return {
    saveData,
    summary: {
      sourceFormat: 'BMS-TG',
      characterName: playerName,
      genre: worldConfig.customGenreName || worldConfig.genre,
      turnCount: totalTurns,
      npcCount: discoveredNPCs.length,
      skillCount: playerSkills.length,
      statusEffectCount: activeStatusEffects.length,
      specialItemCount: inventory.length,
      knowledgeLoreCount: worldLore.length,
      locationCount: discoveredLocations.length,
      acceptedVectorCount,
      mismatchedVectorCount,
      missingVectorCount,
      expectedEmbeddingDim: expectedDim,
      pendingRevectorizeItems,
    },
  };
}

/**
 * Step 5 optional action: Re-vectorizes pending BMS-TG chronicle/NPC texts using the app's current embedding model.
 */
export async function revectorizeBmsItems(
  kb: KnowledgeBase,
  pendingItems: Array<{ text: string; metadata: VectorMetadata }>,
  onProgress?: (current: number, total: number) => void
): Promise<KnowledgeBase> {
  if (!pendingItems || pendingItems.length === 0) return kb;

  const updatedKb: KnowledgeBase = JSON.parse(JSON.stringify(kb));
  if (!updatedKb.ragVectorStore) {
    updatedKb.ragVectorStore = { vectors: [], metadata: [] };
  }

  const BATCH_SIZE = 8;
  for (let i = 0; i < pendingItems.length; i += BATCH_SIZE) {
    const batch = pendingItems.slice(i, i + BATCH_SIZE);
    const texts = batch.map((b) => b.text);
    const vectors = await generateEmbeddingsWithRetry(texts);
    vectors.forEach((vec, idx) => {
      if (Array.isArray(vec) && vec.length > 0) {
        updatedKb.ragVectorStore.vectors.push(vec);
        updatedKb.ragVectorStore.metadata.push(batch[idx].metadata);
      }
    });
    if (onProgress) {
      onProgress(Math.min(i + BATCH_SIZE, pendingItems.length), pendingItems.length);
    }
  }

  return updatedKb;
}
