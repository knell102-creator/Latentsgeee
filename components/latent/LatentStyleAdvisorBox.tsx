import React, { useState, useRef, useEffect } from 'react';
import {
  Wand2,
  Upload,
  FileText,
  Image as ImageIcon,
  X,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from 'lucide-react';
import Button from '../ui/Button';
import Spinner from '../ui/Spinner';
import { processFile, ProcessedFile } from '../../services/fileProcessorService';
import { analyzeStyleWithAdvisor } from '../../services/latentStyleAdvisorService';
import type { ApiConfig } from '../../types';

interface LatentStyleAdvisorBoxProps {
  disabled: boolean;
  currentQualityTags: string;
  currentNegativePrompt: string;
  selectedModel: string;
  selectedThinkingLevel?: string;
  apiSettingsOverride?: ApiConfig;
  lastStyleNote: string;
  onApplyStyle: (payload: {
    qualityTags: string;
    negativePrompt: string;
    styleSummary: string;
  }) => void;
  onLog: (message: string) => void;
  onError: (message: string) => void;
  resetSignal?: number;
}

const MAX_FILES_ALLOWED = 4;

export const LatentStyleAdvisorBox: React.FC<LatentStyleAdvisorBoxProps> = ({
  disabled,
  currentQualityTags,
  currentNegativePrompt,
  selectedModel,
  selectedThinkingLevel,
  apiSettingsOverride,
  lastStyleNote,
  onApplyStyle,
  onLog,
  onError,
  resetSignal = 0,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(true);
  const [advisorInstruction, setAdvisorInstruction] = useState<string>('');
  const [attachedFiles, setAttachedFiles] = useState<ProcessedFile[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!resetSignal) return;
    abortControllerRef.current?.abort();
    setIsAnalyzing(false);
    setAdvisorInstruction('');
    setAttachedFiles([]);
  }, [resetSignal]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const incoming: File[] = Array.from(fileList);
    e.target.value = '';

    const nextFiles: ProcessedFile[] = [];
    for (const file of incoming) {
      if (attachedFiles.length + nextFiles.length >= MAX_FILES_ALLOWED) {
        onError(`Cố Vấn Hỗ Trợ chỉ nhận tối đa ${MAX_FILES_ALLOWED} tệp tham khảo cùng lúc.`);
        break;
      }

      const isImage = file.type.startsWith('image/');
      const isTxt = file.type === 'text/plain' || /\.txt$/i.test(file.name);

      if (!isImage && !isTxt) {
        onError(`Tệp "${file.name}" không được hỗ trợ. Vui lòng chỉ chọn ảnh hoặc file .txt.`);
        continue;
      }

      try {
        const processed = await processFile(file);
        if (!isImage && (!processed.textContent || !processed.textContent.trim())) {
          onError(`Tệp văn bản "${file.name}" đang bị rỗng.`);
          continue;
        }
        nextFiles.push(processed);
      } catch (err: any) {
        onError(`Không thể đọc tệp "${file.name}": ${err?.message || String(err)}`);
      }
    }

    if (nextFiles.length > 0) {
      setAttachedFiles((prev) => [...prev, ...nextFiles]);
      onError('');
      onLog(
        `Cố Vấn Hỗ Trợ: Đã nạp ${nextFiles.length} tệp (${nextFiles.map((f) => f.name).join(', ')}).`
      );
    }
  };

  const handleRemoveFile = (index: number) => {
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAnalyzeStyle = async () => {
    if (attachedFiles.length === 0 && !advisorInstruction.trim()) {
      onError('Vui lòng chọn ít nhất 1 file ảnh / file .txt hoặc nhập yêu cầu trong ô Cố Vấn Hỗ Trợ.');
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsAnalyzing(true);
    onError('');
    onLog(
      `Bắt đầu Cố Vấn Hỗ Trợ phân tích ${attachedFiles.length} tệp tham khảo (model ưu tiên: ${selectedModel || 'auto'})...`
    );

    try {
      const result = await analyzeStyleWithAdvisor(
        {
          userInstruction: advisorInstruction,
          files: attachedFiles,
          currentQualityTags,
          currentNegativePrompt,
          selectedModel,
          thinkingLevel: selectedThinkingLevel,
          apiSettingsOverride,
          signal: controller.signal,
        },
        (meta) => {
          onLog(
            `${meta.sourceLabel} | api key #${meta.apiKeyIndex} : ${meta.model} : ${meta.duration} : ${meta.purpose} : services/latentStyleAdvisorService.ts`
          );
        }
      );

      onApplyStyle({
        qualityTags: result.qualityTags,
        negativePrompt: result.negativePrompt,
        styleSummary: result.styleSummary,
      });
      onLog(`Cố Vấn Hỗ Trợ hoàn tất: ${result.styleSummary}`);
    } catch (err: any) {
      const msg = err?.message || 'Lỗi không xác định khi Cố Vấn Hỗ Trợ phân tích phong cách.';
      onError(msg);
      onLog(`Lỗi Cố Vấn Hỗ Trợ: ${msg}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="border border-cyan-500/35 rounded-2xl bg-cyan-950/15 overflow-hidden">
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-cyan-950/30 hover:bg-cyan-950/45 transition-colors text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Wand2 size={14} className="text-cyan-400 flex-shrink-0" />
          <span className="text-xs font-bold text-cyan-300 uppercase tracking-wider truncate">
            Cố Vấn Hỗ Trợ (Nạp Ảnh / .TXT → Đổi Phong Cách Vẽ)
          </span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {attachedFiles.length > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-900/60 text-cyan-200 border border-cyan-500/30">
              {attachedFiles.length} tệp
            </span>
          )}
          {isExpanded ? (
            <ChevronUp size={14} className="text-cyan-300" />
          ) : (
            <ChevronDown size={14} className="text-cyan-300" />
          )}
        </div>
      </button>

      {isExpanded && (
        <div className="p-3 space-y-2.5">
          <p className="text-[11px] text-cyan-100/75 leading-relaxed">
            Tải lên ảnh mẫu hoặc file <span className="font-mono text-cyan-300">.txt</span> chứa từ khóa/mô tả phong cách. AI sẽ tự động phân tích và chỉnh lại cả hai ô{' '}
            <span className="text-emerald-300 font-semibold">Từ Khoá Tăng Chất Lượng</span> và{' '}
            <span className="text-rose-300 font-semibold">Từ Khoá Phủ Định (UC)</span> để vẽ ảnh tương đồng phong cách bạn muốn.
          </p>

          <textarea
            rows={2}
            value={advisorInstruction}
            onChange={(e) => setAdvisorInstruction(e.target.value)}
            disabled={disabled || isAnalyzing}
            placeholder="Ghi chú thêm cho Cố Vấn (tùy chọn): VD: Giữ nét vẽ anime cel-shaded như ảnh mẫu, hoặc tăng độ u tối kiểu sơn dầu..."
            className="w-full bg-black/90 border border-cyan-500/30 rounded-xl p-2.5 text-xs text-white focus:border-cyan-400 outline-none resize-y"
          />

          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.txt,text/plain"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled || isAnalyzing || attachedFiles.length >= MAX_FILES_ALLOWED}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-900/40 hover:bg-cyan-800/50 border border-cyan-500/40 text-xs font-semibold text-cyan-200 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Upload size={13} />
              Chọn Ảnh / File .TXT ({attachedFiles.length}/{MAX_FILES_ALLOWED})
            </button>
          </div>

          {attachedFiles.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {attachedFiles.map((file, idx) => {
                const isImage = file.mimeType.startsWith('image/');
                return (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center gap-2 p-2 rounded-xl bg-black/80 border border-gray-800 relative group"
                  >
                    {isImage && file.previewUrl ? (
                      <img
                        src={file.previewUrl}
                        alt={file.name}
                        className="w-11 h-11 rounded-lg object-cover border border-cyan-500/30 flex-shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-lg bg-cyan-950/60 border border-cyan-500/30 flex items-center justify-center flex-shrink-0">
                        <FileText size={18} className="text-cyan-300" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 text-[11px] font-semibold text-gray-200 truncate">
                        {isImage ? (
                          <ImageIcon size={11} className="text-cyan-400 flex-shrink-0" />
                        ) : (
                          <FileText size={11} className="text-amber-300 flex-shrink-0" />
                        )}
                        <span className="truncate">{file.name}</span>
                      </div>
                      <div className="text-[10px] text-gray-400 font-mono truncate">
                        {isImage
                          ? `${Math.max(1, Math.round(file.size / 1024))} KB • Ảnh mẫu`
                          : `${(file.textContent || '').trim().length} ký tự • TXT`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveFile(idx)}
                      disabled={disabled || isAnalyzing}
                      title="Xóa tệp này"
                      className="p-1 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-rose-950/40 transition-colors cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <Button
            variant="secondary"
            onClick={handleAnalyzeStyle}
            disabled={disabled || isAnalyzing || (attachedFiles.length === 0 && !advisorInstruction.trim())}
            className="w-full py-2 text-xs font-bold tracking-wide border border-cyan-500/40 bg-cyan-700/30 hover:bg-cyan-600/40 text-cyan-100"
          >
            {isAnalyzing ? (
              <span className="flex items-center gap-2 justify-center">
                <Spinner size="sm" /> Cố Vấn Đang Phân Tích Phong Cách & Cập Nhật Từ Khoá...
              </span>
            ) : (
              <span className="flex items-center gap-2 justify-center">
                <Sparkles size={14} /> Phân Tích & Cập Nhật Từ Khoá Chất Lượng + UC
              </span>
            )}
          </Button>

          {lastStyleNote && (
            <div className="p-2 rounded-xl bg-black/70 border border-cyan-500/25 text-[11px] text-cyan-200/90 leading-relaxed">
              <span className="font-bold text-cyan-400">Phong cách Cố Vấn đang áp dụng: </span>
              {lastStyleNote}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
