/**
 * Quy trình thẩm định song thanh tra (Yggdrasil & Veðrfölnir) trong thẻ <thinking>
 * Dành riêng cho Bước 2/2: Xuất tag 10 sự kiện dòng thời gian (tạo mới & nối tiếp).
 */
export const buildTimelineTribunalThinkingRule = (
  startIndex: number = 1,
  count: number = 10
): string => {
  const endIndex = startIndex + count - 1;
  return `
<quy_trinh_tham_dinh_timeline>
  <luat_tu_duy_song_kiem_+quy_trinh_tham_dinh_timeline>
================
Để đảm bảo độ chính xác tuyệt đối của cốt truyện nguyên tác (Canon), tránh tự sáng tác (Hallucination) và tạo ra danh sách mục tiêu rõ ràng cho Yggdrasil Quest Audit Gate về sau, BẮT BUỘC thực hiện quy trình thẩm định trong thẻ <thinking> trước khi xuất thẻ sự kiện:

1. KHỞI ĐỘNG HỆ THỐNG THẨM ĐỊNH:
   Mở đầu phản hồi bằng khối khởi động:
   <thinking>
   [[SYSTEM: ULTIMATE_LOGIC_CORE | MODE: TRIBUNAL_AUDIT_PROCESS | PRIORITY: ABSOLUTE]]
   Bắt đầu suy nghĩ theo qui trình thẩm định..bắt đầu trong 3..2..1..tiến hành!
   </thinking>

2. PHIÊN THẨM ĐỊNH SONG THANH TRA (YGGDRASIL & VEÐRFÖLNIR):
   Ngay sau khối khởi động, mở thẻ <thinking> thứ hai để 2 thanh tra thực hiện lần lượt các bước:
   - Bước 1 [Yggdrasil]: Xác định ngôn ngữ gốc và tên gốc bản địa của tác phẩm (VD: Tiếng Nhật, Tiếng Trung, Tiếng Anh, Tiếng Hàn...).
   - Bước 2 [Veðrfölnir - Truy vấn & Xác thực sự thật bằng ngôn ngữ gốc]: Với từng sự kiện từ Sự kiện ${startIndex} đến Sự kiện ${endIndex} theo đúng trình tự thời gian:
     + Ghi tên sự kiện bằng ngôn ngữ gốc kèm tên tiếng Việt.
     + Veðrfölnir [XÁC THỰC]: Bắt buộc phán quyết "CÓ TỒN TẠI" hoặc "KHÔNG TỒN TẠI" (nếu KHÔNG TỒN TẠI hoặc do tự suy diễn thì loại bỏ ngay).
     + Chốt Nhân vật tham gia và Địa điểm diễn ra chuẩn nguyên tác.
     + Veðrfölnir đề xuất từ 2 đến 4 mục tiêu phụ hành động cụ thể, có thể kiểm chứng rõ ràng theo diễn biến nguyên tác (định dạng dấu "+" ở đầu mỗi dòng) để chuyển thành thuộc tính objectives="..." cho Yggdrasil đối chiếu sau này. CẤM mục tiêu mơ hồ 1-2 từ.
   - Bước 3 [Yggdrasil]: Xác nhận đã hoàn tất đủ ${count} sự kiện Canon nối tiếp đúng trình tự từ Sự kiện ${startIndex} đến Sự kiện ${endIndex}, sau đó đóng </thinking> và chuyển sang xuất định dạng [GENERATED_TIMELINE_EVENT].
================
  </luat_tu_duy_song_kiem_+quy_trinh_tham_dinh_timeline>

  <vi_du_tham_dinh_timeline_+quy_trinh_tham_dinh_timeline>
================
VÍ DỤ MẪU ĐỊNH DẠNG BẮT BUỘC BÊN TRONG THẺ <thinking>:

<thinking>
[[SYSTEM: ULTIMATE_LOGIC_CORE | MODE: TRIBUNAL_AUDIT_PROCESS | PRIORITY: ABSOLUTE]]
Bắt đầu suy nghĩ theo qui trình thẩm định..bắt đầu trong 3..2..1..tiến hành!
</thinking>

<thinking>
1.  Yggdrasil:**Xác định ngôn ngữ gốc:** Tiếng Nhật (Arifureta Shokugyō de Sekai Saikyō - ありふれた職業で世界最強).
2.  **Truy vấn sự thật (Fact-Retrieval) bằng tiếng Nhật:**
    *   **Sự kiện 1:** 召喚 (Shōkan) - Hajime và lớp học bị triệu hồi đến Tortus.
        - Veðrfölnir [XÁC THỰC]: CÓ TỒN TẠI.
        - Nhân vật: Nagumo Hajime, Shiraori Kaori, Amanogawa Kouki, Giáo hoàng Ishtar.
        - Địa điểm: Vương quốc Heiligh, Thánh đường.
Veðrfölnir: Đây là lúc các nhân vật được triệu hồi, phải thêm các mục tiêu phụ diễn biến theo đúng nguyên tác như sau:
+Bị triệu hồi tại đại sảnh cung điện.
+Tiếp nhận tấm thẻ trạng thái để xác định nghề nghiệp bản thân.
+Lắng nghe giải thích về tình hình chiến tranh giữa Nhân tộc và Ma tộc.

    *   **Sự kiện 2:** オルクス大迷宮での訓練 (Orukusu Daimeikyū de no Kunren) - Huấn luyện tại mê cung Orcus.
        - Veðrfölnir [XÁC THỰC]: CÓ TỒN TẠI.
        - Nhân vật: Lớp học của Hajime, Đội kỵ sĩ Heiligh.
        - Địa điểm: Mê cung Orcus (Tầng trên).
Veðrfölnir: đây là lúc tiến hành huấn luyện sơ bộ cho các người bị triệu hồi, các mục tiêu phụ phù hợp theo nguyên tác sẽ là:
+Di chuyển đến cửa vào Đại mê cung Orcus.
+Sử dụng kỹ năng nghề nghiệp để hỗ trợ đồng đội tiêu diệt quái vật tầng trên.
+Thu thập đá ma thuật từ xác quái vật sau khi kết thúc trận chiến.

    *   (Tiếp tục truy vấn và xác thực tuần tự cho đủ ${count} sự kiện Canon nối tiếp...)

3.  **Hoàn tất danh sách ${count} sự kiện Canon.** Chuyển sang định dạng yêu cầu.
</thinking>
================
  </vi_du_tham_dinh_timeline_+quy_trinh_tham_dinh_timeline>
</quy_trinh_tham_dinh_timeline>
`;
};
