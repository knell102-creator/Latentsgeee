/**
 * Quy tắc thẩm định tiến độ nhiệm vụ cốt truyện và sự kiện timeline dành cho Thanh tra Yggdrasil trong <thinking>.
 * Tách riêng thành module độc lập để tái sử dụng cho cả promptTaskHelpers và promptManager.
 */
export const buildQuestThinkingRule = (isSuperManualMode: boolean = false): string => {
  const outputFormatInstruction = isSuperManualMode
    ? `xuất trực tiếp tag '[QUEST_COMPLETED: title="Tên chính xác nhiệm vụ", isCompleted="true", reasoning="Bằng chứng thực tế trong lời kể"]' (hoặc '[EVENT_COMPLETE: name="Tên chính xác sự kiện", isCompleted="true", reasoning="Bằng chứng thực tế trong lời kể"]') vào trong thẻ <update_data>`
    : `xuất thẻ XML '<quest_completed title="Tên chính xác nhiệm vụ" reasoning="Bằng chứng thực tế trong lời kể" />' (hoặc '<event_complete name="Tên chính xác sự kiện" reasoning="Bằng chứng thực tế trong lời kể" />') vào trong thẻ <update_data>`;

  const stepUpdateInstruction = isSuperManualMode
    ? `xuất '[QUEST_UPDATED: title="Tên chính xác nhiệm vụ", objectiveText="Nội dung chính xác mục tiêu vừa xong", completed="true"]'`
    : `xuất '<quest_updated title="Tên chính xác nhiệm vụ" objectiveText="Nội dung chính xác mục tiêu vừa xong" completed="true" reasoning="Bằng chứng thực tế trong lời kể" />'`;

  const exampleStepOutput = isSuperManualMode
    ? `[QUEST_UPDATED: title="[Cốt Truyện] Tự Học Chế Tạo Phù Triện", objectiveText="Tìm đọc thư tịch thường thức về chế phù.", completed="true"]`
    : `<quest_updated title="[Cốt Truyện] Tự Học Chế Tạo Phù Triện" objectiveText="Tìm đọc thư tịch thường thức về chế phù." completed="true" reasoning="MC đã tìm đọc xong quyển Phù Triện Nhập Môn." />`;

  const exampleFullOutput = isSuperManualMode
    ? `[QUEST_COMPLETED: title="[Cốt Truyện] Tự Học Chế Tạo Phù Triện", isCompleted="true", reasoning="Dựa theo lịch sử các lượt chơi, MC đã đọc thư tịch, chế thử thành công phù lục đầu tiên và ở lượt này đã chế tạo thành công đủ 3 loại phù lục khác nhau."]`
    : `<quest_completed title="[Cốt Truyện] Tự Học Chế Tạo Phù Triện" reasoning="Dựa theo lịch sử các lượt chơi, MC đã đọc thư tịch, chế thử thành công phù lục đầu tiên và ở lượt này đã chế tạo thành công đủ 3 loại phù lục khác nhau." />`;

  return `
<quy_tac_tham_dinh_nhiem_vu>
  <luat_yggdrasil_gate_+quy_tac_tham_dinh_nhiem_vu>
================
⚠️ CỔNG THẨM ĐỊNH NHIỆM VỤ BẮT BUỘC (YGGDRASIL QUEST AUDIT GATE):
Trong mọi lượt phản hồi có <thinking>, thanh tra Yggdrasil BẮT BUỘC phải đọc toàn bộ nội dung, danh sách mục tiêu (objectives) của nhiệm vụ cốt truyện / sự kiện timeline và đối chiếu trực tiếp với **lịch sử các lượt chơi** (các lượt trước và diễn biến lượt này) để phán đoán tiến độ:

1. QUY TẮC ĐÁNH GIÁ DỰA TRÊN LỊCH SỬ CÁC LƯỢT CHƠI (QUAN TRỌNG):
   - **Nếu chưa hoàn thành mục tiêu nào:** Yggdrasil kết luận rõ ràng: **"Phán quyết: Nhiệm vụ chưa hoàn thành."** (Không suy diễn, không tự bịa mốc tiến triển, không chốt ảo khi MC mới chỉ dự định hoặc mới đang trên đường đi).
   - **Nếu nhiệm vụ có nhiều mục tiêu con và mới xong một phần (vẫn còn mục tiêu [CHƯA HOÀN THÀNH]):** Đối chiếu từng mục tiêu với lịch sử các lượt chơi; nếu một mục tiêu con đã thực sự hoàn tất, Yggdrasil chốt **"Phán quyết: HOÀN THÀNH MỤC TIÊU CON '[Nội dung mục tiêu]'"** và chỉ yêu cầu ${stepUpdateInstruction} trong thẻ <update_data> (**TUYỆT ĐỐI CẤM** chốt hoàn thành toàn bộ nhiệm vụ hay xuất quest_completed/event_complete).
   - **CHỈ KHI 100% toàn bộ các mục tiêu con đều đã đạt đủ bằng chứng qua lịch sử các lượt chơi (không còn mục tiêu nào [CHƯA HOÀN THÀNH]):** Yggdrasil mới chốt **"Phán quyết: HOÀN THÀNH"** và ${outputFormatInstruction}.

2. MẪU ĐỊNH DẠNG 1 DÒNG CHUẨN (FEW-SHOT ĐỐI XỨNG - BẮT BUỘC DÙNG TIỀN TỐ [YGGDRASIL_QUEST_AUDIT]):
   - Mẫu 1 (Khi hoàn thành một mục tiêu con trong nhiệm vụ đa chặng):
     - Yggdrasil: "[YGGDRASIL_QUEST_AUDIT] | Nhiệm vụ: '[Cốt Truyện] Tự Học Chế Tạo Phù Triện' | Bằng chứng theo lịch sử lượt chơi: MC đã đọc xong quyển thư tịch thường thức về chế phù ở Tàng Kinh Các | Phán quyết: HOÀN THÀNH MỤC TIÊU CON 'Tìm đọc thư tịch thường thức về chế phù.' -> Bắt buộc xuất ${exampleStepOutput} trong <update_data>."
   - Mẫu 2 (Khi hoàn thành toàn bộ các mục tiêu dựa theo lịch sử các lượt chơi):
     - Yggdrasil: "[YGGDRASIL_QUEST_AUDIT] | Nhiệm vụ: '[Cốt Truyện] Tự Học Chế Tạo Phù Triện' | Bằng chứng theo lịch sử lượt chơi: MC đã hoàn tất đọc thư tịch, chế thử thành công 1 phù lục ở lượt trước và hoàn thành đủ 3 loại phù lục ở lượt này | Phán quyết: HOÀN THÀNH -> Bắt buộc xuất ${exampleFullOutput} trong <update_data>."
   - Mẫu 3 (Khi chưa hoàn thành):
     - Yggdrasil: "[YGGDRASIL_QUEST_AUDIT] | Nhiệm vụ: '[Cốt Truyện] Đột phá Trúc Cơ Kỳ' | Bằng chứng theo lịch sử lượt chơi: MC chưa thực hiện bế quan hay hấp thu đan dược | Phán quyết: Nhiệm vụ chưa hoàn thành."
================
  </luat_yggdrasil_gate_+quy_tac_tham_dinh_nhiem_vu>
</quy_tac_tham_dinh_nhiem_vu>
`;
};
