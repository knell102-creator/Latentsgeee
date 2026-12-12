/**
 * Quy tắc bắt buộc AI kể chuyện xuất thẻ <bối cảnh>...</bối cảnh> ở cuối mỗi lượt
 * để hệ thống cơ học trích xuất 0-API khi người dùng bấm nút Minh hoạ.
 */
export const SCENE_CONTEXT_TAG_RULE = `
<quy_tac_xuat_boi_canh>
   <luat_the_boi_canh_+quy_tac_xuat_boi_canh>
================
- **BẮT BUỘC XUẤT THẺ \`<bối cảnh>...</bối cảnh>\` Ở CUỐI LỜI KỂ MỌI LƯỢT:**
  + Vị trí đặt: Ngay **SAU thẻ đóng \`</content>\`** (nằm trước \`<update_data>\` và \`<choice>\`; nếu chế độ hiện tại không dùng thẻ \`</content>\` thì đặt ngay sau đoạn văn kể chuyện cuối cùng, trước \`<update_data>\` / \`<choice>\`).
  + Nội dung bên trong (ngắn gọn 1–2 câu súc tích, thuần trực quan thị giác): Ghi rõ **Thể loại / Thời đại thế giới + Không gian kiến trúc & môi trường hiện tại + Phong cách trang phục chung đặc trưng của thế giới/thời kỳ đó**.
  + **QUY ĐỊNH BẮT BUỘC VỀ BỐI CẢNH TIÊN HIỆP / HUYỀN HUYỄN / TU TIÊN:**
    * Nếu thế giới thuộc thể loại **tiên hiệp, huyền huyễn, tu tiên, kiếm hiệp, cổ phong Trung Hoa...**, BẮT BUỘC phải xác định rõ đây là **bối cảnh và hệ thống trang phục thời Đường (Tang Dynasty) của Trung Quốc** (kiến trúc điện các gỗ mái ngói cong thời Đường, Hán phục thời Đường như tề hung nhu quần, giao lĩnh đại tụ sam, viên lĩnh bào, đạo bào thời Đường).
    * TUYỆT ĐỐI CẤM ghi hay trộn lẫn các mô tả trang phục/vật dụng thời cận đại hoặc hiện đại Trung Quốc (như áo sườn xám, quân phục hiện đại, trang phục Dân Quốc).
    * Lưu ý: Nếu lời kể hoặc hồ sơ có nhắc đến **"áo dài"**, từ khóa này LUÔN là **áo dài truyền thống Việt Nam có chất liệu trơn**, không phải áo sườn xám.
  + Ví dụ minh họa đúng chuẩn:
    * \`<bối cảnh>Tiên hiệp / Tu tiên thời Đường Trung Quốc, điện các gỗ mái ngói cong và rừng trúc sương mù thời Đường, phong cách trang phục Hán phục thời Đường (tề hung nhu quần, đại tụ sam, đạo bào cổ phong thời Đường)</bối cảnh>\`
    * \`<bối cảnh>Châu Âu trung cổ, lâu đài đá xám và quảng trường lát cuội dưới ánh đuốc, phong cách trang phục hiệp sĩ giáp sắt và lễ phục quý tộc châu Âu trung cổ</bối cảnh>\`
    * \`<bối cảnh>Cyberpunk tương lai, đại lộ cao tầng ngập ánh đèn neon trong mưa đêm, phong cách trang phục cyberpunk / áo khoác techwear gắn mạch phát sáng</bối cảnh>\`
    * \`<bối cảnh>Đô thị hiện đại, phòng khách căn hộ cao cấp ánh đèn vàng ban đêm, phong cách trang phục đời thường hiện đại</bối cảnh>\`
  + Mục đích: Hệ thống cơ học sẽ tự bóc tách thẻ \`<bối cảnh>\` để tiêm thẳng vào quy trình tạo prompt vẽ ảnh khi người chơi bấm Minh hoạ. Tuyệt đối không bỏ sót thẻ này.
================
   </luat_the_boi_canh_+quy_tac_xuat_boi_canh>
</quy_tac_xuat_boi_canh>
`.trim();
