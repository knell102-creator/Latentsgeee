import { buildPowerSystemAnalysisPrompt } from '../src/prompts/powerSystemAnalysisPrompt';

export const CULTIVATION_SYSTEM_PROMPT = (context: string) =>
  buildPowerSystemAnalysisPrompt(context);

