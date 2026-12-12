import pako from 'pako';
import {
    GenreType,
    GENRE_VALUES_FOR_TYPE,
    MajorRealm,
    SillyTavernCardData,
    SillyTavernCardRole,
    SillyTavernCharacterBook,
    SillyTavernCharacterBookEntry,
    StartingLore,
    StartingNPC,
    WorldSettings,
} from '../types';
import { DEFAULT_WORLD_SETTINGS, VIETNAMESE } from '../constants';
import { callGeminiAPI, getApiSettings, getCurrentlyUsedApiKeyByCategory } from './apiService';
import { getModelChainForTask } from '../utils/modelFallback';
import { parseRealmString } from '../utils/realmParser';
import { ParsedAiResponse } from '../types';

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function decodeLatin1Bytes(bytes: Uint8Array): string {
    let out = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const slice = bytes.subarray(i, i + chunkSize);
        out += String.fromCharCode(...slice);
    }
    return out;
}

function decodeBase64ToUtf8(base64Input: string): string {
    const cleanB64 = base64Input.replace(/\s+/g, '');
    const binaryStr = atob(cleanB64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/**
 * Trích xuất JSON nhúng bên trong file ảnh PNG của SillyTavern (hỗ trợ tEXt, zTXt, iTXt với key 'ccv3' và 'chara').
 */
export function extractSillyTavernJsonFromPngBuffer(buffer: ArrayBuffer): any {
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 8) {
        throw new Error('File PNG quá nhỏ hoặc bị hỏng.');
    }
    for (let i = 0; i < 8; i++) {
        if (bytes[i] !== PNG_SIGNATURE[i]) {
            throw new Error('File được chọn không phải ảnh PNG hợp lệ.');
        }
    }

    const view = new DataView(buffer);
    const chunksFound: Record<string, string> = {};
    let offset = 8;

    while (offset + 12 <= bytes.length) {
        const length = view.getUint32(offset, false);
        const type = String.fromCharCode(
            bytes[offset + 4],
            bytes[offset + 5],
            bytes[offset + 6],
            bytes[offset + 7]
        );
        const dataStart = offset + 8;
        const dataEnd = dataStart + length;
        if (dataEnd + 4 > bytes.length) break;

        if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
            const chunkBytes = bytes.subarray(dataStart, dataEnd);
            const nullIdx = chunkBytes.indexOf(0);
            if (nullIdx > 0) {
                const keyword = decodeLatin1Bytes(chunkBytes.subarray(0, nullIdx)).trim().toLowerCase();
                if (keyword === 'chara' || keyword === 'ccv3') {
                    try {
                        let decodedJsonStr = '';
                        if (type === 'tEXt') {
                            const rawBase64 = decodeLatin1Bytes(chunkBytes.subarray(nullIdx + 1));
                            decodedJsonStr = decodeBase64ToUtf8(rawBase64);
                        } else if (type === 'zTXt') {
                            // keyword \0 compressionMethod(1) compressedBytes
                            const compressionMethod = chunkBytes[nullIdx + 1];
                            if (compressionMethod === 0) {
                                const inflated = pako.inflate(chunkBytes.subarray(nullIdx + 2));
                                const rawBase64 = decodeLatin1Bytes(inflated);
                                decodedJsonStr = decodeBase64ToUtf8(rawBase64);
                            }
                        } else if (type === 'iTXt') {
                            // keyword \0 compFlag(1) compMethod(1) lang\0 transKey\0 text
                            const compFlag = chunkBytes[nullIdx + 1];
                            const compMethod = chunkBytes[nullIdx + 2];
                            let pos = nullIdx + 3;
                            const langEnd = chunkBytes.indexOf(0, pos);
                            pos = langEnd !== -1 ? langEnd + 1 : pos;
                            const transEnd = chunkBytes.indexOf(0, pos);
                            pos = transEnd !== -1 ? transEnd + 1 : pos;
                            let textBytes = chunkBytes.subarray(pos);
                            if (compFlag === 1 && compMethod === 0) {
                                textBytes = pako.inflate(textBytes);
                            }
                            const rawText = new TextDecoder('utf-8', { fatal: false }).decode(textBytes).trim();
                            if (rawText.startsWith('{')) {
                                decodedJsonStr = rawText;
                            } else {
                                decodedJsonStr = decodeBase64ToUtf8(rawText);
                            }
                        }
                        if (decodedJsonStr) {
                            chunksFound[keyword] = decodedJsonStr;
                        }
                    } catch (e) {
                        console.warn(`[SillyTavernParser] Không giải mã được chunk ${type} (${keyword}):`, e);
                    }
                }
            }
        }

        offset = dataEnd + 4;
        if (type === 'IEND') break;
    }

    const rawJson = chunksFound['ccv3'] || chunksFound['chara'];
    if (!rawJson) {
        throw new Error(
            'Ảnh PNG này không chứa dữ liệu nhân vật SillyTavern (không tìm thấy chunk "chara" hoặc "ccv3"). Nếu ảnh đã bị nén qua mạng xã hội, hãy dùng ảnh PNG gốc hoặc file .json xuất từ SillyTavern.'
        );
    }

    return JSON.parse(rawJson);
}

