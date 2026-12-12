import { WorldSettings } from '../types';

const MC_TRANSMIGRATOR_POSITIVE_REGEX =
  /(?:xuyên không|xuyên việt|xuyên thư|xuyên qua dị giới|xuyên vào thế giới|xuyên vào truyện|xuyên vào nguyên tác|người hiện đại|từ hiện đại|từ thế giới hiện đại|đến từ thế giới hiện đại|đến từ trái đất|kiếp trước ở trái đất|từ địa cầu|isekai|transmigrator|reincarnated from modern|biết trước cốt truyện|đã đọc qua nguyên tác|từng đọc nguyên tác|độc giả xuyên vào)/i;

const MC_TRANSMIGRATOR_NEGATION_REGEX =
  /(?:không phải(?:\s+là)?\s+(?:kẻ|người)?\s*(?:xuyên không|xuyên việt|xuyên thư|hiện đại|chuyển sinh|isekai)|không\s+(?:xuyên không|xuyên việt|xuyên thư|biết trước cốt truyện)|chưa từng\s+(?:xuyên không|xuyên việt|đọc qua nguyên tác)|thuần\s*(?:túy\s*)?(?:người\s*)?bản địa)/gi;

const SETTING_EXPLICIT_MC_TRANSMIGRATOR_REGEX =
  /(?:(?:mc|nhân vật chính|người chơi|bạn)\s+(?:là|đóng vai|vốn là|bị)\s+[^\n.!?]{0,40}(?:xuyên không|xuyên việt|xuyên thư|người hiện đại|từ hiện đại|đến từ trái đất|isekai|transmigrator))/i;

/**
 * Kiểm tra xem thiết lập MC trong worldConfig có chủ đích là người xuyên không từ hiện đại hay không.
 * Mặc định trả về false nếu không có thiết lập rõ ràng.
 */
