import { NPC, KnowledgeBase } from '../types';
import { getEffectiveRealmSystem } from './realmManager';
import { callGeminiAPI } from './apiService';
import { parseXmlRealmNormalization } from '../utils/xmlDataParser';
import { repairRealmToWhitelist } from '../utils/realmFormatHelper';

export function buildRealmNormalizationGuideXml(kb: KnowledgeBase): string {
    const realmSystem = getEffectiveRealmSystem(kb);
    const majorList = realmSystem.majorRealms || [];
    const minorList = realmSystem.minorRealms || [];

    const numberedMajors = majorList.map((m, idx) => `${idx + 1}. "${m}"`).join('\n');
    const numberedMinors = minorList.map((m, idx) => `${idx + 1}. "${m}"`).join('\n');

    const exMajor = majorList[1] || majorList[0] || 'Luyện Khí';
    const exMinor1 = minorList[0] || '';
    const exMinorMid = minorList[Math.min(4, Math.max(0, minorList.length - 1))] || exMinor1;

    const validExample1 = exMinor1 ? `${exMajor} ${exMinor1}` : exMajor;
    const validExample2 = exMinorMid ? `${exMajor} ${exMinorMid}` : exMajor;

    // Tạo ví dụ phản chứng động để AI thấy rõ lỗi hay mắc (đảo ngược vị trí / viết thành chữ)
    const antiExampleHint = exMinorMid.match(/^\d+\s+Tầng$/i)
        ? `CẤM đổi "${exMinorMid}" thành "Tầng năm", "Tầng 5", hay "Ngũ Trọng"`
        : `CẤM tự ý đổi chữ số sang chữ viết hoặc đảo ngược thứ tự chữ trong "${exMinorMid}"`;

    return `<he_thong_canh_gioi_chuan_+he_thong_chuan_hoa_canh_gioi>
================
- Danh sách Đại cảnh giới HỢP LỆ DUY NHẤT (từ thấp đến cao):
${numberedMajors}

- Danh sách Tiểu cảnh giới HỢP LỆ DUY NHẤT (từ thấp đến cao):
${numberedMinors || '(Không có tiểu cảnh giới - chỉ dùng Đại cảnh giới)'}

- Quy tắc ghép chuỗi BẮT BUỘC: '[Đại cảnh giới] [Tiểu cảnh giới]' (chỉ 1 khoảng trắng ở giữa, copy NGUYÊN VĂN TỪNG KÝ TỰ từ 2 danh sách trên).
- Ví dụ ĐÚNG với hệ thống hiện tại: "${validExample1}", "${validExample2}".
- CẤM TUYỆT ĐỐI:
  1) ${antiExampleHint}.
  2) KHÔNG thêm dấu ngoặc đơn, dấu gạch ngang hay tiền tố chủng tộc (CẤM viết "Yêu Tộc - ${validExample1}", "Thần Tiên - ...", chỉ xuất đúng "${validExample1}").
  3) Nếu cảnh giới gốc của nhân vật không nằm trong Danh sách Đại cảnh giới ở trên (VD: hệ thống Thần Tiên/Yêu Tộc/Thế giới khác), BẮT BUỘC quy đổi sang một cặp '[Đại cảnh giới] [Tiểu cảnh giới]' tương đương thực lực nằm TRONG 2 danh sách trên.
================
</he_thong_canh_gioi_chuan_+he_thong_chuan_hoa_canh_gioi>`;
}

export const normalizeNpcRealmsApi = async (
    kb: KnowledgeBase,
    wrongNpcs: NPC[]
): Promise<{ results: { id: string, newRealm: string }[], modelUsed: string, executionTimeMs: number }> => {
    const npcListStr = wrongNpcs
        .map(n => `- ID: ${n.id}, Tên: ${n.name}, Chủng tộc: ${n.race || 'Không rõ'}, Cảnh giới sai hiện tại: ${n.realm}`)
        .join('\n');

    const guideXml = buildRealmNormalizationGuideXml(kb);

    const prompt = `<he_thong_chuan_hoa_canh_gioi>
<nhiem_vu_+he_thong_chuan_hoa_canh_gioi>
================
Bạn là Trình điều phối Chuẩn hóa Cảnh giới. Nhiệm vụ của bạn là quy đổi và chuẩn hóa lại cảnh giới của các nhân vật về ĐÚNG NGUYÊN VĂN hệ thống cảnh giới chuẩn hiện hành của thế giới.
================
</nhiem_vu_+he_thong_chuan_hoa_canh_gioi>

${guideXml}

<danh_sach_nhan_vat_+he_thong_chuan_hoa_canh_gioi>
================
${npcListStr}
================
</danh_sach_nhan_vat_+he_thong_chuan_hoa_canh_gioi>

<dinh_dang_dau_ra_+he_thong_chuan_hoa_canh_gioi>
================
BẮT BUỘC chỉ trả về khối dữ liệu XML bọc bởi thẻ <ket_qua_chuan_hoa>...</ket_qua_chuan_hoa>.
Không được bọc thẻ markdown, không kèm suy nghĩ hay giải thích.

Cấu trúc XML yêu cầu:
<ket_qua_chuan_hoa>
  <nhan_vat>
    <id>character_id</id>
    <canh_gioi_chuan>chinh_xac_100%_theo_danh_sach_tren</canh_gioi_chuan>
  </nhan_vat>
</ket_qua_chuan_hoa>
================
</dinh_dang_dau_ra_+he_thong_chuan_hoa_canh_gioi>
</he_thong_chuan_hoa_canh_gioi>`;

    const startTime = Date.now();
    const result = await callGeminiAPI(
        prompt,
        undefined,
        'combat',
        undefined,
        "Bạn là hệ thống xử lý logic game. BẮT BUỘC chỉ trả về duy nhất một khối dữ liệu XML bọc bởi thẻ <ket_qua_chuan_hoa>...</ket_qua_chuan_hoa>.",
        false,
        'text/plain',
        undefined,
        undefined,
        "Chuẩn hóa cảnh giới NPC",
        undefined,
        false
    );
    const executionTimeMs = Date.now() - startTime;

    let parsed: { id: string, newRealm: string }[] = [];
    try {
        parsed = parseXmlRealmNormalization(result.text || '').map((item) => ({
            ...item,
            newRealm: repairRealmToWhitelist(item.newRealm, kb, true)
        }));
    } catch (e) {
        console.error("Failed to parse normalize realms XML", e);
    }
    return {
        results: parsed,
        modelUsed: result.modelUsed || "Gemini AI",
        executionTimeMs
    };
};
