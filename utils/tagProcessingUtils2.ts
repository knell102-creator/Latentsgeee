import { KnowledgeBase, GameMessage } from '../types';
import { performTagProcessing as performBaseTagProcessing } from './tagProcessingUtils';
import {
  applyNhamChanTagsToKb,
  extractNhamChanTagsFromText,
} from './tagProcessors/antiBoredomTagProcessor';

/**
 * Mở rộng performTagProcessing từ tagProcessingUtils.ts (do tagProcessingUtils.ts đã >50KB)
 * để xử lý bổ sung cơ chế chống nhàm chán (`nhamchan`) mà không làm phình to file gốc.
 */
export const performTagProcessing = async (
  currentKb: KnowledgeBase,
  tagBatch: string[],
  turnForSystemMessages: number,
  logNpcAvatarPromptCallback?: (prompt: string) => void
): Promise<{
  newKb: KnowledgeBase;
  turnIncrementedByTag: boolean;
  systemMessagesFromTags: GameMessage[];
  realmChangedByTag: boolean;
  appliedBinhCanhViaTag: boolean;
  removedBinhCanhViaTag: boolean;
  affinityChanges: { name: string; delta: number }[];
  mapNeedsLayout: boolean;
  tagErrors?: { originalTag: string; tagName: string; reason: string }[];
  unrecognizedTags: string[];
}> => {
  const result = await performBaseTagProcessing(
    currentKb,
    tagBatch,
    turnForSystemMessages,
    logNpcAvatarPromptCallback
  );

  if (result && result.newKb && Array.isArray(tagBatch)) {
    const normalizedNhamChanTags: string[] = [];
    tagBatch.forEach((item) => {
      if (!item || typeof item !== 'string') return;
      const trimmed = item.trim();
      if (/^\[(NHAMCHAN_UPDATE|NHAMCHAN)\b/i.test(trimmed)) {
        normalizedNhamChanTags.push(trimmed);
      } else if (/nhamchan/i.test(trimmed)) {
        normalizedNhamChanTags.push(...extractNhamChanTagsFromText(trimmed));
      }
    });
    if (normalizedNhamChanTags.length > 0) {
      result.newKb = applyNhamChanTagsToKb(result.newKb, normalizedNhamChanTags);
    }
  }

  return result;
};