/**
 * Kiểm tra xem một object JSON bất kỳ có phải SillyTavern Character Card (V1 / V2 / V3) hay không.
 */
export function isSillyTavernCardJson(parsed: any): boolean {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;

    if (
        (parsed.spec === 'chara_card_v2' || parsed.spec === 'chara_card_v3') &&
        parsed.data &&
        typeof parsed.data === 'object' &&
        typeof parsed.data.name === 'string'
    ) {
        return true;
    }

    // V1 flat card format
    const hasName = typeof parsed.name === 'string' && parsed.name.trim().length > 0;
    const hasCharacterFields =
        typeof parsed.first_mes === 'string' ||
        typeof parsed.mes_example === 'string' ||
        typeof parsed.personality === 'string' ||
        typeof parsed.scenario === 'string';

    // Tránh nhầm với Save/Preset của hệ thống hoặc BMS-TG
    const isNotOtherAppFormat =
        !('knowledgeBase' in parsed) &&
        !('worldContext' in parsed) &&
        !('history' in parsed) &&
        !('theme' in parsed && 'playerName' in parsed);

    return hasName && hasCharacterFields && isNotOtherAppFormat;
}

function normalizeCharacterBook(rawBook: any): SillyTavernCharacterBook | undefined {
    if (!rawBook || typeof rawBook !== 'object') return undefined;

    let rawEntries: any[] = [];
    if (Array.isArray(rawBook.entries)) {
        rawEntries = rawBook.entries;
    } else if (rawBook.entries && typeof rawBook.entries === 'object') {
        rawEntries = Object.values(rawBook.entries);
    }

    const entries: SillyTavernCharacterBookEntry[] = rawEntries
        .filter((e) => e && typeof e === 'object' && typeof e.content === 'string' && e.content.trim().length > 0)
        .map((e, idx) => ({
            keys: Array.isArray(e.keys)
                ? e.keys.map((k: any) => String(k).trim()).filter(Boolean)
                : Array.isArray(e.key)
                    ? e.key.map((k: any) => String(k).trim()).filter(Boolean)
                    : [],
            secondaryKeys: Array.isArray(e.secondary_keys)
                ? e.secondary_keys.map((k: any) => String(k).trim()).filter(Boolean)
                : undefined,
            content: String(e.content || '').trim(),
            comment: typeof e.comment === 'string' ? e.comment.trim() : undefined,
            name: typeof e.name === 'string' ? e.name.trim() : undefined,
            enabled: e.enabled !== false && e.disable !== true,
            constant: !!e.constant,
            insertionOrder: typeof e.insertion_order === 'number' ? e.insertion_order : idx,
        }))
        .sort((a, b) => (a.insertionOrder ?? 0) - (b.insertionOrder ?? 0));

    if (entries.length === 0) return undefined;

    return {
        name: typeof rawBook.name === 'string' ? rawBook.name.trim() : undefined,
        description: typeof rawBook.description === 'string' ? rawBook.description.trim() : undefined,
        entries,
    };
}

/**
 * Chuẩn hóa JSON thô từ SillyTavern V1 / V2 / V3 thành cấu trúc SillyTavernCardData thống nhất.
 */
export function parseSillyTavernCardJson(
    rawJson: any,
    avatarDataUrl?: string,
    sourceFileName?: string
): SillyTavernCardData {
    if (!isSillyTavernCardJson(rawJson)) {
        throw new Error('Dữ liệu JSON không đúng chuẩn Character Card của SillyTavern (V1/V2/V3).');
    }

    let specVersion: 'v1' | 'v2' | 'v3' = 'v1';
    let src: any = rawJson;

    if (rawJson.spec === 'chara_card_v3' && rawJson.data) {
        specVersion = 'v3';
        src = rawJson.data;
    } else if (rawJson.spec === 'chara_card_v2' && rawJson.data) {
        specVersion = 'v2';
        src = rawJson.data;
    }

    const alternateGreetings = Array.isArray(src.alternate_greetings)
        ? src.alternate_greetings.map((g: any) => String(g || '').trim()).filter(Boolean)
        : [];

    const tags = Array.isArray(src.tags)
        ? src.tags.map((t: any) => String(t || '').trim()).filter(Boolean)
        : [];

    const rawExplicitCurrency = String(
        src.currency_name || src.currencyName || rawJson.currency_name || rawJson.currencyName || ''
    ).trim();

    return {
        specVersion,
        name: String(src.name || rawJson.name || 'Nhân vật SillyTavern').trim(),
        description: String(src.description || rawJson.description || '').trim(),
        personality: String(src.personality || rawJson.personality || '').trim(),
        scenario: String(src.scenario || rawJson.scenario || '').trim(),
        firstMes: String(src.first_mes || rawJson.first_mes || '').trim(),
        mesExample: String(src.mes_example || rawJson.mes_example || '').trim(),
        alternateGreetings,
        systemPrompt: String(src.system_prompt || '').trim(),
        postHistoryInstructions: String(src.post_history_instructions || '').trim(),
        creatorNotes: String(src.creator_notes || src.creatorcomment || '').trim(),
        tags,
        creator: String(src.creator || '').trim(),
        characterVersion: String(src.character_version || '').trim(),
        characterBook: normalizeCharacterBook(src.character_book || rawJson.character_book),
        avatarDataUrl,
        sourceFileName,
        inferredCurrencyName: rawExplicitCurrency || undefined,
    };
}

