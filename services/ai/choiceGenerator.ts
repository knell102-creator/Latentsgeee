
import { KnowledgeBase } from '../../types';
import { CHOICE_SYSTEM_INSTRUCTION } from '../../prompts/choicePrompts';
import { resolveHardMcPersonality } from '../../prompts/mcPersonalityRules';

/**
 * Xây dựng phần prompt hướng dẫn tạo lựa chọn dựa trên tính cách cứng hiện tại của nhân vật.
 */
export const buildChoicePrompt = (kb: KnowledgeBase): string => {
  const { combined } = resolveHardMcPersonality(kb?.worldConfig);
  const personality = combined || "Bình thường";
  return CHOICE_SYSTEM_INSTRUCTION(personality);
};
