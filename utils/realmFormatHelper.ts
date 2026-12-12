import { KnowledgeBase } from '../types';
import { getEffectiveRealmSystem } from '../services/realmManager';
import { RealmParserService } from '../services/RealmParserService';

const VIETNAMESE_ORDINAL_TOKENS: Array<{ pattern: RegExp; value: number }> = [
    { pattern: /(?:^|\s)(?:10|mười|thập|đệ thập)(?:\s|$)/i, value: 10 },
    { pattern: /(?:^|\s)(?:9|chín|cửu|đệ cửu)(?:\s|$)/i, value: 9 },
    { pattern: /(?:^|\s)(?:8|tám|bát|đệ bát)(?:\s|$)/i, value: 8 },
    { pattern: /(?:^|\s)(?:7|bảy|thất|đệ thất)(?:\s|$)/i, value: 7 },
    { pattern: /(?:^|\s)(?:6|sáu|lục|đệ lục)(?:\s|$)/i, value: 6 },
    { pattern: /(?:^|\s)(?:5|năm|lăm|ngũ|đệ ngũ)(?:\s|$)/i, value: 5 },
    { pattern: /(?:^|\s)(?:4|bốn|tư|tứ|đệ tứ)(?:\s|$)/i, value: 4 },
    { pattern: /(?:^|\s)(?:3|ba|tam|đệ tam)(?:\s|$)/i, value: 3 },
    { pattern: /(?:^|\s)(?:2|hai|nhị|đệ nhị)(?:\s|$)/i, value: 2 },
    { pattern: /(?:^|\s)(?:1|một|mốt|nhất|đệ nhất)(?:\s|$)/i, value: 1 }
];

const TIER_COMPACT_MAP: Array<{ regex: RegExp; value: number }> = [
    { regex: /(?:tầng|cấp|trọng|bậc|giai|lớp)\s*(10|9|8|7|6|5|4|3|2|1)\b/i, value: 0 },
    { regex: /\b(10|9|8|7|6|5|4|3|2|1)\s*(?:tầng|cấp|trọng|bậc|giai|lớp)\b/i, value: 0 },
    { regex: /(?:thập\s*trọng|tầng\s*mười|đỉnh\s*phong|viên\s*mãn|cực\s*hạn)/i, value: 10 },
    { regex: /(?:cửu\s*trọng|tầng\s*chín)/i, value: 9 },
    { regex: /(?:bát\s*trọng|tầng\s*tám|hậu\s*kỳ)/i, value: 8 },
    { regex: /(?:thất\s*trọng|tầng\s*bảy)/i, value: 7 },
    { regex: /(?:lục\s*trọng|tầng\s*sáu)/i, value: 6 },
    { regex: /(?:ngũ\s*trọng|tầng\s*năm|trung\s*kỳ)/i, value: 5 },
    { regex: /(?:tứ\s*trọng|tầng\s*(?:bốn|tư))/i, value: 4 },
    { regex: /(?:tam\s*trọng|tầng\s*ba)/i, value: 3 },
    { regex: /(?:nhị\s*trọng|tầng\s*hai)/i, value: 2 },
    { regex: /(?:nhất\s*trọng|tầng\s*một|sơ\s*kỳ)/i, value: 1 }
];

/**
 * Trích xuất số thứ tự tầng (1..10) từ chuỗi tiểu cảnh giới tiếng Việt / Hán-Việt / chữ số.
 */
export function extractTierNumberFromText(raw: string): number | null {
    if (!raw) return null;
    const normalized = raw.toLowerCase().replace(/[()[\]\-:]/g, ' ').replace(/\s+/g, ' ').trim();

    for (const rule of TIER_COMPACT_MAP) {
        const match = normalized.match(rule.regex);
        if (match) {
            if (rule.value === 0 && match[1]) {
                const parsed = parseInt(match[1], 10);
                if (parsed >= 1 && parsed <= 10) return parsed;
            } else if (rule.value > 0) {
                return rule.value;
            }
        }
    }

    for (const token of VIETNAMESE_ORDINAL_TOKENS) {
        if (token.pattern.test(normalized)) {
            return token.value;
        }
    }

    return null;
}

/**
 * Khớp chuỗi tiểu cảnh giới thô (VD: "Tầng năm", "Tầng 1", "Ngũ Trọng", "4 Tầng")
 * về đúng phần tử nằm trong danh sách minorRealms chuẩn của thế giới (VD: "5 Tầng").
 */
export function matchMinorRealmFromList(rawMinorText: string, minorRealms: string[]): string | null {
    if (!minorRealms || minorRealms.length === 0) return null;
    const cleanText = (rawMinorText || '').toLowerCase().replace(/[()[\]\-:]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleanText) return minorRealms[0];

    // 1. Khớp nguyên văn theo độ dài giảm dần
    const sortedMinors = [...minorRealms].sort((a, b) => b.length - a.length);
    for (const minor of sortedMinors) {
        const minorLower = minor.toLowerCase().trim();
        if (cleanText === minorLower || cleanText.includes(minorLower)) {
            return minor;
        }
    }

    // 2. Trích xuất số thứ tự (1..10) để khớp chính xác bất kể "5 Tầng" vs "Tầng 5" vs "Tầng năm" vs "Ngũ Trọng"
    const tierNum = extractTierNumberFromText(cleanText);
    if (tierNum !== null) {
        for (const minor of sortedMinors) {
            const candidateTier = extractTierNumberFromText(minor);
            if (candidateTier === tierNum) {
                return minor;
            }
            const digitMatch = minor.match(/\b(\d+)\b/);
            if (digitMatch && parseInt(digitMatch[1], 10) === tierNum) {
                return minor;
            }
        }

        // Nếu hệ thống chỉ có 3-4 cấp (VD: Sơ Kỳ - Trung Kỳ - Hậu Kỳ - Đỉnh Phong), quy đổi theo tỷ lệ
        if (minorRealms.length < 10) {
            const ratio = Math.min(1, Math.max(0, (tierNum - 1) / 9));
            const mappedIdx = Math.min(minorRealms.length - 1, Math.round(ratio * (minorRealms.length - 1)));
            return minorRealms[mappedIdx] || minorRealms[0];
        }

        const directIdx = Math.min(minorRealms.length - 1, Math.max(0, tierNum - 1));
        return minorRealms[directIdx] || minorRealms[0];
    }

    return null;
}