/**
 * Thu gọn ảnh PNG thành ảnh chân dung nhẹ (tối đa 512x680) để lưu mượt vào IndexedDB và Avatar.
 */
export async function optimizeCardAvatarDataUrl(file: File): Promise<string> {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh PNG.'));
        reader.readAsDataURL(file);
    });

    if (typeof document === 'undefined') return rawDataUrl;

    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error('Không thể nạp ảnh vào canvas.'));
            image.src = rawDataUrl;
        });

        const maxW = 512;
        const maxH = 680;
        let targetW = img.width;
        let targetH = img.height;

        if (targetW > maxW || targetH > maxH) {
            const ratio = Math.min(maxW / targetW, maxH / targetH);
            targetW = Math.max(1, Math.round(targetW * ratio));
            targetH = Math.max(1, Math.round(targetH * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return rawDataUrl;

        ctx.drawImage(img, 0, 0, targetW, targetH);
        const webpUrl = canvas.toDataURL('image/webp', 0.88);
        if (webpUrl && webpUrl.startsWith('data:image/webp') && webpUrl.length < rawDataUrl.length) {
            return webpUrl;
        }
        const jpegUrl = canvas.toDataURL('image/jpeg', 0.88);
        return jpegUrl.length < rawDataUrl.length ? jpegUrl : rawDataUrl;
    } catch {
        return rawDataUrl;
    }
}

/**
 * Đọc file .png hoặc .json của SillyTavern và trả về SillyTavernCardData hoàn chỉnh.
 */
export async function parseSillyTavernCardFile(file: File): Promise<SillyTavernCardData> {
    const lowerName = (file.name || '').toLowerCase();
    const isPng = file.type === 'image/png' || lowerName.endsWith('.png');
    const isJson = file.type === 'application/json' || lowerName.endsWith('.json');

    if (isPng) {
        const buffer = await file.arrayBuffer();
        const rawJson = extractSillyTavernJsonFromPngBuffer(buffer);
        const avatarDataUrl = await optimizeCardAvatarDataUrl(file);
        return parseSillyTavernCardJson(rawJson, avatarDataUrl, file.name);
    }

    if (isJson) {
        const text = await file.text();
        const rawJson = JSON.parse(text);
        return parseSillyTavernCardJson(rawJson, undefined, file.name);
    }

    throw new Error('Định dạng không hỗ trợ. Vui lòng chọn ảnh .png hoặc file .json của SillyTavern.');
}

/**
 * Thay thế macro chuẩn SillyTavern ({{char}}, {{user}}, <BOT>, <USER>).
 */
export function replaceSillyTavernMacros(text: string, charName: string, userName: string): string {
    if (!text) return '';
    const safeChar = (charName || 'Nhân vật').trim();
    const safeUser = (userName || 'Bạn').trim();
    return text
        .replace(/\{\{\s*char\s*\}\}/gi, safeChar)
        .replace(/<\s*bot\s*>/gi, safeChar)
        .replace(/\{\{\s*user\s*\}\}/gi, safeUser)
        .replace(/<\s*user\s*>/gi, safeUser);
}

/**
 * Kiểm tra xem nội dung Card có chủ yếu là tiếng Anh / không có dấu tiếng Việt hay không.
 */
export function isCardLikelyEnglish(card: SillyTavernCardData): boolean {
    const sample = `${card.description}\n${card.personality}\n${card.scenario}\n${card.firstMes}`.slice(0, 1500);
    if (!sample.trim()) return false;
    const vietnameseCharMatches = sample.match(
        /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/gi
    );
    const vnRatio = (vietnameseCharMatches?.length || 0) / Math.max(sample.length, 1);
    return vnRatio < 0.015;
}

export interface ApiCallDisclosure {
    sourceLabel: string;
    keyOrderLabel: string;
    modelLabel: string;
}

export function getSillyTavernApiDisclosure(category: 'economy' | 'main' = 'economy'): ApiCallDisclosure {
    const settings = getApiSettings();
    const sourceLabel =
        settings.apiKeySource === 'system'
            ? 'Key Hệ Thống'
            : settings.apiKeySource === 'proxy'
                ? 'Proxy API'
                : 'Key Cá Nhân';

    let keyOrderLabel = sourceLabel;
    if (settings.apiKeySource === 'user') {
        const activeKey = getCurrentlyUsedApiKeyByCategory(category) || '';
        const keys = (settings.userApiKeys || []).filter((k) => k && k.trim() !== '');
        const idx = keys.indexOf(activeKey);
        keyOrderLabel = idx !== -1 ? `API Key #${idx + 1}` : 'Key Cá Nhân';
    }
    const chain = getModelChainForTask(category, settings);
    const modelLabel = chain[0] || category;
    return { sourceLabel, keyOrderLabel, modelLabel };
}

function extractJsonObjectFromAiText(rawText: string): any {
    const cleaned = (rawText || '')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
    try {
        return JSON.parse(cleaned);
    } catch {
        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace > firstBrace) {
            return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        }
        throw new Error('AI không trả về dữ liệu JSON hợp lệ khi dịch Card.');
    }
}

