import { useState, useEffect, useMemo } from 'react';
import { apiRunningService, ApiRunningState } from '../services/apiRunningService';
import { getApiSettings } from '../services/apiService';
import { GameMessage, UIState } from '../types';

interface UseInputUnlockStateParams {
  gameMessages: GameMessage[];
  suggestedActions?: string[];
  apiError: string | null;
  apiErrorDetails: UIState['apiErrorDetails'];
}

export interface InputUnlockState {
  isApiProcessing: boolean;
  isMatPhapMode: boolean;
  noApiThresholdSeconds: number;
  noApiIdleSeconds: number;
  isNoApiIdleUnlocked: boolean;
  hasNoAiSuggestions: boolean;
  hasNoAiSuggestionsDueToApiError: boolean;
  fallbackEmptyInputText: string;
}

export const useInputUnlockState = ({
  gameMessages,
  suggestedActions,
  apiError,
  apiErrorDetails,
}: UseInputUnlockStateParams): InputUnlockState => {
  const [apiState, setApiState] = useState<ApiRunningState>(() => apiRunningService.getState());
  const [isMatPhapMode, setIsMatPhapMode] = useState<boolean>(() => Boolean(getApiSettings().matPhapManual));
  const [noApiIdleSeconds, setNoApiIdleSeconds] = useState<number>(() => {
    const initial = apiRunningService.getState();
    if (!initial.isProcessing && initial.idleSince !== null) {
      return Math.max(0, Math.floor((Date.now() - initial.idleSince) / 1000));
    }
    return 0;
  });

  useEffect(() => {
    const unsubscribe = apiRunningService.subscribe((nextState) => {
      setApiState(nextState);
      setIsMatPhapMode(Boolean(getApiSettings().matPhapManual));
      if (!nextState.isProcessing && nextState.idleSince !== null) {
        setNoApiIdleSeconds(Math.max(0, Math.floor((Date.now() - nextState.idleSince) / 1000)));
      } else {
        setNoApiIdleSeconds(0);
      }
    });
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const syncMatPhapFlag = () => {
      setIsMatPhapMode(Boolean(getApiSettings().matPhapManual));
    };
    window.addEventListener('storage', syncMatPhapFlag);
    return () => window.removeEventListener('storage', syncMatPhapFlag);
  }, []);

  useEffect(() => {
    if (apiState.isProcessing || apiState.idleSince === null) {
      setNoApiIdleSeconds(0);
      return;
    }

    const idleStart = apiState.idleSince;
    const updateIdle = () => {
      setIsMatPhapMode(Boolean(getApiSettings().matPhapManual));
      setNoApiIdleSeconds(Math.max(0, Math.floor((Date.now() - idleStart) / 1000)));
    };

    updateIdle();
    const timer = window.setInterval(updateIdle, 1000);
    return () => window.clearInterval(timer);
  }, [apiState.isProcessing, apiState.idleSince]);

  const noApiThresholdSeconds = isMatPhapMode ? 20 : 10;
  const isNoApiIdleUnlocked =
    !apiState.isProcessing &&
    apiState.idleSince !== null &&
    noApiIdleSeconds >= noApiThresholdSeconds;

  const suggestionAnalysis = useMemo(() => {
    const hasForcedSuggestions = Boolean(suggestedActions && suggestedActions.length > 0);
    let lastNarrationIdx = -1;
    let lastPlayerActionIdx = -1;
    let lastErrorIdx = -1;

    for (let i = gameMessages.length - 1; i >= 0; i--) {
      const msg = gameMessages[i];
      if (lastNarrationIdx === -1 && msg.type === 'narration') lastNarrationIdx = i;
      if (lastPlayerActionIdx === -1 && msg.type === 'player_action') lastPlayerActionIdx = i;
      if (lastErrorIdx === -1 && msg.type === 'error') lastErrorIdx = i;
      if (lastNarrationIdx !== -1 && lastPlayerActionIdx !== -1 && lastErrorIdx !== -1) break;
    }

    const latestNarration = lastNarrationIdx !== -1 ? gameMessages[lastNarrationIdx] : undefined;
    const hasLatestNarrationChoices = Boolean(
      latestNarration &&
      Array.isArray(latestNarration.choices) &&
      latestNarration.choices.length > 0 &&
      lastPlayerActionIdx < lastNarrationIdx &&
      lastErrorIdx < lastNarrationIdx
    );

    const hasNoAiSuggestions = !(hasForcedSuggestions || hasLatestNarrationChoices);
    const hasApiErrorMessage = lastErrorIdx !== -1 && lastErrorIdx > lastNarrationIdx;
    const fallbackEmptyInputText =
      lastPlayerActionIdx > lastNarrationIdx && gameMessages[lastPlayerActionIdx]?.content?.trim()
        ? gameMessages[lastPlayerActionIdx].content.trim()
        : 'Tiếp tục diễn biến.';

    return {
      hasNoAiSuggestions,
      hasApiErrorMessage,
      fallbackEmptyInputText,
    };
  }, [gameMessages, suggestedActions]);

  const hasApiErrorState = Boolean(apiError || apiErrorDetails || suggestionAnalysis.hasApiErrorMessage);
  const hasNoAiSuggestionsDueToApiError =
    !apiState.isProcessing &&
    suggestionAnalysis.hasNoAiSuggestions &&
    hasApiErrorState;

  return {
    isApiProcessing: apiState.isProcessing,
    isMatPhapMode,
    noApiThresholdSeconds,
    noApiIdleSeconds,
    isNoApiIdleUnlocked,
    hasNoAiSuggestions: suggestionAnalysis.hasNoAiSuggestions,
    hasNoAiSuggestionsDueToApiError,
    fallbackEmptyInputText: suggestionAnalysis.fallbackEmptyInputText,
  };
};
