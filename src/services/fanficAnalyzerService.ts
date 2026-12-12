import { executeSharedStream } from '../../services/ai/sharedStreamEngine';
import { StreamThinkingParser } from '../utils/streamThinkingParser';

export class FanficAnalyzerService {
  /**
   * Chạy request stream dùng chung hạ tầng kỹ thuật với Chatbot (Queue, KeyRotator, Fallback Chain, Proxy Fallback, Manual Retry)
   */
  static async executeStreamWithFallback(
    prompt: string,
    configOptions: any,
    onChunk?: (contentChunk: string, thinkingChunk?: string) => void,
    purpose: string = 'Phân tích nguyên tác / Thiết lập AI'
  ): Promise<string> {
    let parser = new StreamThinkingParser();

    const result = await executeSharedStream({
      category: 'main',
      purpose,
      callerFile: 'src/services/fanficAnalyzerService.ts',
      prompt,
      configOptions,
      enableSearchFallbackToText: true,
      priority: 0,
      onReset: () => {
        parser = new StreamThinkingParser();
      },
      onSearchStripped: (modelName) => {
        if (onChunk) {
          const cleanName = modelName.replace(/^models\//, '');
          onChunk('', `⚠️ Đã tắt google search do Model [${cleanName}] không hỗ trợ\n\n`);
        }
      },
      onFallbackNotice: (modelName, apiKeyLabel) => {
        if (onChunk) {
          onChunk(`\n⚠️ [Fallback Active] Đang thử model: ${modelName} (${apiKeyLabel})...\n`);
        }
      },
      onRawChunk: (chunk: any) => {
        if (chunk?.__streamEndResponse) return;
        if (chunk?.text && onChunk) {
          const { contentChunk, thinkingChunk } = parser.parseChunk(chunk.text);
          onChunk(contentChunk, thinkingChunk);
        }
      }
    });

    return result.fullText;
  }
}

