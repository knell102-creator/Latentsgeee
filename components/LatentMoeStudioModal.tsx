import React, { useState, useEffect, useRef, useCallback } from 'react';
import Button from './ui/Button';
import Spinner from './ui/Spinner';
import { Sparkles, Image as ImageIcon, ChevronDown, ChevronUp, RotateCcw, CheckCircle2, User, Globe } from 'lucide-react';
import { getApiSettings } from '../services/apiService';
import {
  DEFAULT_LATENT_QUALITY_TAGS,
  DEFAULT_LATENT_NEGATIVE_PROMPT,
  submitLatentMoeGeneration,
  pollLatentMoeJob,
  checkLatentMoeCapacity,
  getLatentMoeMediaUrl,
  getLatentMoeDirectMediaUrl,
  LatentMoeJob,
} from '../services/latentMoeService';
import {
  streamImagePromptWithNarrativeEngine,
  buildFinalImagePrompt,
  buildLatentMoeSendPrompt,
  getPurePromptStats,
  stripImagePromptAudits,
} from '../services/imagePromptStreamService';
import { LatentStyleAdvisorBox } from './latent/LatentStyleAdvisorBox';
import { LatentApiSourceModelBox } from './latent/LatentApiSourceModelBox';
import {
  LatentApiOverrideState,
  loadLatentApiOverrideState,
  saveLatentApiOverrideState,
  getAvailableModelsForLatentSource,
  resolveInitialModelForLatentSource,
  resolveLatentEffectiveConfig,
} from '../utils/latentApiSourceUtils';
import {
  getEffectiveThinkingLevel,
  updateModelThinkingLevelMap,
} from '../utils/thinkingLevelUtils';
import { SceneContextSource } from '../utils/sceneContextExtractor';
import {
  isMultiPanelImagePrompt,
  isAoDaiImagePrompt,
  sanitizeNegativePromptForMultiPanel,
} from '../utils/latentPanelPromptHelper';

export interface GeneratedImagePayload {
  imageUrl: string;
  prompt: string;
  artworkId?: string;
  seed?: number;
}

interface LatentMoeStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialUserRequest?: string;
  sourceTurnNumber?: number;
  characterAppearancesText?: string;
  matchedCharacterNames?: string[];
  sceneContextText?: string;
  sceneContextSource?: SceneContextSource;
  onImageGenerated?: (payload: GeneratedImagePayload) => void;
}

const IMAGE_PROMPT_THINKING_LEVELS_KEY = 'LATENT_MOE_MODEL_THINKING_LEVELS';
const DEFAULT_LATENT_BASE_URL = 'https://latent.moe';

function normalizeLatentBaseUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed || /latrongtent\.moe/i.test(trimmed)) {
    return DEFAULT_LATENT_BASE_URL;
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_LATENT_BASE_URL;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return DEFAULT_LATENT_BASE_URL;
  }
}

const LEGACY_LATENT_QUALITY_TAGS = 'masterpiece, best quality, ultra-detailed, highres';
const LEGACY_LATENT_NEGATIVE_PROMPT =
  'worst quality, low quality, blurry, messy drawing, bad anatomy, bad hands, poorly drawn hands, poorly drawn feet, poorly drawn face, fused fingers, too many fingers, broken anatomy, extra limbs, floating limbs, deformed, disfigured, ugly, amputee, 3d, cgi, photorealistic, realistic, western comic style, fused characters, merged bodies, duplicate character, cloned character, same face twice, lowres, jpeg artifacts, extra fingers, mutated hands, 3d render, unreal engine 5, green color, green theme, flat color, flat shading, text, watermark, signature, artist name, monochrome, grayscale, bad proportions, missing fingers, missing limbs, out of frame, username';

function loadSavedQualityTags(): string {
  const saved = localStorage.getItem('LATENT_MOE_QUALITY_TAGS');
  if (saved === null || saved.trim() === LEGACY_LATENT_QUALITY_TAGS) {
    return DEFAULT_LATENT_QUALITY_TAGS;
  }
  return saved;
}

function loadSavedNegativePrompt(): string {
  const saved = localStorage.getItem('LATENT_MOE_NEGATIVE_PROMPT');
  if (saved === null || saved.trim() === LEGACY_LATENT_NEGATIVE_PROMPT) {
    return DEFAULT_LATENT_NEGATIVE_PROMPT;
  }
  return saved;
}

