export const TAG_EXTRACTOR_MULTI_OBJECTIVE_RULES = `
<quy_tac_cap_nhat_muc_tieu_cot_truyen_+analysis_rules_9>
   <luat_tach_muc_tieu_con_+quy_tac_cap_nhat_muc_tieu_cot_truyen>
================
- ĐỐI VỚI MỌI NHIỆM VỤ CỐT TRUYỆN VÀ SỰ KIỆN DÒNG THỜI GIAN CÓ NHIỀU MỤC TIÊU (từ 2 mục tiêu trở lên trong <objectives> / <objectives_checklist>):
  1. BẮT BUỘC KIỂM ĐẾM TỪNG MỤC TIÊU: Đọc trạng thái \`[ĐÃ HOÀN THÀNH]\` / \`[CHƯA HOÀN THÀNH]\` của TẤT CẢ các mục tiêu trước khi xuất tag.
  2. HOÀN THÀNH TỪNG PHẦN (CHƯA XONG HẾT): Nếu MC mới hoàn thành MỘT hoặc MỘT SỐ mục tiêu con (vẫn còn ít nhất 1 mục tiêu \`[CHƯA HOÀN THÀNH]\` chưa được hoàn tất ở lượt này):
     - BẮT BUỘC CHỈ xuất tag \`[QUEST_UPDATED: title="[Cốt Truyện] Tên nhiệm vụ", objectiveText="Nội dung chính xác mục tiêu vừa xong", completed="true"]\` cho từng mục tiêu vừa hoàn thành, kèm \`[QUEST_CHECK]\` / \`[EVENT_CHECK]\`.
     - **TUYỆT ĐỐI CẤM** xuất \`[QUEST_COMPLETED]\`, \`[EVENT_COMPLETE]\`, hay \`[ARC_RESOLVED]\`! Hệ thống cơ học sẽ chặn mọi lệnh hoàn thành nhiệm vụ khi vẫn còn mục tiêu chưa xong.
  3. HOÀN THÀNH TOÀN BỘ: CHỈ khi TẤT CẢ 100% các mục tiêu con đều đã \`[ĐÃ HOÀN THÀNH]\` (hoặc toàn bộ các mục tiêu \`[CHƯA HOÀN THÀNH]\` còn lại đều đồng thời có bằng chứng hoàn tất trong lượt hiện tại) thì mới:
     - Xuất \`[QUEST_UPDATED]\` cho từng mục tiêu cuối cùng vừa hoàn thành (hệ thống tự động hoàn tất nhiệm vụ khi toàn bộ mục tiêu đều \`completed=true\`), VÀ có thể xuất \`[QUEST_COMPLETED]\` / \`[EVENT_COMPLETE]\` với \`reasoning\` nêu rõ bằng chứng cho TẤT CẢ mục tiêu.
================
   </luat_tach_muc_tieu_con_+quy_tac_cap_nhat_muc_tieu_cot_truyen>
</quy_tac_cap_nhat_muc_tieu_cot_truyen_+analysis_rules_9>
`;
