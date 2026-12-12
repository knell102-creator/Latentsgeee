import { Quest, QuestObjective, TimelineEvent } from '../types';
import { isDotsOrEmpty } from './sanitizeUtils';

const DEFAULT_TIMELINE_OBJECTIVE_TEXT = "Đẩy nhanh tiến trình sự kiện để hệ thống chuyển sang mốc tiếp theo.";

/**
 * Tách và chuẩn hóa danh sách mục tiêu từ chuỗi (phân cách bởi `|`, xuống dòng hoặc mảng JSON)
 * sang mảng chuỗi sạch, loại bỏ phần tử rỗng hoặc chỉ toàn dấu ba chấm (...).
 */
export const parseTimelineObjectives = (
    rawObjectives?: string | string[] | null,
    fallbackRequiredAction?: string | null
): string[] => {
    let items: string[] = [];

    if (Array.isArray(rawObjectives)) {
        items = rawObjectives.map(item => String(item ?? '').trim());
    } else if (typeof rawObjectives === 'string' && rawObjectives.trim().length > 0) {
        let trimmed = rawObjectives.trim();
        if (trimmed.startsWith('[')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                    items = parsed.map(item => String(item ?? '').trim());
                }
            } catch {
                // Fallback sang tách chuỗi thông thường nếu không phải JSON hợp lệ
            }
        }
        if (items.length === 0) {
            items = trimmed
                .split(/\||\r?\n/)
                .map(part => part.replace(/^[-*•\d.)\s]+/, '').trim());
        }
    }

    const cleaned = items.filter(text => !isDotsOrEmpty(text));
    if (cleaned.length > 0) {
        return cleaned;
    }

    if (fallbackRequiredAction && !isDotsOrEmpty(fallbackRequiredAction)) {
        const fallbackParts = fallbackRequiredAction
            .split(/\||\r?\n/)
            .map(part => part.replace(/^[-*•\d.)\s]+/, '').trim())
            .filter(text => !isDotsOrEmpty(text));
        if (fallbackParts.length > 0) {
            return fallbackParts;
        }
    }

    return [];
};

/**
 * Chuyển đổi TimelineEvent thành mảng QuestObjective[] cho nhiệm vụ [Cốt Truyện].
 * Tương thích ngược với các sự kiện cũ chỉ có requiredAction.
 */
export const buildMainQuestObjectives = (evt?: Partial<TimelineEvent> | null): QuestObjective[] => {
    if (!evt) {
        return [
            {
                id: 'obj-main-0',
                text: DEFAULT_TIMELINE_OBJECTIVE_TEXT,
                completed: false
            }
        ];
    }

    const parsedList = parseTimelineObjectives(evt.objectives, evt.requiredAction);
    if (parsedList.length > 0) {
        return parsedList.map((text, index) => ({
            id: `obj-main-${index}`,
            text,
            completed: false
        }));
    }

    return [
        {
            id: 'obj-main-0',
            text: DEFAULT_TIMELINE_OBJECTIVE_TEXT,
            completed: false
        }
    ];
};

/**
 * Định dạng danh sách mục tiêu của sự kiện Timeline hiện tại kèm trạng thái hoàn thành
 * để cung cấp rõ ràng cho AI Chính & Thanh tra Yggdrasil trong <world_state_11>.
 */
export const formatTimelineObjectivesForPrompt = (
    evt?: Partial<TimelineEvent> | null,
    activeQuest?: Quest | null
): string => {
    if (activeQuest && Array.isArray(activeQuest.objectives) && activeQuest.objectives.length > 0) {
        return activeQuest.objectives
            .map((obj, idx) => `       ${idx + 1}. [${obj.completed ? 'ĐÃ HOÀN THÀNH' : 'CHƯA HOÀN THÀNH'}] ${obj.text}`)
            .join('\n');
    }

    const parsedList = parseTimelineObjectives(evt?.objectives, evt?.requiredAction);
    if (parsedList.length > 0) {
        return parsedList
            .map((text, idx) => `       ${idx + 1}. [CHƯA HOÀN THÀNH] ${text}`)
            .join('\n');
    }

    return `       1. [CHƯA HOÀN THÀNH] ${DEFAULT_TIMELINE_OBJECTIVE_TEXT}`;
};