/**
 * Loại bỏ tiền tố chủng tộc bị AI vô tình ghép trước cảnh giới (VD: "Yêu Tộc - Trúc Cơ 4 Tầng").
 */
export function stripLeadingRacePrefix(rawRealm: string): string {
    if (!rawRealm) return '';
    return rawRealm
        .replace(/^(?:nhân tộc|yêu tộc|long tộc|thần tiên|thần thú|ma tộc|quỷ tộc|tiên tộc|linh tộc|huyết tộc|tinh linh)\s*[-–:|]\s*/i, '')
        .trim();
}

/**
 * Nắn chỉnh cảnh giới về đúng whitelist chuẩn của KnowledgeBase.
 * - Khi snapToValid = false: chỉ sửa khi tìm thấy Đại cảnh giới hợp lệ (dùng để sửa lỗi định dạng tiểu cảnh giới không cần gọi AI).
 * - Khi snapToValid = true: ép đầu ra luôn thuộc validRealms (dùng sau khi AI chuẩn hóa xong để đảm bảo 100% hợp lệ).
 */
export function repairRealmToWhitelist(
    rawRealm: string,
    kb: KnowledgeBase,
    snapToValid: boolean = false
): string {
    const realmSystem = getEffectiveRealmSystem(kb);
    const majorRealms = realmSystem.majorRealms || [];
    const minorRealms = realmSystem.minorRealms || [];

    if (majorRealms.length === 0) {
        return rawRealm || 'Phàm Nhân';
    }

    const baseRealm = minorRealms.length > 0 ? `${majorRealms[0]} ${minorRealms[0]}` : majorRealms[0];
    const stripped = stripLeadingRacePrefix(rawRealm || '');
    const cleaned = RealmParserService.cleanRealmString(stripped);
    if (!cleaned) return snapToValid ? baseRealm : '';

    // Kiểm tra khớp chính xác ngay từ đầu
    const validRealms = new Set<string>();
    majorRealms.forEach((major) => {
        if (minorRealms.length === 0) {
            validRealms.add(major);
        } else {
            minorRealms.forEach((minor) => validRealms.add(`${major} ${minor}`));
            validRealms.add(major);
        }
    });

    if (validRealms.has(stripped)) {
        return stripped;
    }
    if (validRealms.has(cleaned)) {
        return cleaned;
    }

    // Tìm Đại cảnh giới theo độ dài giảm dần (case-insensitive)
    const sortedMajors = [...majorRealms].sort((a, b) => b.length - a.length);
    const cleanedLower = cleaned.toLowerCase();
    let foundMajor = '';

    for (const major of sortedMajors) {
        const idx = cleanedLower.indexOf(major.toLowerCase());
        if (idx !== -1) {
            foundMajor = major;
            break;
        }
    }

    if (foundMajor) {
        if (minorRealms.length === 0) {
            return foundMajor;
        }
        const majorIdx = cleanedLower.indexOf(foundMajor.toLowerCase());
        const remainder = (
            cleaned.slice(0, majorIdx) +
            ' ' +
            cleaned.slice(majorIdx + foundMajor.length)
        ).trim();
        const matchedMinor = matchMinorRealmFromList(remainder, minorRealms) || minorRealms[0];
        return `${foundMajor} ${matchedMinor}`.trim();
    }

    if (!snapToValid) {
        return stripped;
    }

    // Chế độ ép chuẩn sau AI: nếu AI trả về Phàm Nhân / Người Thường hoặc vẫn sai tên Đại cảnh giới,
    // giữ lại tầng tiểu cảnh giới nếu nhận diện được và gắn vào Đại cảnh giới phù hợp trong danh sách chuẩn.
    const lower = cleanedLower;
    if (lower.includes('phàm nhân') || lower.includes('người thường')) {
        const minor = minorRealms.length > 0 ? matchMinorRealmFromList(cleaned, minorRealms) || minorRealms[0] : '';
        return minor ? `${majorRealms[0]} ${minor}`.trim() : majorRealms[0];
    }

    // Nếu AI ghi đại cảnh giới rất cao (Tiên/Thần/Đại Đế...) nhưng hệ thống hiện tại không có tên đó -> map về nửa trên hoặc đỉnh
    const fallbackMajor =
        lower.includes('tiên') || lower.includes('thần') || lower.includes('đế') || lower.includes('thánh')
            ? majorRealms[majorRealms.length - 1]
            : majorRealms[0];
    const fallbackMinor =
        minorRealms.length > 0 ? matchMinorRealmFromList(cleaned, minorRealms) || minorRealms[0] : '';

    return fallbackMinor ? `${fallbackMajor} ${fallbackMinor}`.trim() : fallbackMajor;
}
