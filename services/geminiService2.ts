import { KnowledgeBase, EconomicZoneStub } from '../types';
import { generateEcoZoneJsonPrompt } from '../prompts/generateEcoZoneJsonPrompt';
import { EcoZoneGeneratedData, extractJsonFromAiResponse } from './economy/EcoZoneJsonService';
import { callGeminiAPI } from './apiService';
import {
    resolveHardMcPersonality,
    buildHardMcPersonalityPromptBlock
} from '../prompts/mcPersonalityRules';
import {
    buildHardNpcPersonalityPromptBlock,
    buildNpcHeimdallSummaryLine
} from '../prompts/npcPersonalityRules';

/**
 * Gọi Gemini API sử dụng cấu trúc Prompt JSON để lấy thông tin chi tiết khu vực kinh tế.
 */
export const generateEcoZoneJsonData = async (
    knowledgeBase: KnowledgeBase,
    zoneStub: EconomicZoneStub,
    onPromptLog?: (p: string) => void
): Promise<{ response: EcoZoneGeneratedData; rawText: string }> => {
    const prompt = generateEcoZoneJsonPrompt(knowledgeBase, zoneStub);
    
    const systemInstruction = "Bạn là hệ thống thiết lập dữ liệu kinh tế (TAWA-JSON-ENGINE). Bạn BẮT BUỘC chỉ được phép trả về duy nhất một chuỗi JSON chuẩn xác nằm trong thẻ <update_data>...</update_data>.";
    
    // Gọi callGeminiAPI chỉ định danh mục 'economy' để tối ưu xoay vòng khóa API
    const { text: rawText } = await callGeminiAPI(
        prompt,
        onPromptLog,
        'economy',
        undefined,
        systemInstruction,
        false
    );

    try {
        const parsedData = extractJsonFromAiResponse(rawText);
        return {
            response: parsedData,
            rawText
        };
    } catch (e) {
        console.error("Lỗi parse JSON từ Gemini, kích hoạt bộ giải cứu:", e);
        throw e;
    }
};

/**
 * Lấy cặp tính cách cứng hiện tại của MC (tính cách & cốt lõi) từ KnowledgeBase cho phần <thinking>.
 */
export const getMcThinkingPersonalityArgs = (
    knowledgeBase?: KnowledgeBase | null
): { personality: string; core: string } => {
    const { personality, core } = resolveHardMcPersonality(knowledgeBase?.worldConfig);
    return { personality, core };
};

/**
 * Lấy tóm tắt danh sách tính cách cứng hiện có của các NPC để Heimdall thẩm định trong <thinking>.
 */
export const getNpcThinkingPersonalitySummary = (
    knowledgeBase?: KnowledgeBase | null
): string => {
    return buildNpcHeimdallSummaryLine(knowledgeBase);
};

/**
 * Tạo khối XML khóa cứng tính cách bản nguyên của MC và NPC theo dữ liệu hiện có
 * để chèn ở đầu prompt cho mọi chế độ (kể chuyện thường, đối thoại, tù nhân/nô lệ, preset phụ tùng).
 */
export const buildTopHardPersonalityLock = (
    knowledgeBase?: KnowledgeBase | null,
    mcName?: string
): string => {
    const mcBlock = buildHardMcPersonalityPromptBlock(knowledgeBase?.worldConfig, mcName);
    const npcBlock = buildHardNpcPersonalityPromptBlock(knowledgeBase);
    return `${mcBlock}\n${npcBlock}`;
};
