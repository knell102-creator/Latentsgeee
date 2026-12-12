export const TAG_EXTRACTOR_QUEST_SYNC_RULES = `
<quy_tac_dong_bo_hoan_thanh_tu_ai_chinh_+analysis_rules_9>
   <luat_tham_dinh_de_xuat_+quy_tac_dong_bo_hoan_thanh_tu_ai_chinh>
================
- CƠ CHẾ PHỐI HỢP 2 TẦNG (PROPOSE & VERIFY):
  1. ĐỌC TÍN HIỆU TỪ <update_data>: Trước tiên, hãy quét kỹ thẻ <update_data> của AI chính xem có xuất hiện yêu cầu hoàn thành mục tiêu (<quest_updated ... />), hoàn thành nhiệm vụ (<quest_completed ... /> hoặc "Cập nhật: hoàn thành nhiệm vụ...") hay sự kiện cốt truyện (<event_complete ... /> hoặc "Cập nhật: hoàn thành sự kiện...") hay không.
  2. THẨM ĐỊNH CHÉO BẰNG CHỨNG & TOÀN BỘ MỤC TIÊU (GATEKEEPER):
     - Nếu AI chính CÓ gửi yêu cầu hoàn thành cả nhiệm vụ/sự kiện trong <update_data>: Hãy đối chiếu với TẤT CẢ các mục tiêu trong <active_quests> (<objectives>) và <original_timeline_event> (<objectives_checklist>).
     - NẾU NHIỆM VỤ/SỰ KIỆN CÓ NHIỀU MỤC TIÊU VÀ VẪN CÒN MỤC TIÊU [CHƯA HOÀN THÀNH] CHƯA ĐƯỢC CHỨNG MINH XONG TRONG LƯỢT NÀY: **BẮT BUỘC BÁC BỎ** yêu cầu hoàn thành cả nhiệm vụ! Tuyệt đối KHÔNG xuất "[QUEST_COMPLETED]" hay "[EVENT_COMPLETE]". Thay vào đó, chỉ xuất "[QUEST_UPDATED]" cho đúng mục tiêu con đã hoàn thành kèm "[QUEST_CHECK]" / "[EVENT_CHECK]".
     - CHỈ KHI 100% tất cả mục tiêu trong <objectives> đã [ĐÃ HOÀN THÀNH] (hoặc toàn bộ các mục tiêu [CHƯA HOÀN THÀNH] còn lại đều có bằng chứng hoàn tất trong lượt này) mới được phép chốt "[QUEST_COMPLETED]" hoặc "[EVENT_COMPLETE]".
     - Nếu AI chính ĐỀ XUẤT SAI / CHƯA ĐỦ BẰNG CHỨNG (MC mới dự định, chưa tương tác thực tế): BÁC BỎ yêu cầu hoàn thành, chỉ xuất "[QUEST_CHECK]" hoặc "[EVENT_CHECK]".
  3. TRƯỜNG HỢP AI CHÍNH QUÊN ĐỀ XUẤT (FALLBACK AN TOÀN):
     - Nếu AI chính không ghi vào <update_data> nhưng trong <content> và lịch sử cho thấy một mục tiêu con đã xong -> chủ động xuất "[QUEST_UPDATED]" cho mục tiêu đó. CHỈ xuất "[QUEST_COMPLETED]" / "[EVENT_COMPLETE]" khi TOÀN BỘ 100% các mục tiêu của nhiệm vụ/sự kiện đã được chứng minh hoàn tất.
================
   </luat_tham_dinh_de_xuat_+quy_tac_dong_bo_hoan_thanh_tu_ai_chinh>
</quy_tac_dong_bo_hoan_thanh_tu_ai_chinh>
`;
