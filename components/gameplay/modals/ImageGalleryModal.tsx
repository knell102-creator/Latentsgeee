import React, { useState, useMemo } from 'react';
import { GameMessage } from '../../../types';
import { X, Images, Download, Maximize2, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface ImageGalleryModalProps {
  isOpen: boolean;
  onClose: () => void;
  gameMessages: GameMessage[];
  onRemoveIllustration?: (messageId: string, illustrationId: string) => void;
  onJumpToTurn?: (turnNumber: number) => void;
}

export const ImageGalleryModal: React.FC<ImageGalleryModalProps> = ({
  isOpen,
  onClose,
  gameMessages,
  onRemoveIllustration,
  onJumpToTurn,
}) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Gom toàn bộ ảnh từ các tin nhắn/lượt chơi
  const allImages = useMemo(() => {
    const list: {
      id: string;
      imageUrl: string;
      prompt: string;
      seed?: number;
      createdAt: number;
      turnNumber: number;
      messageId: string;
    }[] = [];

    if (!Array.isArray(gameMessages)) return list;

    for (const msg of gameMessages) {
      if (msg && Array.isArray(msg.illustrations) && msg.illustrations.length > 0) {
        for (const illust of msg.illustrations) {
          if (illust && illust.imageUrl) {
            list.push({
              id: illust.id,
              imageUrl: illust.imageUrl,
              prompt: illust.prompt || '',
              seed: illust.seed,
              createdAt: illust.createdAt || Date.now(),
              turnNumber: msg.turnNumber || 1,
              messageId: msg.id,
            });
          }
        }
      }
    }

    // Sắp xếp mới nhất lên đầu
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }, [gameMessages]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="bg-slate-950 border border-slate-700/80 rounded-2xl w-full max-w-4xl h-[88vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <header className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/80">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30">
              <Images size={20} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                Kho Ảnh Minh Hoạ
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 text-xs font-mono font-semibold">
                  {allImages.length} ảnh
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Lưu trữ toàn bộ ảnh minh hoạ được tạo qua các lượt chơi
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-800 rounded-full text-slate-400 hover:text-white transition-colors cursor-pointer"
            title="Đóng"
          >
            <X size={22} />
          </button>
        </header>

        {/* Gallery Grid */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 custom-scrollbar">
          {allImages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 space-y-3 py-16">
              <div className="p-4 rounded-full bg-slate-900 text-slate-600 border border-slate-800">
                <Images size={48} />
              </div>
              <p className="text-sm font-medium">Chưa có bức ảnh minh hoạ nào trong kho.</p>
              <p className="text-xs text-slate-500 max-w-sm">
                Hãy sử dụng nút "Minh hoạ" tại các lượt truyện để tạo và lưu lại ảnh minh hoạ gắn liền với diễn biến.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {allImages.map((img) => (
                <div
                  key={img.id}
                  className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden flex flex-col group hover:border-indigo-500/40 transition-all shadow-md"
                >
                  <div className="relative aspect-video bg-black/60 overflow-hidden cursor-pointer" onClick={() => setPreviewUrl(img.imageUrl)}>
                    <img
                      src={img.imageUrl}
                      alt={`Minh hoạ Lượt ${img.turnNumber}`}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 backdrop-blur text-[11px] font-bold text-indigo-300 border border-white/10">
                      Lượt {img.turnNumber}
                    </div>
                    {img.seed !== undefined && img.seed >= 0 && (
                      <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/70 backdrop-blur text-[10px] font-mono text-slate-300 border border-white/10">
                        Seed: {img.seed}
                      </div>
                    )}
                  </div>

                  <div className="p-3 flex flex-col flex-1 justify-between gap-2.5">
                    <p className="text-[11px] text-slate-300 line-clamp-2 font-mono" title={img.prompt}>
                      {img.prompt || '(Không có prompt)'}
                    </p>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-[11px]">
                      {onJumpToTurn ? (
                        <button
                          type="button"
                          onClick={() => {
                            onJumpToTurn(img.turnNumber);
                            onClose();
                          }}
                          className="text-indigo-400 hover:text-indigo-300 font-medium underline cursor-pointer"
                        >
                          Đi tới Lượt {img.turnNumber}
                        </button>
                      ) : (
                        <span className="text-slate-500">
                          {new Date(img.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewUrl(img.imageUrl)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                          title="Phóng to ảnh"
                        >
                          <Maximize2 size={13} />
                        </button>
                        <a
                          href={img.imageUrl}
                          download={`Minh_hoa_Luot_${img.turnNumber}_${img.id}.png`}
                          className="p-1.5 rounded-lg bg-indigo-950/80 hover:bg-indigo-700/60 text-indigo-200 border border-indigo-500/30 transition-colors"
                          title="Tải ảnh"
                        >
                          <Download size={13} />
                        </a>
                        {onRemoveIllustration && (
                          <button
                            type="button"
                            onClick={() => onRemoveIllustration(img.messageId, img.id)}
                            className="p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-500/30 transition-colors cursor-pointer"
                            title="Xóa ảnh khỏi kho"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </motion.div>

      {/* Lightbox Preview Modal */}
      <AnimatePresence>
        {previewUrl && (
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/90 backdrop-blur-xl cursor-zoom-out"
            onClick={() => setPreviewUrl(null)}
          >
            <div className="relative max-w-5xl max-h-[90vh] overflow-hidden rounded-xl border border-white/10 shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <img src={previewUrl} alt="Phóng to" className="max-w-full max-h-[85vh] object-contain rounded-xl" />
              <div className="absolute top-3 right-3 flex items-center gap-2">
                <a
                  href={previewUrl}
                  download="Minh_hoa_Full.png"
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg"
                >
                  <Download size={14} /> Tải ảnh
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewUrl(null)}
                  className="p-1.5 rounded-lg bg-black/70 hover:bg-black text-white border border-white/20 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
