import React from 'react';
import { KnowledgeBase, VectorMetadata } from '../types';
import { generateEmbeddingsWithRetry } from './embeddingService';
import { getApiSettings } from './geminiService';
import { DEFAULT_EMBEDDING_MODEL_ID } from '../constants';

export class PregnancyVectorService {
  /**
   * Vector hóa nền bất đồng bộ cho NPC con mới sinh và Tri thức thế giới huyết thống.
   */
  public static async vectorizeBirthResults(
    pendingMetadata: VectorMetadata[],
    turn: number,
    setKnowledgeBase?: React.Dispatch<React.SetStateAction<KnowledgeBase>>
  ): Promise<void> {
    if (!pendingMetadata || pendingMetadata.length === 0 || !setKnowledgeBase) {
      return;
    }

    const startTime = Date.now();
    const settings = getApiSettings();
    const modelName = settings.embeddingModel || DEFAULT_EMBEDDING_MODEL_ID;
    const apiSource = modelName.startsWith('TaylorAI/') ? 'local' : (settings.apiKeySource || 'user');
    const keyIndexLabel = modelName.startsWith('TaylorAI/')
      ? 'local'
      : `#${(settings.userApiKeys?.length || 0) > 0 ? 'auto-pool' : '0'}`;

    try {
      const textChunks = pendingMetadata.map(m => m.text);
      const newVectors = await generateEmbeddingsWithRetry(textChunks);
      const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);

      console.log(
        `[PregnancyVectorService] Nguồn API: ${apiSource} | Key: ${keyIndexLabel} | Model: ${modelName} | Thời gian: ${durationSec}s | Mục đích: Vector hóa NPC con mới sinh & Tri thức huyết thống (${pendingMetadata.length} mục) | File: /services/PregnancyVectorService.ts`
      );

      if (!newVectors || newVectors.length === 0) {
        return;
      }

      setKnowledgeBase(prev => {
        if (!prev) return prev;
        const nextStore = prev.ragVectorStore
          ? {
              vectors: [...prev.ragVectorStore.vectors],
              metadata: [...prev.ragVectorStore.metadata],
            }
          : { vectors: [], metadata: [] };

        const nextHistoryLog = [...(prev.ragHistoryLog || [])];
        const timestampStr = new Date().toLocaleTimeString('vi-VN', { hour12: false });

        pendingMetadata.forEach((meta, index) => {
          const newVector = newVectors[index];
          if (!newVector) return;

          const metaWithTurn: VectorMetadata = { ...meta, turn };
          const existingIndex = nextStore.metadata.findIndex(m => m.entityId === metaWithTurn.entityId);

          if (existingIndex > -1) {
            nextStore.vectors[existingIndex] = newVector;
            nextStore.metadata[existingIndex] = metaWithTurn;
          } else {
            nextStore.vectors.push(newVector);
            nextStore.metadata.push(metaWithTurn);
          }

          nextHistoryLog.push({
            turn,
            timestamp: timestampStr,
            content: `[HỆ THỐNG GHI NHỚ SINH NỞ]:\nID: ${metaWithTurn.entityId}\nLoại: ${metaWithTurn.entityType}\nNội dung: ${metaWithTurn.text}`,
            type: 'vectorization',
          });
        });

        return {
          ...prev,
          ragVectorStore: nextStore,
          ragHistoryLog: nextHistoryLog,
        };
      });
    } catch (error) {
      console.error('[PregnancyVectorService] Lỗi khi vector hóa dữ liệu sinh nở:', error);
    }
  }
}
