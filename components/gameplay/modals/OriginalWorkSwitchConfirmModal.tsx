import React from 'react';
import Modal from '../../ui/Modal';
import Button from '../../ui/Button';

interface OriginalWorkSwitchConfirmModalProps {
    isOpen: boolean;
    fromWork: string;
    toWork: string;
    hasExistingEvents: boolean;
    isGenerating?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

export const OriginalWorkSwitchConfirmModal: React.FC<OriginalWorkSwitchConfirmModalProps> = ({
    isOpen,
    fromWork,
    toWork,
    hasExistingEvents,
    isGenerating = false,
    onConfirm,
    onCancel
}) => {
    return (
        <Modal
            isOpen={isOpen}
            onClose={isGenerating ? () => {} : onCancel}
            title="Xác nhận đổi nguyên tác & dòng thời gian"
            maxWidth="max-w-lg"
            hideDefaultFooter={true}
        >
            <div className="space-y-4 text-left">
                <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/60 text-amber-100 text-xs leading-relaxed space-y-2">
                    <p className="font-bold text-amber-300 uppercase tracking-wider">
                        Cảnh báo thay đổi hoàn toàn dòng thời gian
                    </p>
                    <p>
                        Dòng thời gian sắp tới sẽ <span className="font-bold text-white">đổi hoàn toàn</span> theo nguyên tác mới{' '}
                        <span className="font-bold text-indigo-300">"{toWork}"</span>
                        {fromWork ? (
                            <>
                                {' '}(thay cho <span className="font-semibold text-gray-300">"{fromWork}"</span>)
                            </>
                        ) : null}
                        .
                    </p>
                    <ul className="list-disc pl-4 space-y-1 text-gray-200">
                        <li>
                            {hasExistingEvents
                                ? 'Toàn bộ các mốc sự kiện hiện tại sẽ bị thay thế bằng 10 sự kiện đầu tiên theo cơ chế Cuộc Phiêu Lưu Mới.'
                                : 'Hệ thống sẽ khởi tạo ngay 10 sự kiện đầu tiên của nguyên tác này theo cơ chế Cuộc Phiêu Lưu Mới.'}
                        </li>
                        <li>
                            Ở <span className="font-semibold text-emerald-300">lần bấm Gửi tiếp theo</span>, AI sẽ tự động nhận yêu cầu chuyển đổi vũ trụ sang{' '}
                            <span className="font-semibold text-indigo-300">"{toWork}"</span> (chỉ gửi 1 lần duy nhất).
                        </li>
                    </ul>
                </div>

                <p className="text-sm text-gray-200 font-medium">
                    Bạn có chấp nhận thực hiện thay đổi này không?
                </p>

                <div className="flex justify-end gap-3 pt-2 border-t border-gray-700/80">
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={onCancel}
                        disabled={isGenerating}
                    >
                        Không / Hủy
                    </Button>
                    <Button
                        variant="primary"
                        size="sm"
                        onClick={onConfirm}
                        disabled={isGenerating}
                        className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold"
                    >
                        {isGenerating ? 'Đang khởi tạo...' : 'Chấp nhận & Tạo 10 sự kiện'}
                    </Button>
                </div>
            </div>
        </Modal>
    );
};
