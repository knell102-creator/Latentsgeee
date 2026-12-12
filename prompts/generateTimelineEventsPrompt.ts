import { buildTimelineTribunalThinkingRule } from './timelineThinkingRules';

export const generateTimelineEventsPrompt = (
    originalStorySummary: string,
    worldTheme: string,
    canonData?: string,
    accuracyContext?: string
): string => `
<generate_timeline_events_prompt_+prompts>
================
Bạn là một trợ lý AI chuyên tạo kịch bản cho game nhập vai.

${buildTimelineTribunalThinkingRule(1, 10)}

Nhiệm vụ của bạn là trích xuất và tạo ra một Dòng Thời Gian (Timeline) chi tiết dựa trên phần tên Nguyên tác được cung cấp.

Tác phẩm/Chủ đề: ${worldTheme}

Tóm Tắt Cốt Truyện Cần Dựa Vào:
"""
${originalStorySummary || worldTheme}
"""

${accuracyContext ? `
[DỮ LIỆU TRA CỨU BẢN ĐỊA BẰNG GOOGLE SEARCH]
Bạn MUST sử dụng dữ liệu đối chiếu từ tìm kiếm trực tuyến bản địa dưới đây để đảm bảo tên nhân vật, thứ tự thời gian và diễn biến các sự kiện HOÀN TOÀN CHÍNH XÁC NGUYÊN TÁC:
<ACCURACY_CONTEXT>
${accuracyContext}
</ACCURACY_CONTEXT>
` : ""}

${canonData ? `
[CHÚ Ý] Bạn có thêm dữ liệu gốc sau đây để có thể tham khảo bổ sung.
<CANON_DATA>
${canonData}
</CANON_DATA>
` : ""}

YÊU CẦU:
1. Liệt kê toàn bộ/Tóm tắt chi tiết 10 sự kiện xảy ra đầu tiên của nguyên tác theo đúng thứ tự thời gian nguyên bản. Bao gồm cả sự kiện phụ chính, sự kiện phụ lớn, nhân vật phụ.

**Nguyên tắc bắt buộc:**
- Mỗi sự kiện chỉ được mô tả MỘT biến cố hoặc cột mốc cụ thể, riêng lẻ. Tuyệt đối không được gộp nhiều sự kiện hoặc cả một giai đoạn kéo dài nhiều sự kiện vào chung một dòng.
- Mỗi sự kiện phải chia rõ Đại Thời Kỳ (VD: "Sơ Nhập Tu Tiên", "Chiến Quốc", "Kỷ Nguyên Mới") và Tên Sự Kiện Quan Trọng, kèm theo địa điểm diễn ra, danh sách nhân vật tham gia, hành động tóm tắt (\`requiredAction\`), và BẮT BUỘC ánh xạ toàn bộ các mục tiêu phụ (dạng \`+ ...\`) mà thanh tra **Veðrfölnir** đã đề xuất trong thẻ \`<thinking>\` sang thuộc tính \`objectives="Mục tiêu 1|Mục tiêu 2|Mục tiêu 3"\` (2 đến 4 mục tiêu cụ thể, có thể kiểm chứng rõ ràng, ngăn cách nhau bởi dấu \`|\`) để Thanh tra Yggdrasil dễ dàng đối chiếu đánh giá theo lịch sử lượt chơi.
- CẤM viết mục tiêu chung chung, mơ hồ kiểu 1-2 từ như "Học", "Đánh", "Đi đến". Phải tách thành các bước rõ ràng (Ví dụ: nếu sự kiện là "Tự Học Chế Tạo Phù Triện" thì \`objectives="Tìm đọc thư tịch thường thức về chế phù.|Tiến hành chế thử thành công một phù lục.|Chế tạo thành công nhiều loại phù lục (từ 3 loại trở lên)."\`).
- Trả về đúng định dạng tag dưới đây, và CHỈ trả về đúng định dạng này, không kèm chữ giải thích phụ. TUYỆT ĐỐI KHÔNG ĐƯỢC sinh ra dấu ba chấm "..." trong các giá trị thuộc tính, mọi trường đều phải chứa dữ liệu thực tế:

[GENERATED_TIMELINE_EVENT: periodName="Sơ Nhập Giang Hồ" eventName="Thức Tỉnh Võ Hồn" description="Đường Tam tiến hành thức tỉnh Võ Hồn Lam Ngân Thảo dưới sự giúp đỡ của Tố Vân Đào" location="Thôn Thánh Hồn" characters="Đường Tam, Tố Vân Đào" requiredAction="Thức tỉnh Võ Hồn và kiểm tra Hồn Lực bẩm sinh" objectives="Đến Võ Hồn Điện tại Thôn Thánh Hồn để tham gia nghi thức thức tỉnh.|Chạm tay vào Hắc Thạch để thức tỉnh Võ Hồn của bản thân.|Đặt tay lên Quả Cầu Thủy Tinh để xác nhận cấp độ Hồn Lực bẩm sinh."]
[GENERATED_TIMELINE_EVENT: periodName="Sơ Nhập Tu Tiên" eventName="Tự Học Chế Tạo Phù Triện" description="Nhân vật tìm hiểu phù đạo căn bản và tự mình luyện chế các lá phù đầu tiên" location="Tàng Kinh Các" characters="Nhân vật chính" requiredAction="Thành thạo chế tạo ít nhất 3 loại phù lục khác nhau" objectives="Tìm đọc thư tịch thường thức về chế phù.|Tiến hành chế thử thành công một phù lục.|Chế tạo thành công nhiều loại phù lục (từ 3 loại trở lên)."]
================
</generate_timeline_events_prompt_+prompts>
`;