function loadSavedImagePromptThinkingLevels(): Record<string, string> {
  try {
    const saved = localStorage.getItem(IMAGE_PROMPT_THINKING_LEVELS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // Ignore parse errors
  }
  return {};
}

export const LatentMoeStudioModal: React.FC<LatentMoeStudioModalProps> = ({
  isOpen,
  onClose,
  initialUserRequest,
  sourceTurnNumber,
  characterAppearancesText,
  matchedCharacterNames,
  sceneContextText,
  sceneContextSource,
  onImageGenerated,
}) => {
  const [userRequest, setUserRequest] = useState<string>(
    initialUserRequest !== undefined
      ? initialUserRequest
      : 'Hãy tạo một cô gái anime đang đứng dưới mưa hoa anh đào, phong cách masterpiece, 8k'
  );
  const [qualityTags, setQualityTags] = useState<string>(() => loadSavedQualityTags());
  const [negativePrompt, setNegativePrompt] = useState<string>(() => loadSavedNegativePrompt());
  const [styleAdvisorNote, setStyleAdvisorNote] = useState<string>(
    () => localStorage.getItem('LATENT_MOE_STYLE_ADVISOR_NOTE') || ''
  );
  const [injectCharacterAppearances, setInjectCharacterAppearances] = useState<boolean>(
    () => localStorage.getItem('LATENT_MOE_INJECT_APPEARANCES') !== 'false'
  );
  const [injectSceneContext, setInjectSceneContext] = useState<boolean>(
    () => localStorage.getItem('LATENT_MOE_INJECT_SCENE_CONTEXT') !== 'false'
  );
  const [latentApiKey, setLatentApiKey] = useState<string>(
    () => localStorage.getItem('LATENT_MOE_API_KEY') || ''
  );
  const [endpointBaseUrl, setEndpointBaseUrl] = useState<string>(() =>
    normalizeLatentBaseUrl(localStorage.getItem('LATENT_MOE_BASE_URL'))
  );

  const [apiOverrideState, setApiOverrideState] = useState<LatentApiOverrideState>(() =>
    loadLatentApiOverrideState()
  );
  const [geminiModel, setGeminiModel] = useState<string>(() => {
    const initialOverride = loadLatentApiOverrideState();
    const initialSettings = getApiSettings();
    const initialList = getAvailableModelsForLatentSource(initialSettings, initialOverride);
    return resolveInitialModelForLatentSource(initialSettings, initialOverride, initialList);
  });
  const [imagePromptThinkingLevels, setImagePromptThinkingLevels] = useState<Record<string, string>>(
    () => loadSavedImagePromptThinkingLevels()
  );

  const [resolution, setResolution] = useState<'square' | 'portrait' | 'landscape'>(() => {
    const saved = localStorage.getItem('LATENT_MOE_RESOLUTION');
    return saved === 'square' || saved === 'portrait' || saved === 'landscape' ? saved : 'landscape';
  });
  const [steps, setSteps] = useState<number>(() => {
    const saved = localStorage.getItem('LATENT_MOE_STEPS');
    const num = Number(saved);
    return Number.isInteger(num) && num >= 8 && num <= 12 ? num : 12;
  });
  const [sampler, setSampler] = useState<'euler' | 'res_multistep' | 'er_sde'>('euler');
  const [scheduler, setScheduler] = useState<'sgm_uniform' | 'beta' | 'beta57' | 'linear_quadratic'>(
    'sgm_uniform'
  );
  const [seedInput, setSeedInput] = useState<string>(() => {
    const saved = localStorage.getItem('LATENT_MOE_SEED');
    return saved !== null && saved.trim() !== '' ? saved : '-1';
  });

  const [isRefiningPrompt, setIsRefiningPrompt] = useState<boolean>(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState<boolean>(false);
  const [statusLabel, setStatusLabel] = useState<string>('');
  const [auditThinking, setAuditThinking] = useState<string>('');
  const [isThinkingExpanded, setIsThinkingExpanded] = useState<boolean>(true);
  const [refinedPrompt, setRefinedPrompt] = useState<string>('');
  const [imageUrl, setImageUrl] = useState<string>('');
  const [transferredNotice, setTransferredNotice] = useState<string>('');
  const [currentJob, setCurrentJob] = useState<LatentMoeJob | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [logs, setLogs] = useState<string[]>([]);
  const [advisorResetCounter, setAdvisorResetCounter] = useState<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    localStorage.setItem('LATENT_MOE_API_KEY', latentApiKey);
  }, [latentApiKey]);

  useEffect(() => {
    localStorage.setItem('LATENT_MOE_BASE_URL', normalizeLatentBaseUrl(endpointBaseUrl));
  }, [endpointBaseUrl]);

  useEffect(() => {
    localStorage.setItem('LATENT_MOE_QUALITY_TAGS', qualityTags);
  }, [qualityTags]);

  useEffect(() => {
    localStorage.setItem('LATENT_MOE_NEGATIVE_PROMPT', negativePrompt);
  }, [negativePrompt]);

  useEffect(() => {
    localStorage.setItem('LATENT_MOE_STYLE_ADVISOR_NOTE', styleAdvisorNote);
  }, [styleAdvisorNote]);

  useEffect(() => {
    localStorage.setItem('LATENT_MOE_INJECT_APPEARANCES', String(injectCharacterAppearances));
  }, [injectCharacterAppearances]);

  useEffect(() => {
    localStorage.setItem('LATENT_MOE_INJECT_SCENE_CONTEXT', String(injectSceneContext));
  }, [injectSceneContext]);

  useEffect(() => {
    localStorage.setItem('LATENT_MOE_SEED', seedInput);
  }, [seedInput]);

  useEffect(() => {
    localStorage.setItem('LATENT_MOE_RESOLUTION', resolution);
  }, [resolution]);

  useEffect(() => {
    localStorage.setItem('LATENT_MOE_STEPS', String(steps));
  }, [steps]);

  useEffect(() => {
    saveLatentApiOverrideState(apiOverrideState);
  }, [apiOverrideState]);

  useEffect(() => {
    try {
      localStorage.setItem(
        IMAGE_PROMPT_THINKING_LEVELS_KEY,
        JSON.stringify(imagePromptThinkingLevels)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [imagePromptThinkingLevels]);

  const appendLog = useCallback((msg: string) => {
    setLogs((prev) => [`[${new Date().toLocaleTimeString('vi-VN')}] ${msg}`, ...prev]);
  }, []);

  const handleSelectModel = useCallback((chosen: string) => {
    const trimmed = (chosen || '').trim();
    if (!trimmed) return;
    setGeminiModel(trimmed);
    setApiOverrideState((prev) => ({
      ...prev,
      selectedModelBySource: {
        ...prev.selectedModelBySource,
        [prev.sourceMode]: trimmed,
      },
    }));
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const latestSettings = getApiSettings();
    const list = getAvailableModelsForLatentSource(latestSettings, apiOverrideState);
    const nextModel = resolveInitialModelForLatentSource(latestSettings, apiOverrideState, list);
    setGeminiModel(nextModel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, apiOverrideState.sourceMode]);

  useEffect(() => {
    if (isOpen) {
      if (initialUserRequest !== undefined) {
        setUserRequest(initialUserRequest);
        setAuditThinking('');
        setRefinedPrompt('');
        setImageUrl('');
        setTransferredNotice('');
        setErrorMsg('');
        setStatusLabel('');
        setCurrentJob(null);
      }
    } else {
      abortControllerRef.current?.abort();
    }
  }, [isOpen, initialUserRequest]);

  if (!isOpen) return null;

  const settingsSnapshot = getApiSettings();
  const resolvedApi = resolveLatentEffectiveConfig(settingsSnapshot, apiOverrideState);
  const availableModels = getAvailableModelsForLatentSource(settingsSnapshot, apiOverrideState);
  const apiSourceBadge = resolvedApi.sourceBadge;

  const isBusy = isRefiningPrompt || isGeneratingImage;
  const currentThinkingLevel = getEffectiveThinkingLevel(geminiModel, imagePromptThinkingLevels);

  const handleResetAllDefaults = () => {
    if (isBusy) return;
    setQualityTags(DEFAULT_LATENT_QUALITY_TAGS);
    setNegativePrompt(DEFAULT_LATENT_NEGATIVE_PROMPT);
    setStyleAdvisorNote('');
    setAdvisorResetCounter((prev) => prev + 1);
    setInjectCharacterAppearances(true);
    setInjectSceneContext(true);
    setResolution('landscape');
    setSteps(12);
    setSampler('euler');
    setScheduler('sgm_uniform');
    setSeedInput('-1');
    setEndpointBaseUrl(DEFAULT_LATENT_BASE_URL);
    setErrorMsg('');
    setStatusLabel('Đã khôi phục toàn bộ cài đặt mặc định ban đầu (trước khi Cố Vấn phân tích phong cách).');
    appendLog(
      'Đã khôi phục toàn bộ cài đặt về mặc định ban đầu (Từ khoá chất lượng, UC, Cố Vấn Hỗ Trợ, Tỉ lệ, Steps, Sampler, Scheduler, Seed, Base URL & Tự động tiêm).'
    );
  };

  const handleGeneratePrompt = async () => {
    if (!userRequest.trim()) {
      setErrorMsg('Vui lòng nhập yêu cầu tạo ảnh.');
      return;
    }
    if (!resolvedApi.hasValidCredentials) {
      setErrorMsg(
        resolvedApi.credentialWarning || 'Nguồn API đã chọn chưa có đủ thông tin xác thực.'
      );
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const activeCharacterAppearances =
      injectCharacterAppearances && characterAppearancesText?.trim()
        ? characterAppearancesText.trim()
        : undefined;
    const activeSceneContext =
      injectSceneContext && sceneContextText?.trim()
        ? sceneContextText.trim()
        : undefined;

    setIsRefiningPrompt(true);
    setErrorMsg('');
    setAuditThinking('');
    setRefinedPrompt('');
    setIsThinkingExpanded(true);
    setStatusLabel('Bước 1-2/3: Đang chạy cơ chế kể chuyện chính (Quy trình thẩm định nội dung ảnh)...');
    appendLog(
      `Bắt đầu quy trình thẩm định nội dung ảnh bằng model "${geminiModel}" | Thinking: ${
        currentThinkingLevel === 'auto' ? 'Budget = 0' : currentThinkingLevel.toUpperCase()
      }${
        settingsSnapshot.kernelPosixObfuscation ? ' | Ngụy trang POSIX Stream: Bật' : ''
      } | Nguồn API: ${apiSourceBadge}${
        activeSceneContext ? ' | Tiêm cơ học bối cảnh (0 API)' : ''
      }${
        activeCharacterAppearances && matchedCharacterNames?.length
          ? ` | Tiêm cơ học vẻ ngoài (0 API): ${matchedCharacterNames.join(', ')}`
          : ''
      }`
    );

    handleSelectModel(geminiModel);

    try {
      const { thinkingText, imagePromptText } = await streamImagePromptWithNarrativeEngine(
        userRequest,
        geminiModel,
        {
          onReset: () => {
            setAuditThinking('');
            setRefinedPrompt('');
          },
          onThinkingUpdate: (thinking) => {
            setAuditThinking(thinking);
          },
          onPromptUpdate: (promptPart) => {
            setRefinedPrompt(buildFinalImagePrompt(qualityTags, stripImagePromptAudits(promptPart)));
          },
          onMetadata: (meta) => {
            if (meta.model && meta.model.trim()) {
              handleSelectModel(meta.model.trim());
            }
            appendLog(
              `${meta.sourceLabel} | api key #${meta.apiKeyIndex} (${meta.apiKeyLabel}) : ${meta.model} : ${meta.duration} : ${meta.purpose} : ${meta.callerFile}`
            );
          },
        },
        controller.signal,
        {
          qualityTags,
          advisorStyleNote: styleAdvisorNote,
          characterAppearancesContext: activeCharacterAppearances,
          sceneContext: activeSceneContext,
          thinkingLevel: currentThinkingLevel,
          apiSettingsOverride: resolvedApi.isOverridden ? resolvedApi.effectiveSettings : undefined,
        }
      );

      if (thinkingText) {
        setAuditThinking(thinkingText);
      }
      const finalPromptWithQuality = buildFinalImagePrompt(qualityTags, imagePromptText);
      const stats = getPurePromptStats(finalPromptWithQuality);
      const pureFinalPrompt = buildFinalImagePrompt(qualityTags, stripImagePromptAudits(imagePromptText));
      setRefinedPrompt(pureFinalPrompt);
      setStatusLabel(
        `Bước 2/3 hoàn tất: ~${stats.words} từ (~${stats.estimatedTokens} tokens thuần${
          stats.auditCount > 0 ? `, ${stats.auditCount} audit sẽ tự xoá khi gửi` : ''
        }). Nhấn nút "Tạo Ảnh" để gửi sang Latent.moe.`
      );
      appendLog(
        `Hoàn tất thẩm định nội dung ảnh (~${stats.words} từ, ~${stats.estimatedTokens} tokens, ${stats.cleanChars} ký tự thuần, ${stats.auditCount} khối audit). Chờ bấm nút "Tạo Ảnh".`
      );
    } catch (err: any) {
      const msg = err?.message || 'Lỗi không xác định khi thẩm định & tạo prompt ảnh.';
      setErrorMsg(msg);
      setStatusLabel('');
      appendLog(`Lỗi thẩm định prompt: ${msg}`);
    } finally {
      setIsRefiningPrompt(false);
    }
  };

  const handleSubmitLatentMoeImage = async () => {
    if (!latentApiKey.trim()) {
      setErrorMsg('Vui lòng nhập Latent.moe API Key (dạng lat_sk_...).');
      return;
    }
    if (!refinedPrompt.trim()) {
      setErrorMsg('Chưa có Prompt Tạo Ảnh. Hãy chạy Bước 1-2/3 hoặc nhập trực tiếp prompt trước.');
      return;
    }

    const {
      finalPrompt: purePromptForLatent,
      removedAuditCount,
      wasTruncated,
      cleanLengthBeforeClip,
      droppedPanelWarning,
    } = buildLatentMoeSendPrompt(qualityTags, refinedPrompt, undefined, {
      userRequest,
      characterAppearancesContext: injectCharacterAppearances ? characterAppearancesText : undefined,
    });

    if (!purePromptForLatent) {
      setErrorMsg('Prompt thuần sau khi xóa audit đang bị trống.');
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsGeneratingImage(true);
    setErrorMsg('');
    setImageUrl('');
    setTransferredNotice('');
    setCurrentJob(null);
    setStatusLabel('Bước 3/3: Đang xoá audit & gửi prompt thuần tới Latent.moe...');
    appendLog(
      `Bắt đầu Bước 3/3: Đã lọc ${removedAuditCount} audit -> prompt thuần ${purePromptForLatent.length} ký tự${
        wasTruncated
          ? ` (rút gọn an toàn từ ${cleanLengthBeforeClip} ký tự theo giới hạn 1600 ký tự gửi Latent.moe)`
          : ''
      }.`
    );
    if (droppedPanelWarning) {
      appendLog(`Cảnh báo đa khung: ${droppedPanelWarning}`);
    }

    const resolvedBaseUrl = normalizeLatentBaseUrl(endpointBaseUrl);
    if (resolvedBaseUrl !== endpointBaseUrl) {
      setEndpointBaseUrl(resolvedBaseUrl);
    }

    try {
      try {
        const cap = await checkLatentMoeCapacity(latentApiKey, resolvedBaseUrl);
        appendLog(
          `Latent.moe Capacity: ${cap.workersOnline} worker đang online, ${cap.queued} job đang chờ.`
        );
      } catch {
        // Bỏ qua nếu không check được capacity
      }

      const trimmedSeed = seedInput.trim();
      const parsedSeed = trimmedSeed === '' ? -1 : Number(trimmedSeed);
      const effectiveSeed = Number.isInteger(parsedSeed) && parsedSeed >= 0 ? parsedSeed : -1;

      const multiPanelMode = isMultiPanelImagePrompt(purePromptForLatent);
      const aoDaiMode = isAoDaiImagePrompt(purePromptForLatent);
      const forcedNegativeTags = 'cheongsam, qipao, china dress, tangzhuang, changshan, mandarin collar, frog buttons, modern military uniform';
      const userNegativeBase = negativePrompt.trim();
      const rawCombinedNegativePrompt = userNegativeBase
        ? `${userNegativeBase}, ${forcedNegativeTags}`
        : forcedNegativeTags;
      const { sanitized: finalNegativePrompt, removedConflicts } =
        sanitizeNegativePromptForMultiPanel(rawCombinedNegativePrompt, multiPanelMode, aoDaiMode);

      if (removedConflicts.length > 0) {
        appendLog(
          `Đã tạm gỡ ${removedConflicts.length} tag UC xung đột (${removedConflicts.join(', ')}) khi gửi để tương thích bố cục${aoDaiMode ? ' & Áo Dài' : ''}.`
        );
      }

      const job = await submitLatentMoeGeneration({
        prompt: purePromptForLatent,
        negativePrompt: finalNegativePrompt,
        latentApiKey: latentApiKey.trim(),
        resolution,
        steps,
        sampler,
        scheduler,
        seed: effectiveSeed,
        endpointBaseUrl: resolvedBaseUrl,
      });

      setCurrentJob(job);
      appendLog(
        `Đã xếp hàng job ${job.id} (${job.width}x${job.height}, ${job.steps} steps, seed: ${
          effectiveSeed >= 0 ? effectiveSeed : `-1 → random ${job.seed}`
        }, trạng thái: ${job.status}).`
      );

      let activeJob = job;
      const pollStart = Date.now();
      const MAX_POLL_MS = 180000;

      while (
        activeJob.status === 'queued' ||
        activeJob.status === 'leased' ||
        activeJob.status === 'running'
      ) {
        if (controller.signal.aborted) {
          throw new Error('Đã hủy tiến trình tạo ảnh.');
        }
        if (Date.now() - pollStart > MAX_POLL_MS) {
          throw new Error('Quá thời gian chờ (180s) từ Latent.moe.');
        }

        const progressInfo =
          typeof activeJob.progress === 'number'
            ? `${activeJob.progress}%`
            : activeJob.queuePosition !== undefined
              ? `Vị trí hàng đợi #${activeJob.queuePosition}`
              : activeJob.status;
        setStatusLabel(`Bước 3/3: Latent.moe đang render (${progressInfo})...`);

        await new Promise((resolve) => setTimeout(resolve, 2000));
        if (controller.signal.aborted) {
          throw new Error('Đã hủy tiến trình tạo ảnh.');
        }

        activeJob = await pollLatentMoeJob(
          activeJob.id,
          latentApiKey.trim(),
          resolvedBaseUrl
        );
        setCurrentJob(activeJob);
      }

      if (activeJob.status === 'succeeded' && activeJob.artworkId) {
        const mediaProxyUrl = getLatentMoeMediaUrl(
          activeJob.artworkId,
          latentApiKey,
          resolvedBaseUrl
        );
        setImageUrl(mediaProxyUrl);
        if (onImageGenerated) {
          onImageGenerated({
            imageUrl: mediaProxyUrl,
            prompt: purePromptForLatent,
            artworkId: activeJob.artworkId,
            seed: activeJob.seed,
          });
          setTransferredNotice(
            `Ảnh cũng đã được chuyển ra nằm ở dưới nút Minh hoạ${
              sourceTurnNumber !== undefined ? ` (Lượt ${sourceTurnNumber})` : ''
            }.`
          );
          setStatusLabel('Hoàn tất Bước 3/3! Đã hiển thị xem trước và chuyển ảnh ra dưới nút Minh hoạ.');
          appendLog(
            `Latent.moe hoàn tất! Artwork ID: ${activeJob.artworkId} (Seed: ${activeJob.seed}) — đã hiển thị xem trước & chuyển ra dưới nút Minh hoạ.`
          );
        } else {
          setStatusLabel('Hoàn tất Bước 3/3!');
          appendLog(
            `Latent.moe hoàn tất! Artwork ID: ${activeJob.artworkId} (Seed: ${activeJob.seed}).`
          );
        }
      } else {
        throw new Error(
          `Latent.moe thất bại (${activeJob.status}${activeJob.errorCode ? `: ${activeJob.errorCode}` : ''}).`
        );
      }
    } catch (err: any) {
      const msg = err?.message || 'Lỗi không xác định khi gửi tạo ảnh tới Latent.moe.';
      setErrorMsg(msg);
      setStatusLabel('');
      appendLog(`Lỗi Latent.moe: ${msg}`);
    } finally {
      setIsGeneratingImage(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[300] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-gray-950 border border-indigo-500/30 rounded-3xl w-full max-w-6xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="p-5 border-b border-indigo-900/40 flex justify-between items-center bg-gray-900/50 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse flex-shrink-0"></div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-white tracking-wide truncate">
                Gemini & Latent.moe AI Studio Bridge
                {sourceTurnNumber !== undefined ? ` (Minh họa Lượt ${sourceTurnNumber})` : ''}
              </h2>
              <p className="text-xs text-gray-400 truncate">
                Cơ chế tạo lời kể chính ({apiSourceBadge} • Quy trình thẩm định nội dung ảnh) → Latent.moe (/api/generate)
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={onClose}>
            [X] Đóng
          </Button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Left Column: Configuration & Inputs */}
          <div className="flex flex-col gap-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-300 uppercase tracking-wider">
                Latent.moe API Key
              </label>
              <input
                type="password"
                value={latentApiKey}
                onChange={(e) => setLatentApiKey(e.target.value)}
                placeholder="lat_sk_... (Lấy tại latent.moe/dashboard/keys)"
                className="w-full bg-black border border-gray-800 rounded-xl px-4 py-2.5 text-sm text-white focus:border-indigo-500 outline-none"
              />
              <span className="text-[10px] text-gray-500">
                Endpoint mặc định: {endpointBaseUrl}/api/generate (lấy key tại dashboard/keys của latent.moe).
              </span>
            </div>

            <LatentApiSourceModelBox
              baseSettings={settingsSnapshot}
              overrideState={apiOverrideState}
              resolvedApi={resolvedApi}
              availableModels={availableModels}
              selectedModel={geminiModel}
              modelThinkingLevels={imagePromptThinkingLevels}
              disabled={isBusy}
              onChangeOverrideState={setApiOverrideState}
              onSelectModel={handleSelectModel}
              onChangeThinkingLevel={(mId, lvl) =>
                setImagePromptThinkingLevels((prev) => updateModelThinkingLevelMap(prev, mId, lvl))
              }
              onLog={appendLog}
              onError={setErrorMsg}
            />

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-300 uppercase tracking-wider">
                Yêu Cầu Ban Đầu (Mô Tả Nội Dung Ảnh)
              </label>
              <textarea
                rows={5}
                value={userRequest}
                onChange={(e) => setUserRequest(e.target.value)}
                placeholder="VD: Cô gái tu tiên mặc áo choàng trắng dưới ánh trăng..."
                className="w-full bg-black border border-gray-800 rounded-xl p-3 text-sm text-white focus:border-indigo-500 outline-none resize-y max-h-60"
              />
              {characterAppearancesText && matchedCharacterNames && matchedCharacterNames.length > 0 && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-indigo-950/35 border border-indigo-500/25 text-[11px]">
                  <span className="flex items-center gap-1.5 text-indigo-200 min-w-0 truncate">
                    <User size={12} className="text-indigo-400 flex-shrink-0" />
                    <span className="truncate">
                      Tự động tiêm vẻ ngoài (0 API):{' '}
                      <span className="text-emerald-300 font-medium">
                        {matchedCharacterNames.join(', ')}
                      </span>
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setInjectCharacterAppearances((prev) => !prev)}
                    className={`px-2 py-0.5 rounded font-semibold flex-shrink-0 cursor-pointer transition-colors ${
                      injectCharacterAppearances
                        ? 'bg-emerald-700/60 text-emerald-100 hover:bg-emerald-600/70'
                        : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                    }`}
                  >
                    {injectCharacterAppearances ? 'Đang bật' : 'Đã tắt'}
                  </button>
                </div>
              )}
              {sceneContextText && sceneContextText.trim() && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-cyan-950/30 border border-cyan-500/25 text-[11px]">
                  <span
                    className="flex items-center gap-1.5 text-cyan-200 min-w-0 truncate"
                    title={sceneContextText}
                  >
                    <Globe size={12} className="text-cyan-400 flex-shrink-0" />
                    <span className="truncate">
                      Tự động tiêm bối cảnh (0 API
                      {sceneContextSource === 'world_fallback' ? ' · Thế giới' : ''}):{' '}
                      <span className="text-emerald-300 font-medium">{sceneContextText}</span>
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setInjectSceneContext((prev) => !prev)}
                    className={`px-2 py-0.5 rounded font-semibold flex-shrink-0 cursor-pointer transition-colors ${
                      injectSceneContext
                        ? 'bg-emerald-700/60 text-emerald-100 hover:bg-emerald-600/70'
                        : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                    }`}
                  >
                    {injectSceneContext ? 'Đang bật' : 'Đã tắt'}
                  </button>
                </div>
              )}
            </div>

            <LatentStyleAdvisorBox
              disabled={isBusy}
              currentQualityTags={qualityTags}
              currentNegativePrompt={negativePrompt}
              selectedModel={geminiModel}
              selectedThinkingLevel={currentThinkingLevel}
              apiSettingsOverride={resolvedApi.isOverridden ? resolvedApi.effectiveSettings : undefined}
              lastStyleNote={styleAdvisorNote}
              onApplyStyle={({ qualityTags: nextQuality, negativePrompt: nextNegative, styleSummary }) => {
                setQualityTags(nextQuality);
                setNegativePrompt(nextNegative);
                setStyleAdvisorNote(styleSummary);
                setStatusLabel('Cố Vấn Hỗ Trợ đã cập nhật Từ Khoá Tăng Chất Lượng & Từ Khoá Phủ Định theo phong cách mới!');
              }}
              onLog={appendLog}
              onError={setErrorMsg}
              resetSignal={advisorResetCounter}
            />

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
                  Từ Khoá Tăng Chất Lượng (Tự động điền đầu Prompt)
                </label>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleResetAllDefaults}
                  className="text-[10px] text-indigo-400 hover:text-indigo-300 disabled:opacity-50 flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw size={11} />
                  Khôi phục mặc định
                </button>
              </div>
              <textarea
                rows={2}
                value={qualityTags}
                onChange={(e) => setQualityTags(e.target.value)}
                placeholder={DEFAULT_LATENT_QUALITY_TAGS}
                className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-xs text-emerald-300 focus:border-indigo-500 outline-none resize-none font-mono"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-rose-400 uppercase tracking-wider">
                  Từ Khoá Phủ Định Mặc Định — Undesired Content (UC)
                </label>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleResetAllDefaults}
                  className="text-[10px] text-indigo-400 hover:text-indigo-300 disabled:opacity-50 flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw size={11} />
                  Khôi phục mặc định
                </button>
              </div>
              <textarea
                rows={3}
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                placeholder="Từ khoá sẽ được ghi vào ô Undesired content (UC) của latent.moe..."
                className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-xs text-gray-300 focus:border-indigo-500 outline-none resize-y font-mono"
              />
              <span className="text-[10px] text-gray-500">
                Ghi trực tiếp vào ô Undesired content (UC) khi gửi sang Latent.moe ({negativePrompt.trim().length}/2000 ký tự).
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-400">Tỉ Lệ / Độ Phân Giải</label>
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as any)}
                  className="w-full bg-black border border-gray-800 rounded-lg p-2 text-xs text-white"
                >
                  <option value="portrait">Portrait (920 × 1536)</option>
                  <option value="square">Square (1024 × 1024)</option>
                  <option value="landscape">Landscape (1536 × 920)</option>
                </select>
                {isMultiPanelImagePrompt(refinedPrompt) && resolution === 'portrait' && (
                  <span className="text-[10px] text-amber-400 block leading-tight">
                    Gợi ý: Prompt đang chia nhiều khung, nên chọn Landscape (1536 × 920) để đủ chiều ngang tách 3 cột.
                  </span>
                )}
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-400">Steps (8 - 12): {steps}</label>
                <input
                  type="range"
                  min={8}
                  max={12}
                  step={1}
                  value={steps}
                  onChange={(e) => setSteps(Number(e.target.value))}
                  className="w-full accent-indigo-500 mt-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-400">Sampler</label>
                <select
                  value={sampler}
                  onChange={(e) => setSampler(e.target.value as any)}
                  className="w-full bg-black border border-gray-800 rounded-lg p-2 text-xs text-white"
                >
                  <option value="euler">Euler</option>
                  <option value="res_multistep">Res Multistep</option>
                  <option value="er_sde">ER SDE</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-400">Scheduler</label>
                <select
                  value={scheduler}
                  onChange={(e) => setScheduler(e.target.value as any)}
                  className="w-full bg-black border border-gray-800 rounded-lg p-2 text-xs text-white"
                >
                  <option value="sgm_uniform">SGM Uniform</option>
                  <option value="beta">Beta</option>
                  <option value="beta57">Beta57</option>
                  <option value="linear_quadratic">Linear Quadratic</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-gray-400">
                  Seed (-1 = Ngẫu nhiên)
                </label>
                <button
                  type="button"
                  onClick={() => setSeedInput('-1')}
                  className="text-[10px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  <RotateCcw size={10} />
                  Đặt -1 (Random)
                </button>
              </div>
              <input
                type="number"
                step={1}
                min={-1}
                value={seedInput}
                onChange={(e) => setSeedInput(e.target.value)}
                onBlur={() => {
                  const trimmed = seedInput.trim();
                  const num = Number(trimmed);
                  if (trimmed === '' || !Number.isInteger(num) || num < -1) {
                    setSeedInput('-1');
                  }
                }}
                placeholder="-1"
                className="w-full bg-black border border-gray-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
              />
              <span className="text-[10px] text-gray-500 block">
                Mặc định -1 để hệ thống tự chạy random; nhập số nguyên ≥ 0 nếu muốn cố định seed.
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[10px] font-bold text-gray-500 uppercase">
                  Base URL (Latent.moe)
                </label>
                <button
                  type="button"
                  onClick={() => setEndpointBaseUrl(DEFAULT_LATENT_BASE_URL)}
                  className="text-[10px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  <RotateCcw size={10} />
                  Khôi phục mặc định
                </button>
              </div>
              <input
                type="text"
                value={endpointBaseUrl}
                onChange={(e) => setEndpointBaseUrl(e.target.value)}
                onBlur={() => setEndpointBaseUrl((prev) => normalizeLatentBaseUrl(prev))}
                className="w-full bg-black border border-gray-800 rounded-lg px-3 py-1.5 text-xs text-gray-300 font-mono"
              />
            </div>

            <Button
              variant="primary"
              onClick={handleGeneratePrompt}
              disabled={isBusy}
              className="w-full py-3 mt-1 font-bold tracking-wider"
            >
              {isRefiningPrompt ? (
                <span className="flex items-center gap-2 justify-center">
                  <Spinner size="sm" /> Đang Thẩm Định Nội Dung Ảnh & Tạo Prompt...
                </span>
              ) : (
                <span className="flex items-center gap-2 justify-center">
                  <Sparkles size={16} /> Bước 1-2/3: Thẩm Định & Tạo Prompt Ảnh
                </span>
              )}
            </Button>
          </div>

          {/* Right Column: Audit Thinking, Editable Prompt, Step 3/3 Button, Result & Logs */}
          <div className="flex flex-col gap-3 bg-gray-900/60 p-4 rounded-2xl border border-gray-800">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-indigo-400 uppercase tracking-widest">
                [ Thẩm Định, Prompt & Tạo Ảnh ]
              </span>
              {currentJob && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-500/30">
                  {currentJob.status.toUpperCase()}
                </span>
              )}
            </div>

            {statusLabel && (
              <div className="px-3 py-2 bg-indigo-950/50 border border-indigo-500/30 text-indigo-200 text-xs rounded-xl">
                {statusLabel}
              </div>
            )}

            {errorMsg && (
              <div className="p-3 bg-red-950/80 border border-red-500 text-red-200 text-xs rounded-xl break-words">
                {errorMsg}
              </div>
            )}

            {/* Ô xem trước & chỉnh sửa trực tiếp Prompt thuần gửi Latent.moe (kể cả khi đang trống hoặc đã có nội dung) */}
            {(() => {
              const hasPrompt = Boolean(refinedPrompt.trim());
              const sendPreview = hasPrompt
                ? buildLatentMoeSendPrompt(qualityTags, refinedPrompt, undefined, {
                    userRequest,
                    characterAppearancesContext: injectCharacterAppearances ? characterAppearancesText : undefined,
                  })
                : null;
              const charCount = sendPreview ? sendPreview.finalPrompt.length : 0;
              return (
                <div
                  className={`space-y-1.5 p-3 rounded-xl border ${
                    hasPrompt
                      ? 'bg-black/70 border-emerald-500/40'
                      : 'bg-black/50 border-gray-800 focus-within:border-emerald-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold text-emerald-400 uppercase">
                      Prompt thuần gửi Latent.moe (Có thể chỉnh sửa / nhập trực tiếp):
                    </span>
                    <span
                      className={`text-[10px] font-mono flex-shrink-0 ${
                        sendPreview?.wasTruncated
                          ? 'text-amber-400'
                          : charCount >= 1200 && charCount <= 1600
                            ? 'text-emerald-400'
                            : 'text-gray-400'
                      }`}
                    >
                      {charCount}/1600 ký tự (mục tiêu 1200–1600)
                      {sendPreview?.wasTruncated
                        ? ` (gốc ${sendPreview.cleanLengthBeforeClip})`
                        : ''}
                    </span>
                  </div>
                  <textarea
                    rows={6}
                    value={refinedPrompt}
                    onChange={(e) => setRefinedPrompt(e.target.value)}
                    readOnly={isRefiningPrompt || isGeneratingImage}
                    placeholder='Chưa có Prompt. Nhấn nút "Bước 1-2/3: Thẩm Định & Tạo Prompt Ảnh" để AI tạo, hoặc nhập/dán trực tiếp Prompt tạo ảnh vào đây...'
                    className="w-full bg-transparent text-[11px] text-gray-200 font-mono outline-none resize-y min-h-[112px] max-h-60 placeholder:text-gray-500 leading-relaxed"
                  />
                  {sendPreview?.droppedPanelWarning && (
                    <div className="text-[10px] text-amber-400 font-medium">
                      {sendPreview.droppedPanelWarning}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Bước 3/3: Nút Tạo Ảnh thủ công */}
            <Button
              variant="primary"
              onClick={handleSubmitLatentMoeImage}
              disabled={isBusy || !refinedPrompt.trim()}
              className="w-full py-2.5 font-bold tracking-wider bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50"
            >
              {isGeneratingImage ? (
                <span className="flex items-center gap-2 justify-center">
                  <Spinner size="sm" /> {statusLabel || 'Đang gửi & render trên Latent.moe...'}
                </span>
              ) : (
                <span className="flex items-center gap-2 justify-center">
                  <ImageIcon size={16} /> Tạo Ảnh (Bước 3/3: Gửi sang Latent.moe)
                </span>
              )}
            </Button>

            <div className="flex-1 min-h-[220px] bg-black rounded-2xl border border-gray-800 flex items-center justify-center overflow-hidden relative">
              {isGeneratingImage && !imageUrl ? (
                <div className="flex flex-col items-center gap-3 px-4 text-center">
                  <Spinner size="lg" />
                  <span className="text-xs text-gray-400 animate-pulse">
                    {statusLabel || 'Latent.moe đang xử lý render ảnh...'}
                  </span>
                </div>
              ) : imageUrl ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-2 gap-2">
                  {transferredNotice && (
                    <div className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-emerald-950/60 border border-emerald-500/30 text-[11px] text-emerald-200">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <CheckCircle2 size={14} className="text-emerald-400 flex-shrink-0" />
                        <span className="truncate">{transferredNotice}</span>
                      </span>
                      <button
                        type="button"
                        onClick={onClose}
                        className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex-shrink-0 cursor-pointer"
                      >
                        Đóng
                      </button>
                    </div>
                  )}
                  <div className="relative group w-full flex-1 flex items-center justify-center">
                    <img
                      src={imageUrl}
                      alt="Generated from Latent.moe"
                      className="max-h-[320px] object-contain rounded-xl shadow-lg"
                      onError={() => {
                        if (!currentJob?.artworkId) return;
                        const directFallback = getLatentMoeDirectMediaUrl(
                          currentJob.artworkId,
                          endpointBaseUrl,
                          'preview'
                        );
                        if (imageUrl !== directFallback) {
                          appendLog('Proxy media không tải được, chuyển sang URL ảnh trực tiếp từ Latent.moe.');
                          setImageUrl(directFallback);
                        } else {
                          setErrorMsg(
                            `Không tải được ảnh xem trước từ proxy hoặc trình duyệt (Artwork ID: ${currentJob.artworkId}). Hãy bấm "Mở Ảnh Gốc ↗" hoặc mở trên latent.moe.`
                          );
                        }
                      }}
                    />
                    <a
                      href={imageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="absolute bottom-3 right-3 bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-3 py-1.5 rounded-lg shadow-md font-bold"
                    >
                      Mở Ảnh Gốc ↗
                    </a>
                  </div>
                </div>
              ) : (
                <div className="text-center text-gray-600 text-xs px-4">
                  {onImageGenerated
                    ? 'Sau khi kiểm tra Prompt ở trên, nhấn nút “Tạo Ảnh”. Ảnh tạo xong sẽ hiển thị xem trước tại đây và được chuyển ra nằm ở dưới nút Minh hoạ.'
                    : 'Sau khi kiểm tra Prompt ở trên, nhấn nút “Tạo Ảnh” để gửi lệnh sang Latent.moe.'}
                </div>
              )}
            </div>

            {/* Live Logs */}
            <div className="space-y-1">
              <span className="text-[10px] font-bold text-gray-500 uppercase">
                Nhật Ký Thực Thi (Logs):
              </span>
              <div className="h-28 bg-black rounded-xl p-2.5 overflow-y-auto font-mono text-[10px] text-gray-400 border border-gray-800 space-y-1">
                {logs.length === 0 ? (
                  <div>Chưa có hoạt động.</div>
                ) : (
                  logs.map((log, idx) => (
                    <div key={idx} className="text-emerald-400/90 break-words">
                      {log}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
