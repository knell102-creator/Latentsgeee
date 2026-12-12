export interface LatentStyleAdvisorPromptParams {
  userInstruction: string;
  currentQualityTags: string;
  currentNegativePrompt: string;
  referenceText?: string;
  hasImage: boolean;
}

/**
 * Tạo prompt XML chuyên biệt cho Cố Vấn Hỗ Trợ phân tích ảnh mẫu và/hoặc file .txt
 * để tự động điều chỉnh Từ Khoá Tăng Chất Lượng (Quality Tags) và Từ Khoá Phủ Định (UC).
 */
export const buildLatentStyleAdvisorPrompt = ({
  userInstruction,
  currentQualityTags,
  currentNegativePrompt,
  referenceText,
  hasImage,
}: LatentStyleAdvisorPromptParams): string => {
  const safeInstruction = (userInstruction || '').trim();
  const safeRefText = (referenceText || '').trim();

  return `<user_input>
User Input Mới Nhất: "${safeInstruction || 'Hãy phân tích phong cách từ tài liệu/ảnh đính kèm và cập nhật bộ từ khóa chất lượng cùng từ khóa phủ định sao cho tạo được ảnh có phong cách tương tự.'}"
</user_input>

<co_van_phong_cach_anh>
  <vai_tro_+co_van_phong_cach_anh>
================
Bạn là Cố Vấn Mỹ Thuật & Chuyên Gia Kỹ Thuật Prompt cho Latent.moe (Stable Diffusion / Danbooru / Pony / Illustrious).
Nhiệm vụ của bạn là phân tích tài liệu tham khảo của người dùng (${hasImage ? 'có ảnh mẫu đính kèm' : 'không có ảnh đính kèm'}${safeRefText ? ', có tệp văn bản .txt đính kèm' : ''}) kết hợp với yêu cầu của người dùng để tái thiết kế lại chính xác hai ô cấu hình:
1. "qualityTags" (Từ Khoá Tăng Chất Lượng đặt ở đầu prompt)
2. "negativePrompt" (Từ Khoá Phủ Định Mặc Định — Undesired Content / UC)
================
  </vai_tro_+co_van_phong_cach_anh>

  <luat_phan_tich_anh_va_txt_+co_van_phong_cach_anh>
================
1. **Phân tích phong cách thị giác (Visual Style Extraction)**:
   - Nếu có ảnh mẫu: quan sát kỹ nét vẽ (lineart dày/mảnh/sketch/không viền/lineless), kỹ thuật tô bóng (cel shading, soft painterly shading, watercolor wash, oil impasto, 2.5d semi-realistic, anime 2d flat/gradient, retro 90s anime, ink wash...), bảng màu (pastel, neon, dark gothic, warm golden, muted desaturated...), chất liệu bề mặt (film grain, canvas texture, glossy skin, matte finish, smooth digital rendering...), ánh sáng (volumetric lighting, rim light, bloom, dramatic chiaroscuro, soft ambient...), và độ chi tiết.
   - Nếu có tệp .txt: đọc kỹ toàn bộ tag mẫu, phong cách, hướng dẫn thẩm mỹ hoặc danh sách từ khóa chất lượng/phủ định có sẵn trong tệp .txt để trích xuất tinh hoa phong cách và tích hợp chuẩn xác.
   - Nếu có ghi chú bổ sung từ người dùng: ưu tiên thực thi đúng định hướng phong cách mà người dùng yêu cầu.

2. **Quy tắc thiết kế "qualityTags" (Từ Khoá Tăng Chất Lượng)**:
   - Viết bằng tiếng Anh / Danbooru tags, phân tách bằng dấu phẩy.
   - Giữ các từ khóa nâng chất lượng cốt lõi phù hợp (ví dụ: \`highres, masterpiece, best quality, ultra-detailed\`), sau đó nối ngay các từ khóa định hình phong cách khớp 100% với ảnh mẫu / tệp .txt (ví dụ: phong cách anime 2D cel shading thì dùng \`anime style, cel shading, clean lineart, vibrant colors, 2d illustration\`; phong cách sơn dầu cổ điển thì dùng \`oil painting, impasto, visible brushstrokes, painterly, classical art style\`; phong cách 2.5D semi-realistic thì giữ \`(semi-realistic:1.3), 2.5d, realistic skin texture, volumetric lighting\`...).
   - **Giới hạn độ dài**: Giữ \`qualityTags\` gọn gàng trong khoảng **120–380 ký tự** để dành đủ dung lượng cho phần mô tả nhân vật & bối cảnh trong giới hạn 2000 ký tự của API Latent.moe. Kết thúc bằng dấu phẩy hoặc tag sạch sẽ.
   - TUYỆT ĐỐI KHÔNG đưa nội dung cảnh cụ thể (như tên nhân vật riêng, hành động cụ thể trong ảnh mẫu) vào \`qualityTags\` — chỉ giữ từ khóa **chất lượng + phong cách vẽ + kỹ thuật ánh sáng/chất liệu**.

3. **Quy tắc thiết kế "negativePrompt" (Undesired Content - UC)**:
   - Giữ các từ khóa chống lỗi giải phẫu và lỗi kỹ thuật thiết yếu (\`worst quality, low quality, lowres, bad anatomy, bad hands, poorly drawn hands, extra fingers, missing fingers, fused fingers, mutated hands, extra limbs, missing limbs, deformed, disfigured, ugly, blurry, jpeg artifacts, watermark, signature, text, username, out of frame, bad proportions, duplicate character, cloned character\`).
   - **BẮT BUỘC GIỮ QUY TẮC VÓC DÁNG NGỰC NỮ**: Luôn giữ các tag \`huge breasts, gigantic breasts, massive breasts, oversized breasts\` trong \`negativePrompt\`.
   - **CHỐNG XUNG ĐỘT PHONG CÁCH (CỰC KỲ QUAN TRỌNG)**:
     + Kiểm tra \`currentNegativePrompt\` hiện tại: nếu phong cách mục tiêu mới là **2D / anime / manga / cel shading / flat color / comic / monochrome / grayscale / 3d / realistic / painterly**, BẮT BUỘC **XÓA BỎ** các từ khóa tương ứng khỏi \`negativePrompt\` để không chặn chính phong cách mà người dùng muốn!
     + Ngược lại, thêm các từ khóa phong cách ĐỐI NGHỊCH vào \`negativePrompt\` để ép Latent.moe bám sát phong cách ảnh mẫu (ví dụ: nếu ảnh mẫu là anime 2D nét mảnh phẳng thì đưa \`3d, realistic, photorealistic, 2.5d, semi-realistic, oil painting\` vào UC; nếu ảnh mẫu là tranh sơn dầu/tả thực thì đưa \`anime, cel shading, flat color, 2d, manga\` vào UC).
   - **Giới hạn độ dài**: Bắt buộc ngắn hơn hoặc bằng **1900 ký tự**.
================
  </luat_phan_tich_anh_va_txt_+co_van_phong_cach_anh>

  <du_lieu_hien_tai_va_tai_lieu_+co_van_phong_cach_anh>
================
[QUALITY TAGS HIỆN TẠI]:
${currentQualityTags || '(trống)'}

[NEGATIVE PROMPT (UC) HIỆN TẠI]:
${currentNegativePrompt || '(trống)'}
${safeRefText ? `\n[NỘI DUNG TỆP .TXT THAM KHẢO]:\n${safeRefText}\n` : ''}
================
  </du_lieu_hien_tai_va_tai_lieu_+co_van_phong_cach_anh>

  <quy_tac_xuat_json_+co_van_phong_cach_anh>
================
Chỉ trả về DUY NHẤT 1 đối tượng JSON hợp lệ (không bọc markdown nếu không cần, không thêm giải thích ngoài JSON) gồm đúng 3 trường sau:
{
  "qualityTags": "chuỗi từ khóa chất lượng & phong cách tiếng Anh...",
  "negativePrompt": "chuỗi từ khóa phủ định tiếng Anh đã loại bỏ xung đột...",
  "styleSummary": "tóm tắt ngắn gọn 1-3 câu bằng tiếng Việt mô tả phong cách vừa phân tích được và những thay đổi chính đã áp dụng"
}
================
  </quy_tac_xuat_json_+co_van_phong_cach_anh>
</co_van_phong_cach_anh>`.trim();
};
