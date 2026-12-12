import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Sparkles, X, Check } from 'lucide-react';
import { KnowledgeBase, PersonBase } from '../../../types';
import { VIETNAMESE } from '../../../constants';
import { useGame } from '../../../hooks/useGame';
import Button from '../../ui/Button';
import { resolveHardNpcPersonality } from '../../../prompts/npcPersonalityRules';

export type EditableNpcEntityType = 'npc' | 'wife' | 'slave' | 'prisoner' | 'companion';

interface NpcPersonalityEditSectionProps {
  person: Partial<PersonBase> & { id: string; name: string };
  entityType: EditableNpcEntityType;
}

const NPC_PERSONALITY_PRESETS = [
  'Hiền lành, trọng tình nghĩa',
  'Chính trực, kiên định',
  'Lạnh lùng, kiêu ngạo',
  'Nhiệt huyết, thẳng thắn',
  'Mưu trí, cẩn trọng',
  'Trung thành, tận tụy',
  'Dịu dàng, chung thủy',
  'Dâm đãng, quyến rũ',
];

const parsePersonalityInputToTraits = (raw: string): string[] => {
  return raw
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
};

const NpcPersonalityEditSection: React.FC<NpcPersonalityEditSectionProps> = ({
  person,
  entityType,
}) => {
  const { setKnowledgeBase, showNotification } = useGame();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentPersonality = resolveHardNpcPersonality(person);

  const openEditModal = () => {
    setDraft(currentPersonality);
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

  const parsedTraitsPreview = useMemo(() => parsePersonalityInputToTraits(draft), [draft]);

  const handleAppendPreset = (preset: string) => {
    setErrorMsg(null);
    setDraft((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return preset;
      if (trimmed.toLowerCase().includes(preset.toLowerCase())) return prev;
      return `${trimmed}, ${preset.toLowerCase()}`;
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const traits = parsePersonalityInputToTraits(draft);
    if (traits.length === 0) {
      setErrorMsg(`Vui lòng nhập tính cách cho ${person.name}.`);
      return;
    }

    const joinedPersonality = traits.join(', ');

    setKnowledgeBase((prevKb: KnowledgeBase) => {
      const nextKb: KnowledgeBase = JSON.parse(JSON.stringify(prevKb));

      const applyPersonalityUpdate = (target: any) => {
        if (!target) return;
        target.personalityTraits = [...traits];
        target.personality = joinedPersonality;
      };

      const updateMatchingInList = (list: any[] | undefined) => {
        if (!Array.isArray(list)) return;
        list.forEach((item) => {
          if (item && item.id === person.id) {
            applyPersonalityUpdate(item);
          }
        });
      };

      updateMatchingInList(nextKb.discoveredNPCs);
      updateMatchingInList(nextKb.wives);
      updateMatchingInList(nextKb.slaves);
      updateMatchingInList(nextKb.prisoners);
      updateMatchingInList(nextKb.companions);

      if (nextKb.master && nextKb.master.id === person.id) {
        applyPersonalityUpdate(nextKb.master);
      }

      return nextKb;
    });

    setIsModalOpen(false);
    showNotification(
      `Đã cập nhật tính cách bản nguyên cho ${person.name} (${entityType.toUpperCase()})!`,
      'success'
    );
  };

  const modalNode = isModalOpen && typeof document !== 'undefined'
    ? createPortal(
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[10050] p-3 sm:p-4"
          onClick={() => setIsModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-npc-personality-title"
        >
          <div
            className="bg-gray-900 border border-indigo-500/50 rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col text-gray-100 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center p-4 border-b border-gray-700 bg-gray-950/80">
              <h2
                id="edit-npc-personality-title"
                className="text-base sm:text-lg font-bold text-amber-400 uppercase tracking-wide flex items-center gap-2 truncate"
              >
                <Pencil className="w-4 h-4 text-indigo-400 flex-shrink-0" />
                <span className="truncate">Chỉnh Sửa Tính Cách: {person.name}</span>
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label={VIETNAMESE.closeButton}
                className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-gray-800 transition-colors flex-shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-4 space-y-4 overflow-y-auto custom-scrollbar">
              <div>
                <label
                  htmlFor="npc-personality-textarea"
                  className="block text-sm font-semibold text-indigo-300 mb-1.5"
                >
                  {VIETNAMESE.personality} bản nguyên của {person.name}:
                </label>
                <textarea
                  id="npc-personality-textarea"
                  rows={4}
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="Nhập các nét tính cách ngăn cách bởi dấu phẩy. Ví dụ: Dịu dàng, chính trực, trọng tình nghĩa, kiên định..."
                  className="w-full rounded-lg bg-gray-950 border border-gray-700 focus:border-indigo-400 focus:outline-none p-3 text-sm text-gray-100 placeholder-gray-500 resize-y"
                  autoFocus
                />
                {errorMsg && (
                  <p className="mt-1.5 text-xs text-red-400 font-medium">{errorMsg}</p>
                )}
              </div>

              {parsedTraitsPreview.length > 0 && (
                <div className="p-2.5 rounded-lg bg-gray-800/40 border border-gray-700/60">
                  <div className="text-[11px] font-semibold text-gray-400 mb-1.5">
                    Danh sách nét tính cách sẽ lưu ({parsedTraitsPreview.length}):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {parsedTraitsPreview.map((trait, idx) => (
                      <span
                        key={`${trait}-${idx}`}
                        className="text-xs px-2 py-0.5 rounded bg-indigo-950/70 text-indigo-200 border border-indigo-500/30"
                      >
                        {trait}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="text-xs font-semibold text-gray-400 mb-1.5 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Gợi ý ghép nhanh:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {NPC_PERSONALITY_PRESETS.map((preset) => (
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

              <p className="text-[11px] text-gray-400 italic leading-relaxed">
                * Thanh tra Heimdall sẽ khóa tính cách này làm <strong>bản nguyên thật</strong> của {person.name} ngay từ lượt tiếp theo, bỏ qua tính cách cũ trong lịch sử và không biến thành diễn xuất hay vỏ bọc.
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
      <div className="mt-1 p-2.5 rounded-lg bg-gray-800/50 border border-gray-700/70">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-gray-400 text-xs sm:text-sm font-medium">
            {VIETNAMESE.personality}:
          </span>
          <button
            type="button"
            onClick={openEditModal}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-indigo-900/50 hover:bg-indigo-800/70 text-indigo-200 border border-indigo-500/40 transition-colors cursor-pointer"
            title={`Chỉnh sửa tính cách của ${person.name}`}
          >
            <Pencil className="w-3 h-3" />
            <span>Chỉnh sửa</span>
          </button>
        </div>
        <p className="font-semibold text-sm text-gray-100 whitespace-pre-wrap break-words leading-relaxed">
          {currentPersonality || (
            <span className="italic font-normal text-gray-400">Chưa thiết lập</span>
          )}
        </p>
      </div>
      {modalNode}
    </>
  );
};

export default NpcPersonalityEditSection;