/**
 * Dịch & bản địa hóa toàn bộ SillyTavern Card sang tiếng Việt mượt mà bằng danh sách model động.
 */
export async function translateSillyTavernCardToVietnamese(
    card: SillyTavernCardData,
    onProgress?: (msg: string) => void
): Promise<{ translatedCard: SillyTavernCardData; modelUsed: string; elapsedSeconds: number }> {
    const startTime = Date.now();
    const disclosure = getSillyTavernApiDisclosure('economy');
    const purpose = `Dịch & bản địa hóa Card SillyTavern "${card.name}" sang tiếng Việt`;

    onProgress?.(
        `[${disclosure.sourceLabel} | ${disclosure.keyOrderLabel} | ${disclosure.modelLabel}] Đang dịch Card "${card.name}" sang tiếng Việt...`
    );

    const loreEntriesToTranslate = (card.characterBook?.entries || []).slice(0, 30).map((entry, idx) => ({
        index: idx,
        title: entry.comment || entry.name || entry.keys.join(', ') || `Tri thức #${idx + 1}`,
        keys: entry.keys,
        content: entry.content.slice(0, 2000),
    }));

    const greetingsToTranslate = card.alternateGreetings.slice(0, 6);

    const prompt = `<sillytavern_card_localization>
<nhiem_vu_+sillytavern_card_localization>
================
Bạn là dịch giả tiểu thuyết nhập vai chuyên nghiệp (Anh/Nhật/Hàn/Trung -> Tiếng Việt hiện đại tự nhiên, giàu cảm xúc, giữ nguyên tinh thần văn phong gốc).
Hãy dịch và bản địa hóa Character Card SillyTavern dưới đây sang tiếng Việt chuẩn xác, đồng thời giữ NGUYÊN các biến {{char}} và {{user}} (nếu có) trong văn bản.
================
</nhiem_vu_+sillytavern_card_localization>

<du_lieu_card_goc_+sillytavern_card_localization>
================
${JSON.stringify(
    {
        name: card.name,
        description: card.description.slice(0, 6000),
        personality: card.personality.slice(0, 3000),
        scenario: card.scenario.slice(0, 3500),
        firstMes: card.firstMes.slice(0, 5000),
        alternateGreetings: greetingsToTranslate.map((g) => g.slice(0, 3000)),
        systemPrompt: card.systemPrompt.slice(0, 1500),
        tags: card.tags.slice(0, 15),
        loreEntries: loreEntriesToTranslate,
    },
    null,
    2
)}
================
</du_lieu_card_goc_+sillytavern_card_localization>

<yeu_cau_dau_ra_+sillytavern_card_localization>
================
Chỉ trả về DUY NHẤT một JSON object hợp lệ (không bọc markdown) với đúng cấu trúc sau:
{
  "name": "Tên nhân vật (giữ tên riêng quốc tế hoặc Việt hóa tự nhiên nếu là tiên hiệp/kiếm hiệp)",
  "inferredGender": "Nam" | "Nữ" | "Khác",
  "inferredTheme": "Chủ đề thế giới ngắn gọn bằng tiếng Việt (VD: Học đường hiện đại, Dị giới ma pháp, Khoa huyễn tương lai, Cổ đại cung đình...)",
  "inferredGenre": "Một trong các giá trị: ${GENRE_VALUES_FOR_TYPE.join(' | ')}",
  "inferredCurrencyName": "Tên đơn vị tiền tệ rõ ràng nếu được nhắc trực tiếp trong card (VD: Đô la, Yên, Vàng, Bạc, Linh Thạch, Credit...). Nếu không có tên tiền tệ rõ ràng thì BẮT BUỘC trả về chuỗi rỗng \"\"",
  "description": "Mô tả nhân vật đã dịch sang tiếng Việt",
  "personality": "Tính cách nhân vật đã dịch sang tiếng Việt",
  "scenario": "Bối cảnh/tình huống đã dịch sang tiếng Việt",
  "firstMes": "Lời mở đầu đầu tiên đã dịch mượt mà, giữ nguyên {{char}} và {{user}} nếu có",
  "alternateGreetings": ["Lời chào thay thế đã dịch tương ứng..."],
  "systemPrompt": "Ghi chú phong cách/chỉ dẫn đã dịch (hoặc rỗng nếu gốc rỗng)",
  "tags": ["Nhãn thể loại tiếng Việt ngắn gọn"],
  "loreEntries": [
    { "index": 0, "title": "Tiêu đề ngắn gọn tiếng Việt", "content": "Nội dung tri thức đã dịch tiếng Việt" }
  ]
}
================
</yeu_cau_dau_ra_+sillytavern_card_localization>
</sillytavern_card_localization>`;

    const result = await callGeminiAPI(
        prompt,
        undefined,
        'economy',
        undefined,
        'Bạn là bộ máy dịch thuật JSON chính xác. Chỉ xuất ra JSON thuần hợp lệ.',
        false,
        'application/json',
        undefined,
        undefined,
        purpose,
        undefined,
        false
    );

    const parsed = extractJsonObjectFromAiText(result.text);
    const elapsedSeconds = Number(((Date.now() - startTime) / 1000).toFixed(1));

    console.log(
        `[API CALL INFO] Nguồn: ${disclosure.sourceLabel} | ${disclosure.keyOrderLabel} : ${result.modelUsed || disclosure.modelLabel} : ${elapsedSeconds}s : ${purpose} : services/sillyTavernCardService.ts`
    );

    const translatedLoreEntries: SillyTavernCharacterBookEntry[] | undefined = card.characterBook
        ? card.characterBook.entries.map((orig, idx) => {
              const found = Array.isArray(parsed.loreEntries)
                  ? parsed.loreEntries.find((le: any) => le && Number(le.index) === idx)
                  : undefined;
              return {
                  ...orig,
                  name: found?.title ? String(found.title) : orig.name,
                  comment: found?.title ? String(found.title) : orig.comment,
                  content: found?.content ? String(found.content) : orig.content,
              };
          })
        : undefined;

    const validGender: 'Nam' | 'Nữ' | 'Khác' =
        parsed.inferredGender === 'Nam' || parsed.inferredGender === 'Nữ' || parsed.inferredGender === 'Khác'
            ? parsed.inferredGender
            : 'Nữ';

    const validGenre: GenreType = GENRE_VALUES_FOR_TYPE.includes(parsed.inferredGenre)
        ? parsed.inferredGenre
        : 'Khác (Tự định nghĩa)';

    const rawParsedCurrency = typeof parsed.inferredCurrencyName === 'string' ? parsed.inferredCurrencyName.trim() : '';
    const invalidCurrencyTokens = new Set(['', 'none', 'n/a', 'null', 'undefined', 'unknown', 'không rõ', 'không có', 'chưa rõ', 'tiền', 'money', 'currency']);
    const validCurrencyName = invalidCurrencyTokens.has(rawParsedCurrency.toLowerCase()) ? undefined : rawParsedCurrency;

    const translatedCard: SillyTavernCardData = {
        ...card,
        name: String(parsed.name || card.name).trim(),
        description: String(parsed.description || card.description).trim(),
        personality: String(parsed.personality || card.personality).trim(),
        scenario: String(parsed.scenario || card.scenario).trim(),
        firstMes: String(parsed.firstMes || card.firstMes).trim(),
        alternateGreetings: Array.isArray(parsed.alternateGreetings)
            ? parsed.alternateGreetings.map((g: any) => String(g || '').trim()).filter(Boolean)
            : card.alternateGreetings,
        systemPrompt: String(parsed.systemPrompt ?? card.systemPrompt).trim(),
        tags: Array.isArray(parsed.tags)
            ? parsed.tags.map((t: any) => String(t || '').trim()).filter(Boolean)
            : card.tags,
        characterBook: card.characterBook
            ? { ...card.characterBook, entries: translatedLoreEntries || card.characterBook.entries }
            : undefined,
        inferredGender: validGender,
        inferredGenre: validGenre,
        inferredTheme: typeof parsed.inferredTheme === 'string' ? parsed.inferredTheme.trim() : card.inferredTheme,
        inferredCurrencyName: validCurrencyName || card.inferredCurrencyName,
    };

    return {
        translatedCard,
        modelUsed: result.modelUsed || disclosure.modelLabel,
        elapsedSeconds,
    };
}

