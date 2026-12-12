import { removeTuongThanTag } from '../utils/xmlSanitizerUtils';
import { GroundingData } from '../types/chatbot';
import { extractGroundingDataFromResponse } from './chatbotGroundingExtractor';
import { executeSharedStream } from './ai/sharedStreamEngine';

export interface StreamCallbacks {
  onChunk: (chunk: string) => void;
  onFullText?: (fullText: string, grounding?: GroundingData) => void;
  onGrounding?: (grounding: GroundingData) => void;
  onError?: (error: any) => void;
  onReset?: () => void;
  onMetadata?: (metadata: {
    apiKeyIndex: number;
    model: string;
    duration: string;
    purpose: string;
  }) => void;
}

export async function streamChatbotResponse(
  prompt: string,
  systemInstruction: string,
  callbacks: StreamCallbacks,
  inlineParts: { mimeType: string; data: string }[] = [],
  signal?: AbortSignal
): Promise<void> {
  const purpose = 'Trả lời Chatbot Sandbox';
  const contents = [
    {
      role: 'user',
      parts: [
        { text: prompt },
        ...inlineParts.map(p => ({ inlineData: p }))
      ]
    }
  ];

  let rawGroundingMetadata: any = null;

  try {
    const result = await executeSharedStream({
      category: 'main',
      purpose,
      callerFile: 'services/chatbotStreamService.ts',
      contents,
      systemInstruction: systemInstruction || undefined,
      useGoogleSearch: 'auto',
      enableSearchFallbackToText: true,
      priority: 0,
      signal,
      payloadPreview: JSON.stringify({
        promptPreview: prompt.slice(0, 120),
        systemInstruction: !!systemInstruction
      }),
      onReset: () => {
        rawGroundingMetadata = null;
        callbacks.onReset?.();
      },
      onRawChunk: (chunk: any) => {
        if (chunk?.__streamEndResponse) {
          if (!rawGroundingMetadata && chunk.__streamEndResponse?.candidates?.[0]?.groundingMetadata) {
            rawGroundingMetadata = chunk.__streamEndResponse.candidates[0].groundingMetadata;
          }
          return;
        }

        const chunkText = removeTuongThanTag(chunk?.text || '');
        if (chunkText) {
          callbacks.onChunk(chunkText);
        }

        const meta = chunk?.candidates?.[0]?.groundingMetadata || chunk?.groundingMetadata;
        if (meta) {
          if (!rawGroundingMetadata) {
            rawGroundingMetadata = { ...meta };
          } else {
            if (meta.webSearchQueries?.length) {
              rawGroundingMetadata.webSearchQueries = Array.from(new Set([
                ...(rawGroundingMetadata.webSearchQueries || []),
                ...meta.webSearchQueries
              ]));
            }
            if (meta.groundingChunks?.length) {
              rawGroundingMetadata.groundingChunks = [
                ...(rawGroundingMetadata.groundingChunks || []),
                ...meta.groundingChunks
              ];
            }
            if (meta.searchEntryPoint) {
              rawGroundingMetadata.searchEntryPoint = meta.searchEntryPoint;
            }
          }
        }
      },
      onMetadata: (meta) => {
        callbacks.onMetadata?.({
          apiKeyIndex: meta.apiKeyIndex,
          model: meta.model,
          duration: meta.duration,
          purpose: meta.purpose
        });
      }
    });

    const cleanFullText = removeTuongThanTag(result.fullText);
    if (!cleanFullText || cleanFullText.trim() === '') {
      throw new Error('Phản hồi từ AI rỗng sau khi hoàn tất stream.');
    }

    const groundingData = extractGroundingDataFromResponse(rawGroundingMetadata);
    if (groundingData) {
      callbacks.onGrounding?.(groundingData);
    }

    callbacks.onFullText?.(cleanFullText, groundingData);
  } catch (error: any) {
    callbacks.onError?.(error);
    throw error;
  }
}

