import React from 'react';
import { ApiProtocolMode } from '../types';
import { resolveModelApiProtocol } from '../services/ai/apiProtocolRouter';

interface ApiProtocolControlsProps {
  value: ApiProtocolMode;
  onChange: (mode: ApiProtocolMode) => void;
  selectedModels: {
    story: string;
    economy: string;
    combat: string;
  };
}

export const ModelProtocolBadge: React.FC<{
  modelId: string;
  protocolMode: ApiProtocolMode;
}> = ({ modelId, protocolMode }) => {
  const resolved = resolveModelApiProtocol(modelId, protocolMode);
  const isV1 = resolved === 'v1';

  return (
    <div className="mt-1.5 space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="text-gray-400">Giao thức định tuyến:</span>
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded font-mono font-semibold border ${
            isV1
              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/50'
              : 'bg-sky-950/70 text-sky-300 border-sky-500/50'
          }`}
        >
          {isV1 ? '/v1 (OpenAI)' : '/v1beta (Google)'}
        </span>
        {isV1 && (
          <span className="text-[10px] text-emerald-300/90 font-mono">
            (Thinking Adapter: BẬT)
          </span>
        )}
      </div>
      {isV1 && (
        <p className="text-[10px] text-amber-300/85 leading-snug">
          Đã ánh xạ Thinking sang <span className="font-mono">reasoning_effort</span>. Nếu proxy ngoài không hỗ trợ hoặc model bị kẹt suy nghĩ, hãy chuyển giao thức sang <span className="font-mono text-sky-300">v1beta</span>.
        </p>
      )}
    </div>
  );
};

export const ApiProtocolControls: React.FC<ApiProtocolControlsProps> = ({
  value,
  onChange,
  selectedModels,
}) => {
  const currentMode: ApiProtocolMode = value || 'auto';

  const storyResolved = resolveModelApiProtocol(selectedModels.story, currentMode);
  const economyResolved = resolveModelApiProtocol(selectedModels.economy, currentMode);
  const combatResolved = resolveModelApiProtocol(selectedModels.combat, currentMode);

  const buttons: {
    id: ApiProtocolMode;
    label: string;
    subLabel: string;
    activeClass: string;
  }[] = [
    {
      id: 'v1',
      label: 'V1',
      subLabel: '/v1 (OpenAI)',
      activeClass: 'bg-emerald-600/30 border-emerald-400 text-emerald-200 shadow-sm shadow-emerald-900/40',
    },
    {
      id: 'v1beta',
      label: 'v1beta',
      subLabel: '/v1beta (Google)',
      activeClass: 'bg-sky-600/30 border-sky-400 text-sky-200 shadow-sm shadow-sky-900/40',
    },
    {
      id: 'auto',
      label: 'Tự động',
      subLabel: '5 model → /v1',
      activeClass: 'bg-indigo-600/35 border-indigo-400 text-indigo-200 shadow-sm shadow-indigo-900/40',
    },
  ];

  return (
    <div className="mt-4 p-4 bg-gray-800/60 rounded-lg border border-gray-700 space-y-3">
      <div>
        <div className="text-sm font-medium text-gray-200">
          Giao thức gọi Model (API Protocol)
        </div>
        <p className="text-xs text-gray-400 mt-0.5">
          Chuyển đổi định tuyến quản lý model giữa chuẩn Google (<span className="font-mono text-sky-300">/v1beta</span>) và chuẩn OpenAI (<span className="font-mono text-emerald-300">/v1</span>).
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {buttons.map((btn) => {
          const isActive = currentMode === btn.id;
          return (
            <button
              key={btn.id}
              type="button"
              onClick={() => onChange(btn.id)}
              className={`px-3 py-2.5 rounded-lg border text-center transition-all cursor-pointer ${
                isActive
                  ? btn.activeClass
                  : 'bg-gray-900/70 border-gray-700 text-gray-300 hover:bg-gray-700/60 hover:border-gray-500'
              }`}
              aria-pressed={isActive}
            >
              <div className="text-sm font-semibold">{btn.label}</div>
              <div className="text-[11px] opacity-85 font-mono mt-0.5">{btn.subLabel}</div>
            </button>
          );
        })}
      </div>

      <div className="p-2.5 rounded bg-gray-900/65 border border-gray-700/80 text-[11px] text-gray-300 space-y-1 leading-relaxed">
        {currentMode === 'v1' && (
          <p>
            Đang chọn <strong className="text-emerald-300">V1</strong>: Toàn bộ các model (kể cả fallback) đều được gửi qua định dạng <span className="font-mono text-emerald-300">/v1</span> (OpenAI).
          </p>
        )}
        {currentMode === 'v1beta' && (
          <p>
            Đang chọn <strong className="text-sky-300">v1beta</strong>: Toàn bộ các model đều được gửi qua chuẩn <span className="font-mono text-sky-300">/v1beta</span> (Google Native).
          </p>
        )}
        {currentMode === 'auto' && (
          <p>
            Đang chọn <strong className="text-indigo-300">Tự động</strong>: Ưu tiên <span className="font-mono text-emerald-300">/v1</span> cho 5 model (<span className="font-mono">gemini-4-hydrogen, gemini-3.8-flash, gemini-3.7-flash, gemini-3.6-flash, gemini-3.5-flash</span>) và tự động lùi về <span className="font-mono text-sky-300">/v1beta</span> nếu luồng /v1 rỗng. Toàn bộ các model khác áp dụng <span className="font-mono text-sky-300">/v1beta</span>.
          </p>
        )}

        <div className="pt-1 border-t border-gray-800 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
          <span>
            Cốt truyện: <strong className={storyResolved === 'v1' ? 'text-emerald-300 font-mono' : 'text-sky-300 font-mono'}>/{storyResolved}</strong>
            {storyResolved === 'v1' && (
              <span className="text-emerald-400/90 ml-1">
                {currentMode === 'auto' ? '(Auto-Fallback -> /v1beta)' : '(Thinking Adapter: BẬT)'}
              </span>
            )}
          </span>
          <span>
            Kinh tế: <strong className={economyResolved === 'v1' ? 'text-emerald-300 font-mono' : 'text-sky-300 font-mono'}>/{economyResolved}</strong>
          </span>
          <span>
            Chiến đấu: <strong className={combatResolved === 'v1' ? 'text-emerald-300 font-mono' : 'text-sky-300 font-mono'}>/{combatResolved}</strong>
          </span>
        </div>
        {(storyResolved === 'v1' || economyResolved === 'v1' || combatResolved === 'v1') && (
          <p className="text-[10px] text-amber-300/85 pt-0.5">
            Lưu ý: Khi chạy <span className="font-mono">/v1</span>, tham số Thinking được ánh xạ qua <span className="font-mono">reasoning_effort</span>. Ở chế độ Tự động (Key Hệ Thống/Cá Nhân), hệ thống tự chuyển sang <span className="font-mono text-sky-300">/v1beta</span> ngay trong lượt nếu luồng /v1 rỗng.
          </p>
        )}
      </div>
    </div>
  );
};