export interface SillyTavernCultivationConfig {
    majorRealmsRaw: string;
    minorRealmsRaw: string;
    parsedMajors?: MajorRealm[];
    parsedMinors?: string[];
    isReady?: boolean;
    startingRealm?: string;
}

export interface SillyTavernImportApplyOptions {
    role: SillyTavernCardRole;
    cardId?: string;
    selectedGreetingIndex: number;
    includeLorebook: boolean;
    useFirstMessageAsOpening: boolean;
    mcNameOverride?: string;
    mcGenderOverride?: 'Nam' | 'Nữ' | 'Khác';
    nsfwMode?: boolean;
    enableCultivation?: boolean;
    cultivationConfig?: SillyTavernCultivationConfig;
    baseSettings?: WorldSettings;
}

/**
 * Chuyển đổi SillyTavernCardData thành WorldSettings hoàn chỉnh của Phi Thăng Giả.
 */
export function buildWorldSettingsFromSillyTavernCard(
    card: SillyTavernCardData,
    options: SillyTavernImportApplyOptions
): { worldSettings: WorldSettings; playerAvatarData: string | null } {
    const base = options.baseSettings ? { ...options.baseSettings } : { ...DEFAULT_WORLD_SETTINGS };
    const isMcRole = options.role === 'mc';
    const mcName = isMcRole
        ? (options.mcNameOverride?.trim() || card.name)
        : (options.mcNameOverride?.trim() || base.playerName?.trim() || 'Lữ Khách');
    const mcGender: 'Nam' | 'Nữ' | 'Khác' = isMcRole
        ? (options.mcGenderOverride || card.inferredGender || base.playerGender || 'Nữ')
        : (options.mcGenderOverride || base.playerGender || 'Nam');

    const r = (txt: string) => replaceSillyTavernMacros(txt, card.name, mcName);

    const resolvedDescription = r(card.description);
    const resolvedPersonality = r(card.personality);
    const resolvedScenario = r(card.scenario);
    const resolvedSystemPrompt = r(card.systemPrompt);
    const resolvedCreatorNotes = r(card.creatorNotes);

    const allGreetings = [card.firstMes, ...(card.alternateGreetings || [])].filter(Boolean);
    const chosenGreetingRaw = allGreetings[options.selectedGreetingIndex] || allGreetings[0] || '';
    const resolvedGreeting = r(chosenGreetingRaw);

    const loreEntries: StartingLore[] = [];
    if (options.includeLorebook && card.characterBook?.entries?.length) {
        card.characterBook.entries
            .filter((e) => e.enabled)
            .forEach((entry, idx) => {
                const title =
                    entry.comment ||
                    entry.name ||
                    (entry.keys.length > 0 ? entry.keys.slice(0, 3).join(', ') : `Tri thức #${idx + 1}`);
                loreEntries.push({
                    title: r(title),
                    content: r(entry.content),
                });
            });
    }

    const enableCultivation = options.enableCultivation ?? false;
    const genre: GenreType = card.inferredGenre || (enableCultivation ? 'Tu Tiên (Mặc định)' : 'Khác (Tự định nghĩa)');
    const theme =
        card.inferredTheme ||
        (card.tags.length > 0 ? card.tags.slice(0, 3).join(', ') : `Thế giới của ${card.name}`);

    const scenarioCombined = [
        resolvedScenario || `Thế giới khởi nguồn xoay quanh ${card.name}.`,
        !isMcRole && resolvedDescription ? `\n[Hồ sơ bối cảnh nhân vật trọng tâm ${card.name}]:\n${resolvedDescription}` : '',
        resolvedSystemPrompt ? `\n[Chỉ dẫn không khí/hệ thống]: ${resolvedSystemPrompt}` : '',
        resolvedCreatorNotes ? `\n[Ghi chú tác giả Card]: ${resolvedCreatorNotes}` : '',
    ]
        .filter(Boolean)
        .join('\n')
        .trim();

    let resolvedCultivationSystem = base.cultivationSystem;
    let resolvedRaceCultivationSystems = base.raceCultivationSystems || [];
    let resolvedYeuThuRealmSystem = base.yeuThuRealmSystem || '';
    let resolvedStartingRealm = enableCultivation ? base.canhGioiKhoiDau : VIETNAMESE.mortalRealmName;

    if (enableCultivation && options.cultivationConfig) {
        const majorRaw =
            options.cultivationConfig.majorRealmsRaw?.trim() ||
            base.cultivationSystem?.majorRealmsRaw ||
            'Cảnh giới 1 - Cảnh giới 2 - Cảnh giới 3 - Cảnh giới 4 - Cảnh giới 5 - Cảnh giới 6 - Cảnh giới 7 - Cảnh giới 8 - Cảnh giới 9 - Cảnh giới 10';
        const minorRaw =
            options.cultivationConfig.minorRealmsRaw?.trim() ||
            base.cultivationSystem?.minorRealmsRaw ||
            'Tầng 1 - Tầng 2 - Tầng 3 - Tầng 4 - Tầng 5 - Tầng 6 - Tầng 7 - Tầng 8 - Tầng 9 - Tầng 10';
        const parsedMajorsList = parseRealmString(majorRaw);
        const parsedMinorsList = parseRealmString(minorRaw);
        const isCultReady = parsedMajorsList.length > 0 && parsedMinorsList.length > 0;

        resolvedCultivationSystem = {
            majorRealmsRaw: majorRaw,
            minorRealmsRaw: minorRaw,
            parsedMajors: parsedMajorsList.map((name) => ({
                name,
                levels: Math.max(1, parsedMinorsList.length),
            })),
            parsedMinors: parsedMinorsList,
            isReady: isCultReady,
        };

        if (majorRaw) {
            resolvedRaceCultivationSystems = [
                { id: 'human-default-' + Date.now(), raceName: 'Nhân Tộc', realmSystem: majorRaw },
                ...resolvedRaceCultivationSystems.filter((s) => s.raceName !== 'Nhân Tộc'),
            ];
            resolvedYeuThuRealmSystem = majorRaw;
        }

        const customStarting = options.cultivationConfig.startingRealm?.trim() || '';
        const lowestRealm =
            isCultReady
                ? `${parsedMajorsList[0]} ${parsedMinorsList[0]}`
                : parsedMajorsList[0] || base.canhGioiKhoiDau;
        resolvedStartingRealm =
            customStarting && customStarting !== VIETNAMESE.mortalRealmName
                ? customStarting
                : lowestRealm;
    }

    let startingNPCs: StartingNPC[] = [...(base.startingNPCs || [])];
    let playerAvatarUrl = base.playerAvatarUrl;
    let playerAvatarData: string | null = null;

    if (isMcRole) {
        if (card.avatarDataUrl) {
            playerAvatarData = card.avatarDataUrl;
            playerAvatarUrl = 'uploaded_via_file';
        }
    } else {
        const cardNpc: StartingNPC = {
            name: card.name,
            gender: card.inferredGender || 'Nữ',
            race: 'Nhân Tộc',
            personality: resolvedPersonality || 'Bí ẩn, có cá tính riêng',
            details: resolvedDescription || resolvedScenario || `Nhân vật từ Card SillyTavern "${card.name}".`,
            initialAffinity: 35,
            relationshipToPlayer: 'Nhân vật trọng tâm / Đồng hành ban đầu',
            realm: enableCultivation ? resolvedStartingRealm : VIETNAMESE.mortalRealmName,
            avatarUrl: card.avatarDataUrl,
        };
        // Tránh trùng tên nếu nạp lại
        startingNPCs = [
            cardNpc,
            ...startingNPCs.filter((n) => n.name.trim().toLowerCase() !== card.name.trim().toLowerCase()),
        ];
    }

    const rawCardCurrency = (card.inferredCurrencyName || '').trim();
    const vagueCurrencyValues = new Set([
        '', 'none', 'n/a', 'null', 'undefined', 'unknown',
        'không rõ', 'không có', 'chưa rõ', 'tiền', 'money', 'currency',
    ]);
    const resolvedCurrencyName = vagueCurrencyValues.has(rawCardCurrency.toLowerCase())
        ? 'đơn vị tiền tệ'
        : rawCardCurrency;

    const worldSettings: WorldSettings = {
        ...base,
        saveGameName: `${card.name} (SillyTavern)`,
        theme,
        genre,
        customGenreName: genre === 'Khác (Tự định nghĩa)' ? theme : base.customGenreName || '',
        currencyName: resolvedCurrencyName,
        settingDescription: scenarioCombined,
        writingStyle: resolvedSystemPrompt || base.writingStyle || DEFAULT_WORLD_SETTINGS.writingStyle,
        playerName: mcName,
        originalPlayerName: mcName,
        playerGender: mcGender,
        playerPersonality: isMcRole
            ? resolvedPersonality || base.playerPersonality || 'Linh hoạt, có chiều sâu'
            : base.playerPersonality || 'Bình tĩnh, quan sát tinh tế',
        playerBackstory: isMcRole
            ? resolvedDescription || resolvedScenario || base.playerBackstory || ''
            : resolvedScenario || base.playerBackstory || `Bước vào thế giới của ${card.name}.`,
        playerGoal: isMcRole
            ? base.playerGoal || 'Khám phá thế giới, phát triển câu chuyện và làm chủ vận mệnh.'
            : `Tương tác, đồng hành hoặc định đoạt mối quan hệ cùng ${card.name}.`,
        playerStartingTraits: isMcRole
            ? card.tags.slice(0, 6).join(', ') || resolvedPersonality.slice(0, 120)
            : base.playerStartingTraits || '',
        playerAvatarUrl,
        startingNPCs,
        startingLore: loreEntries.length > 0 ? loreEntries : base.startingLore || [],
        nsfwMode: options.nsfwMode ?? base.nsfwMode ?? false,
        isCultivationEnabled: enableCultivation,
        cultivationSystem: resolvedCultivationSystem,
        raceCultivationSystems: resolvedRaceCultivationSystems,
        yeuThuRealmSystem: resolvedYeuThuRealmSystem,
        canhGioiKhoiDau: resolvedStartingRealm,
        initialContext: resolvedGreeting || resolvedScenario || base.initialContext,
        openingNarrationOverride:
            options.useFirstMessageAsOpening && resolvedGreeting ? resolvedGreeting : undefined,
        useOpeningNarrationAsFirstTurn: Boolean(options.useFirstMessageAsOpening && resolvedGreeting),
        sillyTavernCardMeta: {
            cardId: options.cardId,
            cardName: card.name,
            role: options.role,
            specVersion: card.specVersion,
            creator: card.creator,
        },
    };

    return { worldSettings, playerAvatarData };
}