export function isMcModernTransmigrator(worldConfig?: WorldSettings | null): boolean {
  if (!worldConfig) return false;

  const mcSpecificFields = [
    worldConfig.playerBackstory,
    worldConfig.playerStartingTraits,
    worldConfig.playerGoal,
    worldConfig.playerPersonality,
    worldConfig.playerPersonalityCore,
    worldConfig.initialContext,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join('\n');

  const cleanedMcText = mcSpecificFields.replace(MC_TRANSMIGRATOR_NEGATION_REGEX, ' ');
  if (MC_TRANSMIGRATOR_POSITIVE_REGEX.test(cleanedMcText)) {
    return true;
  }

  const settingText = (worldConfig.settingDescription || '').replace(
    MC_TRANSMIGRATOR_NEGATION_REGEX,
    ' '
  );
  if (SETTING_EXPLICIT_MC_TRANSMIGRATOR_REGEX.test(settingText)) {
    return true;
  }

  return false;
}

/**
 * Quy tắc bất biến bảo vệ ranh giới tri thức của MC khi không có worldConfig trực tiếp.
 */
export const IMMUTABLE_CANON_ISOLATION_RULE = `
<quy_tac_cach_ly_tri_thuc_mc>
   <luat_chong_xuyen_khong_va_toan_tri_+quy_tac_cach_ly_tri_thuc_mc>
================
1. CẤM MẶC ĐỊNH MC LÀ NGƯỜI XUYÊN KHÔNG HIỆN ĐẠI:
   - Trừ khi tiểu sử/thiết lập của MC (<backstory>, <player_state_11_1>) ghi rõ MC là người xuyên không từ thế giới hiện đại hoặc biết trước nguyên tác, AI BẮT BUỘC coi MC là CƯ DÂN BẢN ĐỊA CỦA THẾ GIỚI HIỆN TẠI (không có ký ức thế giới hiện đại, không từng đọc truyện/phim nguyên tác).
2. CẤM TUYỆT ĐỐI RÒ RỈ CỐT TRUYỆN NGUYÊN TÁC VÀO ĐẦU MC:
   - Toàn bộ dữ liệu về nguyên tác (tóm tắt cốt truyện, dòng thời gian, Grounding từ Google Search/Wiki, RAG, dữ liệu huấn luyện của AI về tác phẩm gốc) CHỈ dùng cho AI Đạo Diễn dựng bối cảnh và diễn vai NPC.
   - MC TUYỆT ĐỐI KHÔNG BIẾT trước tương lai, kịch bản, số phận, bí mật, biệt danh chế giễu trên mạng hay vai trò nguyên tác của bất kỳ nhân vật nào.
   - CẤM các câu độc thoại/lời nói mang văn phong người xuyên không như: "Là gã phế vật đó sao?", "Nếu thiên mệnh đã đưa ta đến đây...", "Vở kịch này bắt đầu vui rồi đây", "Theo nguyên tác...", "Biết trước kịch bản...".
3. KỶ LUẬT GẶP MẶT LẦN ĐẦU (FIRST-MEETING IGNORANCE):
   - Khi MC lần đầu gặp mặt hoặc nghe tên một NPC (kể cả nhân vật nổi tiếng trong nguyên tác) mà trước đó trong mạch truyện hoặc tiểu sử MC chưa từng quen biết/nghe danh, MC phải phản ứng như gặp MỘT NGƯỜI XA LẠ HOÀN TOÀN.
   - MC chỉ được nhận xét/suy đoán dựa trên những gì giác quan trực tiếp thấy và nghe ngay lúc đó (trang phục, khí chất, lời nói, hành động hiện hữu).
================
   </luat_chong_xuyen_khong_va_toan_tri_+quy_tac_cach_ly_tri_thuc_mc>
</quy_tac_cach_ly_tri_thuc_mc>`;

/**
 * Sinh chỉ thị cách ly tri thức nguyên tác dựa theo thiết lập thực tế của MC trong worldConfig.
 */
export function buildMcCanonKnowledgeIsolationRule(
  worldConfig?: WorldSettings | null
): string {
  if (isMcModernTransmigrator(worldConfig)) {
    return `
<quy_tac_cach_ly_tri_thuc_mc>
   <luat_nguoi_xuyen_khong_co_gioi_han_+quy_tac_cach_ly_tri_thuc_mc>
================
- Trạng thái MC: Thiết lập của MC CÓ yếu tố xuyên không từ hiện đại / biết trước một phần bối cảnh.
- Tuy nhiên, MC CHỈ được nhớ những ấn tượng phù hợp với tiểu sử đã thiết lập; TUYỆT ĐỐI CẤM đọc tâm NPC, biết trước biến cố bí mật ngoài tầm giác quan hiện tại hoặc mặc định tương lai chắc chắn giữ nguyên khi hiệu ứng cánh bướm đã can thiệp.
================
   </luat_nguoi_xuyen_khong_co_gioi_han_+quy_tac_cach_ly_tri_thuc_mc>
</quy_tac_cach_ly_tri_thuc_mc>`;
  }

  return `
<quy_tac_cach_ly_tri_thuc_mc>
   <luat_cam_xuyen_khong_va_spoil_nguyen_tac_+quy_tac_cach_ly_tri_thuc_mc>
================
- TRẠNG THÁI XÁC NHẬN TỪ THIẾT LẬP MC: MC KHÔNG PHẢI NGƯỜI XUYÊN KHÔNG TỪ HIỆN ĐẠI (MC là người thuộc thế giới này, KHÔNG từng đọc tiểu thuyết/phim nguyên tác).
- QUY TẮC BẤT KHẢ XÂM PHẠM:
  1. CẤM TRI THỨC NGUYÊN TÁC TRONG ĐẦU MC: Toàn bộ nội dung trong Tóm tắt nguyên tác, Dòng thời gian nguyên tác, <cot_truyen>, <retrieved_context_16>, kết quả Google Search / read_online_canon và kiến thức nguyên tác của AI là VÙNG TỐI TUYỆT ĐỐI đối với MC. MC không hề biết nhân vật nào là "nhân vật chính/phản diện/thư sinh phế vật", không biết ai sắp có cơ duyên gì hay kết cục ra sao.
  2. GẶP MẶT LẦN ĐẦU = NGƯỜI XA LẠ: Khi MC mới gặp mặt hoặc mới nghe tên một NPC (dù là nhân vật nổi tiếng trong nguyên tác) mà chưa từng quen biết trong tiểu sử hay các lượt trước, MC và NPC đều là người lạ đối với nhau. MC chỉ được phản ứng theo ngoại hình, tu vi cảm nhận được, lời nói và cử chỉ thực tế ngay trước mắt.
  3. CẤM ĐỘC THOẠI / PHÁT NGÔN XUYÊN KHÔNG & ĐỘC GIẢ: Tuyệt đối cấm viết suy nghĩ hoặc lời nói cho MC theo kiểu người hiện đại đứng ngoài xem kịch (ví dụ CẤM: "(Nội tâm: Tên X? Là gã phế vật đó sao? Nếu thiên mệnh đã đưa ta đến đây... vở kịch này bắt đầu vui rồi đây)", cấm nghĩ về "cốt truyện", "kịch bản", "nguyên tác", "thiên mệnh sắp đặt").
  4. ÁP DỤNG CHO CẢ THẺ <content> VÀ THẺ <choice>: Cả lời kể chính văn lẫn phần suy nghĩ trong [CHOICE: "..." - "..."] đều phải tuân thủ tuyệt đối quy tắc này.
================
   </luat_cam_xuyen_khong_va_spoil_nguyen_tac_+quy_tac_cach_ly_tri_thuc_mc>
</quy_tac_cach_ly_tri_thuc_mc>`;
}
