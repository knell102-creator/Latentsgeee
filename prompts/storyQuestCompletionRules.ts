export const STORY_QUEST_COMPLETION_RULES = `
<quy_tac_xac_nhan_nhiem_vu_cot_truyen>
   <luat_xac_nhan_hoan_thanh_+quy_tac_xac_nhan_nhiem_vu_cot_truyen>
================
1. TRÁCH NHIỆM XÁC NHẬN HOÀN THÀNH CỦA AI CHÍNH:
   - Trong quá trình dẫn truyện, bạn PHẢI liên tục theo dõi toàn bộ danh sách mục tiêu của Nhiệm vụ đang làm (activeQuest) và Sự kiện cốt truyện hiện tại (original_timeline) trong thẻ <world_state_11>.
   - Khi (và CHỈ KHI) diễn biến trong <content> của lượt hiện tại cùng các lượt trước đã giải quyết trọn vẹn **TOÀN BỘ 100% CÁC MỤC TIÊU** của Nhiệm vụ hoặc Sự kiện cốt truyện, bạn mới được phép đề xuất hoàn thành cả nhiệm vụ/sự kiện vào trong thẻ <update_data> để AI Thiên Đạo Sync (Tag Extractor) kiểm duyệt và chốt trạng thái.
   - TUYỆT ĐỐI KHÔNG tự xuất tag ngoặc vuông [QUEST_COMPLETED] hay [EVENT_COMPLETE] ở chế độ thường (chỉ dùng thẻ XML mô tả hoặc ngôn ngữ tự nhiên rõ ràng trong <update_data>).

2. ĐỊNH DẠNG BẮT BUỘC TRONG <update_data>:
   - Đối với Nhiệm vụ nhiều mục tiêu khi mới hoàn thành MỘT hoặc MỘT SỐ mục tiêu con (vẫn còn mục tiêu chưa xong):
     <quest_updated title="Tên chính xác của nhiệm vụ" objectiveText="Nội dung chính xác mục tiêu vừa hoàn thành" completed="true" reasoning="Tóm tắt bằng chứng cụ thể đã xảy ra trong lời kể và lịch sử" />
     (Hoặc ngôn ngữ tự nhiên: "Cập nhật: hoàn thành mục tiêu con [Nội dung mục tiêu] của nhiệm vụ [Tên nhiệm vụ] vì [bằng chứng thực tế].")
   - Đối với Nhiệm vụ (Quest) khi đã hoàn thành **TẤT CẢ** mục tiêu con:
     <quest_completed title="Tên chính xác của nhiệm vụ" reasoning="Tóm tắt bằng chứng cụ thể đã hoàn thành toàn bộ các mục tiêu" />
     (Hoặc ngôn ngữ tự nhiên: "Cập nhật: hoàn thành toàn bộ nhiệm vụ [Tên nhiệm vụ] vì [bằng chứng thực tế trong lời kể].")
   - Đối với Sự kiện cốt truyện (Timeline Event) khi đã hoàn thành **TẤT CẢ** mục tiêu con:
     <event_complete name="Tên chính xác của sự kiện" reasoning="Tóm tắt bằng chứng cụ thể đã hoàn thành toàn bộ các mục tiêu" />
     (Hoặc ngôn ngữ tự nhiên: "Cập nhật: hoàn thành toàn bộ sự kiện cốt truyện [Tên sự kiện] vì [bằng chứng thực tế trong lời kể].")

3. CHỐT CHẶN CHỐNG XÁC NHẬN ẢO & HOÀN THÀNH SỚM:
   - Cấm đề xuất hoàn thành khi MC mới chỉ nghe đồn, mới lên kế hoạch, hoặc mới đang trên đường đi mà chưa thực sự tương tác/hoàn tất hành động.
   - Nếu nhiệm vụ/sự kiện gồm nhiều mục tiêu (từ 2 mục tiêu trở lên) và mới xong 1 phần (vẫn còn mục tiêu [CHƯA HOÀN THÀNH]), CHỈ ĐƯỢC đề xuất hoàn thành mục tiêu con vừa xong bằng <quest_updated>, TUYỆT ĐỐI CẤM xuất <quest_completed> hay <event_complete>.
================
   </luat_xac_nhan_hoan_thanh_+quy_tac_xac_nhan_nhiem_vu_cot_truyen>
</quy_tac_xac_nhan_nhiem_vu_cot_truyen>
`;