/**
 * Khi dùng First Message của Card làm lời kể mở đầu Lượt 1, gọi AI nhẹ để sinh 3-4 lựa chọn
 * hành động đầu tiên và trích xuất thực thể/địa điểm khởi đầu khớp với bối cảnh mở màn.
 */
export async function generateChoicesAndTagsFromOpeningNarration(
    worldConfig: WorldSettings,
    openingNarration: string,
    parseResponseFn: (raw: string) => ParsedAiResponse
): Promise<{ choices: { text: string }[]; tags: string[]; systemMessage?: string }> {
    const startTime = Date.now();
    const disclosure = getSillyTavernApiDisclosure('main');
    const purpose = `Sinh lựa chọn & thực thể mở đầu từ First Message (${worldConfig.sillyTavernCardMeta?.cardName || worldConfig.playerName})`;

    const npcNames = (worldConfig.startingNPCs || []).map((n) => n.name).join(', ') || 'Không có';
    const prompt = `<khoi_tao_lua_chon_tu_first_message>
<boi_canh_+khoi_tao_lua_chon_tu_first_message>
================
- Nhân vật chính (MC): ${worldConfig.playerName} (${worldConfig.playerGender})
- Thế giới / Chủ đề: ${worldConfig.theme}
- Bối cảnh: ${worldConfig.settingDescription}
- NPC sẵn có: ${npcNames}
- Hệ thống cảnh giới: ${worldConfig.isCultivationEnabled ? worldConfig.canhGioiKhoiDau : 'Người Thường (Không tu luyện)'}
================
</boi_canh_+khoi_tao_lua_chon_tu_first_message>

<loi_ke_mo_dau_tu_card_+khoi_tao_lua_chon_tu_first_message>
================
${openingNarration}
================
</loi_ke_mo_dau_tu_card_+khoi_tao_lua_chon_tu_first_message>

<nhiem_vu_+khoi_tao_lua_chon_tu_first_message>
================
Lời kể mở đầu ở trên đã được cố định làm cảnh mở màn Lượt 1.
Bạn KHÔNG cần viết lại lời kể truyện. Hãy xuất ra:
1. Thẻ <update_data> chứa tag địa điểm hiện tại [LOCATION_DISCOVERED: name="..." description="..."] phù hợp với đoạn mở đầu (và tag [NPC] nếu có nhân vật mới xuất hiện chưa nằm trong danh sách NPC sẵn có).
2. Thẻ <choice> chứa 3-4 lựa chọn hành động đầu tiên tự nhiên, hấp dẫn bằng tiếng Việt cho người chơi phản hồi ngay trước tình huống mở đầu trên theo đúng định dạng:
<choice>
[CHOICE: "Nội dung lựa chọn 1"]
[CHOICE: "Nội dung lựa chọn 2"]
[CHOICE: "Nội dung lựa chọn 3"]
</choice>
================
</nhiem_vu_+khoi_tao_lua_chon_tu_first_message>
</khoi_tao_lua_chon_tu_first_message>`;

    try {
        const result = await callGeminiAPI(
            prompt,
            undefined,
            'main',
            undefined,
            'Bạn là trợ lý điều phối lựa chọn nhập vai. Hãy trả về đúng thẻ <update_data> và <choice>.',
            false,
            'text/plain',
            undefined,
            undefined,
            purpose,
            undefined,
            false
        );

        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        console.log(
            `[API CALL INFO] Nguồn: ${disclosure.sourceLabel} | ${disclosure.keyOrderLabel} : ${result.modelUsed || disclosure.modelLabel} : ${elapsed}s : ${purpose} : services/sillyTavernCardService.ts`
        );

        const parsed = parseResponseFn(result.text || '');
        const choices =
            parsed.choices && parsed.choices.length > 0
                ? parsed.choices
                : [
                      { text: 'Quan sát kỹ tình hình xung quanh và phản hồi tự nhiên.' },
                      { text: 'Bắt chuyện trực tiếp để thăm dò thái độ đối phương.' },
                      { text: 'Giữ khoảng cách an toàn và đánh giá hoàn cảnh.' },
                  ];

        return {
            choices,
            tags: parsed.tags || [],
            systemMessage: parsed.systemMessage,
        };
    } catch (err) {
        console.warn('[SillyTavernOpening] Fallback choices do lỗi gọi AI sinh lựa chọn:', err);
        return {
            choices: [
                { text: 'Quan sát xung quanh và đáp lại tình huống trước mắt.' },
                { text: 'Lên tiếng bắt chuyện để tìm hiểu thêm bối cảnh.' },
                { text: 'Cẩn trọng thăm dò và giữ thế chủ động.' },
            ],
            tags: [],
        };
    }
}
