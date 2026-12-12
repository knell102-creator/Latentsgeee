import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Sparkles, X, Check } from 'lucide-react';
import { WorldSettings } from '../../../types';
import { VIETNAMESE } from '../../../constants';
import { useGame } from '../../../hooks/useGame';
import Button from '../../ui/Button';

interface PlayerPersonalitySectionProps {
  worldConfig?: WorldSettings | null;
}

const PERSONALITY_PRESETS = [
  'Bình tĩnh, lý trí',
  'Cẩn trọng, đa nghi',
  'Nhiệt huyết, trọng tình nghĩa',
  'Lãnh đạm, thực dụng',
  'Tùy hứng, cơ trí',
  'Chính trực, kiên định',
];

const PlayerPersonalitySection: React.FC<PlayerPersonalitySectionProps> = ({ worldConfig }) => {
  const { setKnowledgeBase, showNotification } = useGame();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [personalityDraft, setPersonalityDraft] = useState('');
  const [personalityCoreDraft, setPersonalityCoreDraft] = useState('');
  const [syncCoreWithPersonality, setSyncCoreWithPersonality] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentPersonality = worldConfig?.playerPersonality?.trim() || '';
  const currentCore = worldConfig?.playerPersonalityCore?.trim() || '';

  const openEditModal = () => {
    setPersonalityDraft(worldConfig?.playerPersonality || '');
    setPersonalityCoreDraft(worldConfig?.playerPersonalityCore || '');
    const isCurrentlySynced = !currentCore || currentCore === currentPersonality;
    setSyncCoreWithPersonality(isCurrentlySynced);
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (!isModalOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setIsModalOpen(false);
      }
    };
    document.addEventListener('keydown', handleEsc, true);
    return () => document.removeEventListener('keydown', handleEsc, true);
  }, [isModalOpen]);

  const handleAppendPreset = (preset: string) => {
    setErrorMsg(null);
    setPersonalityDraft((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return preset;
      const lower = trimmed.toLowerCase();
      if (lower.includes(preset.toLowerCase())) return prev;
      return `${trimmed}, ${preset.toLowerCase()}`;
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPersonality = personalityDraft.trim();
    if (!trimmedPersonality) {
      setErrorMsg('Vui lòng nhập tính cách nhân vật chính.');
      return;
    }

    if (!worldConfig) {
      showNotification('Không tìm thấy cấu hình thế giới để lưu tính cách.', 'error');
      return;
    }

    const nextCore = syncCoreWithPersonality
      ? trimmedPersonality
      : personalityCoreDraft.trim();

    setKnowledgeBase((prev) => {
      if (!prev.worldConfig) return prev;
      return {
        ...prev,
        worldConfig: {
          ...prev.worldConfig,
          playerPersonality: trimmedPersonality,
          playerPersonalityCore: nextCore,
        },
      };
    });

    setIsModalOpen(false);
    showNotification('Đã cập nhật tính cách nhân vật chính!', 'success');
  };

  const modalNode = isModalOpen && typeof document !== 'undefined'
    ? createPortal(
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[10050] p-3 sm:p-4"
          onClick={() => setIsModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-mc-personality-title"
        >
          <div
            className="bg-gray-900 border border-indigo-500/50 rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col text-gray-100 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center p-4 border-b border-gray-700 bg-gray-950/80">
              <h2
                id="edit-mc-personality-title"
                className="text-base sm:text-lg font-bold text-amber-400 uppercase tracking-wide flex items-center gap-2"
              >
                <Pencil className="w-4 h-4 text-indigo-400" />
                Chỉnh Sửa Tính Cách Nhân Vật
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label={VIETNAMESE.closeButton}
                className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-gray-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-4 space-y-4 overflow-y-auto custom-scrollbar">
              <div>
                <label
                  htmlFor="mc-personality-textarea"
                  className="block text-sm font-semibold text-indigo-300 mb-1.5"
                >
                  {VIETNAMESE.personality} nhân vật chính:
                </label>
                <textarea
                  id="mc-personality-textarea"
                  rows={4}
                  value={personalityDraft}
                  onChange={(e) => {
                    setPersonalityDraft(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="Ví dụ: Điềm tĩnh, cẩn trọng, trọng tình nghĩa nhưng quyết đoán trước kẻ địch..."
                  className="w-full rounded-lg bg-gray-950 border border-gray-700 focus:border-indigo-400 focus:outline-none p-3 text-sm text-gray-100 placeholder-gray-500 resize-y"
                  autoFocus
                />
                {errorMsg && (
                  <p className="mt-1.5 text-xs text-red-400 font-medium">{errorMsg}</p>
                )}
              </div>

              <div>
                <div className="text-xs font-semibold text-gray-400 mb-1.5 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Gợi ý ghép nhanh:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PERSONALITY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleAppendPreset(preset)}
                      className="text-xs px-2.5 py-1 rounded-md bg-gray-800 hover:bg-indigo-900/60 text-indigo-200 border border-gray-700 hover:border-indigo-500/60 transition-colors"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-gray-800/50 border border-gray-700/70 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={syncCoreWithPersonality}
                    onChange={(e) => setSyncCoreWithPersonality(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-gray-600 bg-gray-900 text-indigo-500 focus:ring-indigo-500"
                  />
                  <span className="text-xs text-gray-300 leading-relaxed">
                    Đồng bộ <strong className="text-indigo-300">Tính cách cốt lõi (Core)</strong> theo nội dung trên để AI giữ vững bản tính nhân vật xuyên suốt truyện.
                  </span>
                </label>

                {!syncCoreWithPersonality && (
                  <div>
                    <label
                      htmlFor="mc-personality-core-textarea"
                      className="block text-xs font-semibold text-indigo-300 mb-1"
                    >
                      Tính cách cốt lõi (Core - tùy chỉnh riêng):
                    </label>
                    <textarea
                      id="mc-personality-core-textarea"
                      rows={2}
                      value={personalityCoreDraft}
                      onChange={(e) => setPersonalityCoreDraft(e.target.value)}
                      placeholder="Nhập bản chất cốt lõi bất biến của nhân vật chính..."
                      className="w-full rounded-lg bg-gray-950 border border-gray-700 focus:border-indigo-400 focus:outline-none p-2.5 text-xs text-gray-100 placeholder-gray-500 resize-y"
                    />
                  </div>
                )}
              </div>

              <p className="text-[11px] text-gray-400 italic">
                * Thay đổi sẽ được lưu vào dữ liệu game hiện tại và áp dụng ngay từ lượt chơi tiếp theo.
              </p>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-800">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsModalOpen(false)}
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  className="flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  Lưu Thay Đổi
                </Button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <>
      <div className="mt-1 p-2.5 rounded-lg bg-gray-900/50 border border-gray-700/70">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-sm font-semibold text-indigo-300">
            {VIETNAMESE.personality}:
          </span>
          <button
            type="button"
            onClick={openEditModal}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-indigo-900/50 hover:bg-indigo-800/70 text-indigo-200 border border-indigo-500/40 transition-colors cursor-pointer"
            title="Chỉnh sửa tính cách nhân vật chính"
          >
            <Pencil className="w-3 h-3" />
            <span>Chỉnh sửa</span>
          </button>
        </div>
        <p className="text-sm text-gray-200 whitespace-pre-wrap break-words leading-relaxed">
          {currentPersonality || (
            <span className="italic text-gray-400">Chưa thiết lập</span>
          )}
        </p>
        {currentCore && currentCore !== currentPersonality && (
          <p className="mt-1.5 pt-1.5 border-t border-gray-700/50 text-xs text-gray-400 whitespace-pre-wrap break-words">
            <span className="text-indigo-300/90 font-medium">Cốt lõi: </span>
            {currentCore}
          </p>
        )}
      </div>
      {modalNode}
    </>
  );
};

export default PlayerPersonalitySection;
