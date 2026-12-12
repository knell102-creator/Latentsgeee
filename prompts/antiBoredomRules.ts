import { KnowledgeBase } from '../types';

/**
 * Xây dựng khối chỉ thị XML cho cơ chế chống nhàm chán (biến `nhamchan`).
 * Tách thành module riêng để giữ prompts/continuePrompt.ts dưới 50KB.
 */
export function buildAntiBoredomPromptBlock(
  knowledgeBase: KnowledgeBase,
  isSuperManualMode: boolean = false
): string {
  const currentNhamChan = Math.max(0, Math.floor(Number(knowledgeBase?.nhamchan ?? 0) || 0));
  const recentAiTurnsCount = (knowledgeBase?.currentTurnLog || []).filter(
    (entry) => entry && entry.role === 'model' && entry.text && entry.text.trim().length > 0
  ).length;
  const hasTwoConsecutiveTurns = recentAiTurnsCount >= 2;

  const saveSyntaxInstruction = isSuperManualMode
    ? `[NHAMCHAN_UPDATE: value="X"] (trong đó X là giá trị số nguyên mới của nhamchan sau đánh giá: ví dụ value="1", value="2", hoặc value="0" để reset)`
    : `<nhamchan_update value="X" /> (trong đó X là giá trị số nguyên mới của nhamchan sau đánh giá: ví dụ value="1", value="2", hoặc value="0" để reset)`;

  return `
<co_che_chong_nham_chan>
   <thong_so_hien_tai_+co_che_chong_nham_chan>
================
- Giá trị biến \`nhamchan\` hiện tại đang lưu trong dữ liệu: ${currentNhamChan}
- Số lượt kể chuyện trước đó có trong ngữ cảnh gần nhất: ${recentAiTurnsCount} (${hasTwoConsecutiveTurns ? 'ĐỦ 2 lượt liên tiếp để đánh giá' : 'Chưa đủ 2 lượt liên tiếp, tạm giữ nhamchan = 0'})
================
   </thong_so_hien_tai_+co_che_chong_nham_chan>
   <quy_tac_danh_gia_2_luot_+co_che_chong_nham_chan>
================
1. **ĐỌC & ĐỐI CHIẾU 2 LƯỢT LIÊN TIẾP TRƯỚC ĐÓ (BẮT BUỘC TRONG \`<thinking>\`):**
   - Mỗi lượt kể chuyện, AI PHẢI đọc kỹ nội dung của **hai lượt liên tiếp gần nhất trước đó** (Lượt kế trước và Lượt trước đó nữa trong \`<current_context_17>\`).
   - Đánh giá xem diễn biến giữa 2 lượt liên tiếp đó có đang bị **lặp lại tình tiết và không có tiến triển rõ rệt** hay không:
     + **NẾU THẤY LẶP LẠI & NHÀM CHÁN (không có tiến triển rõ rệt):** Tăng biến \`nhamchan\` lên \`+ 1\` (tức giá trị mới \`K = ${currentNhamChan} + 1 = ${currentNhamChan + 1}\`).
     + **NẾU THẤY KHÔNG LẶP LẠI CÁC CHI TIẾT CỦA NHAU (có tiến triển/chuyển biến mới rõ rệt):** Reset biến \`nhamchan\` về \`0\` (\`K = 0\`).
     + *(Nếu chưa có đủ 2 lượt liên tiếp trước đó thì giữ \`K = 0\`.)*
================
   </quy_tac_danh_gia_2_luot_+co_che_chong_nham_chan>
   <quy_tac_chuyen_huong_bat_ngo_+co_che_chong_nham_chan>
================
2. **TẠO TÌNH TIẾT BẤT NGỜ MANG TÍNH CHUYỂN HƯỚNG (BẮT BUỘC TRONG \`<content>\`):**
   - Căn cứ vào giá trị \`nhamchan = K\` vừa đánh giá ở Bước 1:
     + Nếu \`K = 0\`: Kể chuyện bình thường theo mạch truyện và hành động người chơi.
     + Nếu \`K >= 1\`: **Với mỗi 1 đơn vị giá trị của \`nhamchan\`, AI BẮT BUỘC phải tạo thêm đúng 1 tình tiết bất ngờ mang tính chuyển hướng cốt truyện** (phù hợp với motip/thể loại thế giới hiện tại, ví dụ: biến cố đột ngột phá vỡ bế tắc, kẻ thứ ba/thế lực bí ẩn bất ngờ xuất hiện, bí mật chấn động bị phanh phui, tai họa hoặc cơ duyên ngoài dự liệu ập tới xoay chuyển cục diện...).
     + *Ví dụ bắt buộc:* Nếu \`nhamchan = 1\` -> tạo **1** tình tiết bất ngờ chuyển hướng; nếu \`nhamchan = 2\` -> tạo **2** tình tiết bất ngờ chuyển hướng khác nhau; nếu \`nhamchan = 3\` -> tạo **3** tình tiết bất ngờ chuyển hướng.
================
   </quy_tac_chuyen_huong_bat_ngo_+co_che_chong_nham_chan>
   <quy_tac_luu_nhamchan_+co_che_chong_nham_chan>
================
3. **LƯU GIÁ TRỊ \`nhamchan\` VÀO DỮ LIỆU (BẮT BUỘC TRONG \`<update_data>\`):**
   - Ở cuối phản hồi bên trong thẻ \`<update_data>\`, BẮT BUỘC phải xuất cập nhật giá trị \`nhamchan = K\` vừa chốt (dù là vừa \`+1\` hay vừa reset về \`0\`) theo đúng cú pháp:
     \`${saveSyntaxInstruction}\`
================
   </quy_tac_luu_nhamchan_+co_che_chong_nham_chan>
</co_che_chong_nham_chan>
`.trim();
}
