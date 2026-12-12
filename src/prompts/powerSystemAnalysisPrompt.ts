export function buildPowerSystemAnalysisPrompt(context: string): string {
  return `Bạn là một chuyên gia nghiên cứu bối cảnh nguyên tác các tác phẩm truyện.
Dựa trên cốt truyện/bối cảnh thế giới sau đây:
"CANON"

DASHBOARD NGUYÊN TÁC XÁC THỰC:
<CANON>
${context}
</CANON>

Nhiệm vụ: Trích xuất các Cảnh giới tu luyện chuẩn xác từ <CANON>.


 Yêu cầu: Hãy tra cứu, ước lượng và thiết lập một Hệ Thống Sức Mạnh phù hợp nhất với nội dung nguyên tác gồm Đại Cảnh Giới và Tiểu Cảnh Giới.
Yêu cầu:
1. Đại Cảnh Giới (majorRealmsRaw): Phải có ít nhất 5 đến 10 cảnh giới nối tiếp từ thấp đến cao, phân tách nhau bằng dấu " - ". (VD: với tác phẩm Phàm Nhân Tu tiên thì là: Luyện Khí - Trúc Cơ - Kết Đan - Nguyên Anh-..., với tác phẩm Konosuba thì là : Thám Hiểm Giả hạng F - Thám Hiểm Giả hạng E -..., với các tác phẩm không rõ ràng thì hãy quay về fallback cứng)
2. Tiểu Cảnh Giới (minorRealmsRaw): Các tầng nhỏ tương ứng trong mỗi cảnh giới (ví dụ: "Tầng 1 - Tầng 2 - Tầng 3 - Tầng 4 - Tầng 5 - Tầng 6 - Tầng 7 - Tầng 8 - Tầng 9 - Tầng 10", "Sơ Kỳ - Trung Kỳ - Hậu Kỳ - Đỉnh Phong", "Lơ mơ - tiểu thành - thành thạo - thành khí - đại thành",...).
Chú ý: 
• Phải lấy đúng tên gọi trong truyện (VD: 'Đấu Giả' thay vì 'Luyện Khí').
• Nếu là hệ thống phương tây (Cấp 1-100), hãy tuân thủ.

Hãy trả về kết quả dưới dạng JSON khớp chính xác với cấu trúc yêu cầu.`;
}
