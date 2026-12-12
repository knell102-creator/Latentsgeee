import { generateGameResponseStream } from './geminiStreamService';
import { TaskCategory } from '../utils/modelFallback';
import { getApiSettings } from './geminiService';
import { removeTuongThanTag, removeThinkingBlocks } from '../utils/xmlSanitizerUtils';

/**
 * Helper thực hiện gọi Gemini Streaming kèm kỹ thuật Prefill mớm mồi
 */
export async function streamSetupTaskWithPrefill(
    prompt: string,
    prefillTag: string = "<tuong_than>",
    onChunk?: (accumulatedText: string, chunk: string) => void,
    onPromptLog?: (p: string) => void,
    category: TaskCategory = 'main',
    useGoogleSearch?: boolean,
    purpose: string = 'Tác vụ thiết lập AI (services/aiSetupStreamService.ts)',
    enablePrefill: boolean = true
): Promise<{ rawText: string; cleanContent: string }> {
    const settings = getApiSettings();
    const isProxy = settings.apiKeySource === 'proxy';
    const shouldPrefill = enablePrefill && Boolean(prefillTag && prefillTag.trim());
    const isThinkingPrefill = shouldPrefill && prefillTag.toLowerCase() === '<thinking>';

    // 1. Kỹ thuật mớm mồi bằng cách gợi ý bắt đầu với thẻ prefillTag (CHỈ áp dụng khi bật prefill cho system/user key)
    const prefilledPrompt = (!shouldPrefill || isProxy)
        ? prompt
        : isThinkingPrefill
            ? `${prompt}\n\nHãy bắt đầu ngay quy trình thẩm định trong thẻ <thinking>:`
            : `${prompt}\n\nHãy bắt đầu suy nghĩ và phân tích sâu sắc trong thẻ ${prefillTag}:`;

    // Với <thinking>, geminiStreamService/AI có thể tự mở <thinking>, nên không ép sẵn ở đầu tránh lồng 2 thẻ mở liên tiếp
    let fullText = (shouldPrefill && !isThinkingPrefill) ? prefillTag + "\n" : "";
    let firstChunkChecked = !isThinkingPrefill;
    if (onPromptLog) onPromptLog(prefilledPrompt);

    // 2. Gọi streaming qua generateGameResponseStream
    const rawText = await generateGameResponseStream(
        prefilledPrompt,
        '', // model default
        (chunk: string) => {
            if (!firstChunkChecked && chunk) {
                firstChunkChecked = true;
                const trimmedStart = chunk.trimStart();
                if (
                    !trimmedStart.toLowerCase().startsWith('<thinking>') &&
                    !trimmedStart.startsWith('[[SYSTEM:') &&
                    !trimmedStart.toLowerCase().startsWith('<tuong_than>')
                ) {
                    fullText += '<thinking>\n';
                }
            }
            fullText += chunk;
            if (onChunk) {
                onChunk(fullText, chunk);
            }
        },
        undefined,
        undefined,
        undefined,
        useGoogleSearch,
        category,
        undefined,
        undefined,
        purpose,
        false,
        ''
    );

    // 3. Giám sát viên: Tách bỏ khối <prethinking>, <tuong_than> và toàn bộ các khối <thinking>...</thinking> để lấy nội dung sạch
    const combinedRaw = rawText || fullText;
    const withoutTuongThan = removeTuongThanTag(combinedRaw)
        .replace(/<prethinking>[\s\S]*?<\/prethinking>/gi, '');
    const cleanContent = removeThinkingBlocks(withoutTuongThan)
        .replace(/<prethinking>[\s\S]*/gi, '')
        .replace(/<thinking>[\s\S]*/gi, '')
        .trim();

    return { rawText: removeTuongThanTag(combinedRaw), cleanContent };
}
