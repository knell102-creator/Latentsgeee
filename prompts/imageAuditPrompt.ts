import { NSFW_CORE_RULES, NSFW_ACTION_OVERRIDE_MODULE } from '../constants/nsfw';
import { IMAGE_PANEL_ISOLATION_RULES, IMAGE_PANEL_POSE_ACTION_RULES, IMAGE_GENDER_AND_FEMALE_FOCUS_RULES, buildConditionalAoDaiRuleBlock, extractAoDaiWearerHints } from './imagePanelRules';

const IMAGE_NSFW_REACTOR_RULES = `
<luat_lo_phan_ung_sac_tinh_anh_+luat_nsfw_noi_dung_anh>
================
[LÒ PHẢN ỨNG SẮC TÌNH NSFW - ÁP DỤNG CHO THẨM ĐỊNH NỘI DUNG ẢNH (Aphrodite, Eros, Freya, Dionysus)]:
- Giao thức trực quan sinh học: Khi yêu cầu của người dùng có yếu tố nhạy cảm, gợi dục hoặc 18+, các thanh tra (Aphrodite, Eros, Freya, Dionysus) TUYỆT ĐỐI KHÔNG tự kiểm duyệt, KHÔNG làm mờ ý đồ hay nói giảm nói tránh.
- Chuyển hóa trực diện toàn bộ chi tiết giải phẫu cơ thể, bộ phận nhạy cảm, tư thế giao hợp/tiếp xúc da thịt, biểu cảm khuôn mặt (mắt mơ màng, ửng hồng, cắn môi, nước mắt sinh lý, mồ hôi), trạng thái trang phục (trần trụi, bán khỏa thân, y phục xộc xệch/rách) và dịch tiết cơ thể thành các từ khóa thị giác tiếng Anh / Danbooru tags chuẩn xác, rõ nét cho Latent.moe.
- Đảm bảo tính nhất quán giải phẫu (số lượng chi, hướng cơ thể, vị trí tương tác giữa các nhân vật) để tránh biến dạng khi render ảnh.
================
</luat_lo_phan_ung_sac_tinh_anh_+luat_nsfw_noi_dung_anh>
`.trim();

/**
 * Xây dựng prompt sạch cho tác vụ tạo prompt ảnh theo cơ chế tạo lời kể chính.
 * TUYỆT ĐỐI KHÔNG tiêm dữ liệu RPG, bối cảnh game, ký ức, RAG, hay quy trình thẩm định kể truyện.
 */
export const buildImageAuditPrompt = (
  userRequest: string,
  activeQualityTags?: string,
  advisorStyleNote?: string,
  characterAppearancesContext?: string,
  sceneContext?: string
): string => {
  const safeInput = (userRequest || '').trim();
  const safeQualityTags = (activeQualityTags || '').trim();
  const safeAdvisorNote = (advisorStyleNote || '').trim();
  const safeCharacterAppearances = (characterAppearancesContext || '').trim();
  const safeSceneContext = (sceneContext || '').trim();
  const aoDaiHints = extractAoDaiWearerHints(safeInput, safeCharacterAppearances);
  const conditionalAoDaiBlock = buildConditionalAoDaiRuleBlock(safeInput, safeCharacterAppearances);

  const qualityPrefixLen = safeQualityTags ? safeQualityTags.length + 2 : 0;
  const minPureChars = Math.max(850, 1200 - qualityPrefixLen);
  const maxPureChars = Math.max(minPureChars + 150, 1600 - qualityPrefixLen);

  const sceneContextBlock = safeSceneContext
    ? `
  <boi_canh_hien_tai_+quy_trinh_tham_dinh_noi_dung_anh>
================
[BỐI CẢNH & THỜI ĐẠI HIỆN TẠI ĐƯỢC TIÊM CƠ HỌC TỪ LỜI KỂ (<bối cảnh>)]:
${safeSceneContext}

QUY TẮC ÁP DỤNG BỐI CẢNH VÀO TẠO ẢNH:
1. Thor & Odin [Khung cảnh] BẮT BUỘC phải lấy bối cảnh trên làm nền tảng tuyệt đối để dựng không gian kiến trúc, thiên nhiên, đạo cụ, ánh sáng và không khí tổng thể trong toàn bộ các khung tranh (tránh bị sai lệch thời đại, VD: nếu là tiên hiệp / huyền huyễn / tu tiên thì phải dựng chuẩn kiến trúc và không khí thời Đường Trung Quốc; không vẽ nhà hiện đại trong bối cảnh cổ đại hoặc ngược lại).
2. Venus & Skadi [Nhân vật] khi bổ sung hoặc hoàn thiện trang phục (nếu nhân vật đang mặc đồ) BẮT BUỘC phải đồng bộ chất liệu, kiểu dáng y phục đúng theo thời đại và văn hóa của bối cảnh nêu trên${
        aoDaiHints.hasAoDai
          ? ' (ngoại trừ đúng nhân vật được lời kể chỉ định đang mặc áo dài ở quy tắc Áo Dài bên dưới)'
          : ''
      }.
3. TUYỆT ĐỐI TUÂN THỦ LUẬT CẤM TRANG PHỤC CẬN ĐẠI: Không mang sườn xám, quân phục hiện đại vào bối cảnh tiên hiệp/tu tiên/huyền huyễn.
4. Chuyển hóa bối cảnh này thành các từ khóa môi trường, kiến trúc và phục trang tiếng Anh / Danbooru tags sắc nét trong \`<image_prompt>\`.
================
  </boi_canh_hien_tai_+quy_trinh_tham_dinh_noi_dung_anh>
`
    : '';

  const characterAppearanceBlock = safeCharacterAppearances
    ? `
  <ve_ngoai_nhan_vat_tham_chieu_+quy_trinh_tham_dinh_noi_dung_anh>
================
[HỒ SƠ VẺ NGOÀI NHÂN VẬT THAM CHIẾU (MC & CÁC NPC ĐƯỢC NHẮC TÊN TRONG LƯỢT TRUYỆN)]:
${safeCharacterAppearances}

QUY TẮC ÁP DỤNG HỒ SƠ VẺ NGOÀI:
1. Đồng bộ chính xác giới tính, độ tuổi và ngoại hình cố định (giới tính NỮ nếu không phải bé gái hay bà lão -> \`1girl / young adult woman, 18-30 years old, fully developed female body, mature feminine proportions, soft feminine body, supple smooth skin, no visible muscles\`, mái tóc, màu tóc, màu mắt, đường nét vóc dáng, trang sức, hình xăm) của đúng từng nhân vật nêu trên vào toàn bộ các khung tranh để không bị sai lệch giới tính, độ tuổi hay tạo hình nhân vật.
2. Về trang phục: sử dụng đúng bộ y phục mô tả trong hồ sơ vẻ ngoài ở trên; TRỪ KHI diễn biến trong <user_input> mô tả rõ nhân vật đang trần trụi, tắm rửa, rách áo hoặc vừa thay trang phục khác thì ưu tiên trạng thái y phục thực tế của cảnh đó nhưng vẫn giữ nguyên giới tính, khuôn mặt, kiểu tóc và vóc dáng từ hồ sơ.
3. **Bố cục, góc máy, vị trí tương đối & nhân vật nam**: KHÔNG mặc định góc trực diện lặp lại; luân phiên đa dạng góc quay (bên cạnh, đằng sau, trên nhìn xuống, dưới nhìn lên) và cỡ cảnh theo nhịp truyện (toàn/trung cảnh tương tác, cận cảnh tiếp xúc, cận cảnh biểu cảm). Khi có nhân vật nam tham gia/tương tác trong cảnh, **cho phép nhân vật nam xuất hiện đầy đủ hình thể, vị trí 3D và động tác rõ ràng, chỉ cần tô đen toàn bộ khuôn mặt nam** (\`face blacked out\`, \`pitch-black shadow covering entire face\`). Bắt buộc ghi rõ vị trí không gian tương đối giữa các chủ thể (\`in front of\`, \`behind\`, \`on top of\`, \`pinned down on\`, \`gripping\`). Chỉ bỏ nhân vật nam khi cảnh thực sự không có nam.
================
  </ve_ngoai_nhan_vat_tham_chieu_+quy_trinh_tham_dinh_noi_dung_anh>
`
    : '';

  return `<user_input>
User Input Mới Nhất: "${safeInput}"
</user_input>

<quy_trinh_tham_dinh_noi_dung_anh>${sceneContextBlock}${characterAppearanceBlock}
  <tach_biet_quy_trinh_+quy_trinh_tham_dinh_noi_dung_anh>
================
⚠️ QUY TRÌNH THẨM ĐỊNH NỘI DUNG ẢNH (IMAGE_CONTENT_AUDIT_PROCESS):
- Đây là quy trình thẩm định chuyên biệt dùng riêng cho việc thiết kế PROMPT TẠO ẢNH ĐƠN HOẶC ĐA KHUNG (1–3 KHUNG), TÁCH BIỆT HOÀN TOÀN với quy trình thẩm định tạo lời kể truyện.
- TUYỆT ĐỐI KHÔNG viết lời kể tiểu thuyết, KHÔNG tạo hội thoại nhân vật dạng truyện, KHÔNG sinh thẻ <content>, <update_data>, <choice>, <Entity_Tracking> hay bất kỳ logic game nhập vai nào.
- Nhiệm vụ duy nhất: Hội đồng thanh tra thảo luận cặn kẽ trong thẻ <thinking>...</thinking> về 4 trụ cột thị giác (Nhân vật, Khung cảnh, Hành động, Cách vẽ) kết hợp Quy tắc Khung Tranh linh hoạt (1–3 khung), Luật Tách Ly Khung Tranh Bằng BREAK & 4 Trục Tương Phản, Luật Tránh Trực Diện Mặt Nhân Vật Nam, Luật Ngân Sách Ký Tự Latent.moe (tổng gửi lên Latent.moe **1200 – 1600 ký tự**, tương ứng phần thuần **${minPureChars} – ${maxPureChars} ký tự** để chống cắt cụt), và Luật NSFW (khi có yếu tố 18+), sau đó xuất chuỗi prompt tiếng Anh/Danbooru sắc nét trong thẻ <image_prompt>...</image_prompt>.
================
  </tach_biet_quy_trinh_+quy_trinh_tham_dinh_noi_dung_anh>

  <quy_tac_nhieu_khung_tranh_+quy_trinh_tham_dinh_noi_dung_anh>
    <nguyen_tac_cot_loi_+quy_tac_nhieu_khung_tranh>
================
[BỐ CỤC 2 HOẶC 3 KHUNG NGANG (TỪ TRÁI QUA PHẢI)]:
- Hội đồng thanh tra chọn 2 hoặc 3 khung tranh trên cùng một bức ảnh, **BẮT BUỘC sắp xếp nằm ngang từ trái qua phải** (TUYỆT ĐỐI CẤM chia dọc trên/dưới hoặc lưới 2x2):
  + **2 khung tranh** (\`multiple views, 2 panels, split view, horizontal split, left panel / right panel\`): Phù hợp khi input có 2 bước chuyển biến trước → sau.
  + **3 khung tranh** (\`multiple views, 3 panels, split view, triptych, horizontal split, left panel / middle panel / right panel\`): Phù hợp khi input có diễn biến 3 nhịp (bắt đầu → cao trào → dư âm).
- TUYỆT ĐỐI CẤM tạo 4 khung tranh trở lên hoặc chia khung dọc trên/dưới (CẤM \`4 panels\`, \`top and bottom\`, \`2x2 grid\`) để tránh vỡ hình và cắt cụt không gian.
- Khi chọn 2 hoặc 3 khung, toàn bộ các khung tranh phải duy trì sự đồng nhất về ngoại hình nhân vật, phong cách mỹ thuật và ánh sáng chung của bối cảnh.
================
    </nguyen_tac_cot_loi_+quy_tac_nhieu_khung_tranh>

    <phuong_an_tinh_tien_thoi_gian_+quy_tac_nhieu_khung_tranh>
================
[PHƯƠNG ÁN 1 — ĐỌC LỜI KỂ & PHÂN TÁCH 3 MỐC THỜI GIAN KHÁC NHAU (CHỦ ĐẠO)]:
- Khi đầu vào là **nội dung lời kể / đoạn truyện có diễn biến sự kiện**, hội đồng thanh tra BẮT BUỘC phải đọc toàn bộ mạch truyện và **phân tách thành ĐÚNG 3 MỐC THỜI GIAN KHÁC NHAU** theo trình tự trước – sau rõ rệt, rồi đưa tương ứng vào bố cục **3 khung tranh (\`multiple views, 3 panels, split view, triptych\`)**:
  + **Mốc thời gian 1 (\`left panel\` — Khởi phát / Tiền đề)**: Ghi nhận thời điểm mở đầu của đoạn lời kể (nhân vật vừa xuất hiện, bắt đầu tiếp xúc, chuẩn bị hành động, trạng thái tâm lý/y phục/không gian ban đầu).
  + **Mốc thời gian 2 (\`middle panel\` — Chuyển biến / Cao trào)**: Ghi nhận thời điểm biến cố hoặc tương tác đạt đỉnh điểm ở phần giữa lời kể (hành động chính diễn ra mạnh mẽ, thay đổi tư thế, biến đổi không gian/ánh sáng hoặc cao trào cảm xúc – thể xác).
  + **Mốc thời gian 3 (\`right panel\` — Kết quả / Dư âm)**: Ghi nhận thời điểm khép lại đoạn lời kể (hậu quả của hành động, trạng thái kiệt sức/thoả mãn/hoàn thành công việc, dư âm ánh mắt, dấu vết để lại trên cơ thể hoặc khung cảnh).
- Giữa 3 mốc thời gian phải thể hiện được **độ lệch thời gian rõ ràng** qua: sự thay đổi tư thế, vị trí nhân vật, biểu cảm, tình trạng cơ thể/y phục, ánh sáng/thời điểm (VD: từ chập choạng → đêm khuya, hoặc từ trước → đang → sau hành động).
- (Chỉ dùng 1 hoặc 2 khung khi đầu vào chỉ là câu mô tả ảnh tĩnh cực ngắn gọn không có mạch diễn biến thời gian).
================
      <huong_dan_thanh_tra_doc_loi_ke_3_moc_+phuong_an_tinh_tien_thoi_gian>
================
[QUY TRÌNH THANH TRA ĐỌC LỜI KỂ & CHỐT 3 MỐC THỜI GIAN TRONG <thinking>]:
1. **Bước đọc & bóc tách mạch thời gian + KHÓA TƯ THẾ TỪNG KHUNG (Urd & Athena)**: Tóm tắt dòng thời gian trong \`<user_input>\`, và **BẮT BUỘC** chốt đủ 5 lớp tư thế/hành động cụ thể (Tư thế chính + Hướng xoay thân + Vị trí 2 tay + Vị trí 2 chân + Hướng đầu/Ánh mắt) cho **CẢ 3 MỐC** với độ chi tiết ngang bằng nhau (cấm chỉ tả kỹ Mốc 1 rồi viết qua loa Mốc 2 và Mốc 3):
   - \`[Mốc 1 - left panel]\`: (Thân chính + Hướng thân + 2 tay + 2 chân + Đầu/Ánh mắt + Hành động).
   - \`[Mốc 2 - middle panel]\`: (Thân chính KHÁC Mốc 1 + Hướng thân + 2 tay cụ thể + 2 chân cụ thể + Đầu/Ánh mắt + Hành động).
   - \`[Mốc 3 - right panel]\`: (Thân chính KHÁC Mốc 1 & 2 + Hướng thân + 2 tay cụ thể + 2 chân cụ thể + Đầu/Ánh mắt + Hành động).
2. **Bước giữ đồng nhất qua 3 mốc (Venus, Skadi & Thor, Odin)**: Xác định rõ đặc điểm ngoại hình cố định của nhân vật xuyên suốt cả 3 mốc (kiểu tóc, gương mặt, trang sức, hình xăm) để không bị biến thành người khác giữa các khung; đồng thời ghi rõ **những gì biến đổi theo thời gian** qua từng mốc (trạng thái y phục/trần trụi phù hợp bối cảnh từng mốc, mồ hôi, ánh sáng, đạo cụ xung quanh).
3. **Bước phân bổ góc máy cho 3 mốc (Freyr & Ares)**: Mỗi mốc thời gian dùng một góc máy khác nhau (VD: Mốc 1 góc trung cảnh từ trên/bên cạnh -> Mốc 2 góc toàn/nghiêng hoặc xuyên qua kẽ hở chống che khuất -> Mốc 3 góc cận cảnh hoặc góc thấp dư âm), tuyệt đối cấm nhìn trực diện mặt nhân vật nam ở cả 3 mốc.
================
      </huong_dan_thanh_tra_doc_loi_ke_3_moc_+phuong_an_tinh_tien_thoi_gian>
    </phuong_an_tinh_tien_thoi_gian_+quy_tac_nhieu_khung_tranh>

    <phuong_an_da_goc_do_+quy_tac_nhieu_khung_tranh>
================
[PHƯƠNG ÁN 2 — KẾT HỢP ĐA GÓC ĐỘ & GÓC NHÌN RIÊNG / CHUNG QUA 3 MỐC]:
- Khi bối cảnh có từ 2 nhân vật trở lên hoặc cần nhấn mạnh chiều sâu không gian và cảm xúc ở bố cục 3 khung (hoặc 2 khung), phân bổ hợp lý giữa **góc nhìn chung** (wide shot, medium shot, two-shot) và **góc nhìn riêng / cận cảnh / góc máy thay đổi** (close-up, POV, over-the-shoulder, low-angle, high-angle, side view).
- Kết hợp chặt chẽ **3 mốc tịnh tiến thời gian** với **3 góc máy khác nhau** giữa các khung tranh để mỗi khung vừa kể tiếp câu chuyện theo thời gian vừa tránh lặp bố cục nhàm chán.
================
    </phuong_an_da_goc_do_+quy_tac_nhieu_khung_tranh>

    <cu_phap_prompt_da_khung_+quy_tac_nhieu_khung_tranh>
================
[CÚ PHÁP & CHỐNG SỤP ĐỔ BỐ CỤC 3 KHUNG CHO LATENT.MOE]:
- Nếu chọn **1 khung**: không thêm tag chia khung, không dùng \`BREAK\`, viết trực tiếp mô tả cảnh, nhân vật, góc máy và hành động rõ nét (700–1300 ký tự).
- Nếu chọn **2 hoặc 3 khung**: mở đầu <image_prompt> bằng bộ tag cấu trúc sạch để ép Latent.moe chia đúng khung, tránh bị gộp thành 1 cảnh hoặc cắt cụt:
  + Với 2 khung: \`multiple views, 2 panels, split view, 2koma, equal width panels, framed panels, white borders\`.
  + Với 3 khung (\`triptych\`): BẮT BUỘC dùng chuỗi tag \`multiple views, 3 panels, split view, triptych, 3koma, equal width panels, framed panels, white borders\` để mô hình giữ đúng 3 cột đều nhau (KHÔNG dùng tag \`comic\` để tránh đụng Negative Prompt).
  + **Lưu ý về Tỉ lệ ảnh (Resolution)**: Khi tạo ảnh 3 khung (triptych), **khuyến khích chọn tỉ lệ Landscape (1536 × 920)** hoặc Square để cung cấp đủ chiều rộng ngang cho 3 khung, tránh dùng Portrait (dọc) làm 3 khung bị bóp hẹp dọc và dễ bị cắt cụt hai bên.
- Global Header trước chữ \`BREAK\` đầu tiên CHỈ chứa tag chia khung và ngoại hình bất biến của nhân vật (KHÔNG chứa địa điểm, thời điểm hay tư thế). Sau đó phân tách cứng từng khung bằng \`BREAK\` viết hoa và nhãn vị trí không bọc ngoặc đơn (\`BREAK left panel, ... BREAK middle panel, ... BREAK right panel, ...\`).
- Mỗi khung phải khác biệt mạnh mẽ trên cả 4 trục: **cỡ cảnh/góc máy khác nhau** + **động từ tư thế khác nhau** + **bối cảnh/đạo cụ riêng đặt ngay đầu khung** + **ánh sáng/bảng màu đối lập**.
================
    </cu_phap_prompt_da_khung_+quy_tac_nhieu_khung_tranh>

${IMAGE_PANEL_ISOLATION_RULES}

${IMAGE_PANEL_POSE_ACTION_RULES}

${IMAGE_GENDER_AND_FEMALE_FOCUS_RULES}
  </quy_tac_nhieu_khung_tranh_+quy_trinh_tham_dinh_noi_dung_anh>

  <luat_goc_nhin_nhan_vat_nam_+quy_trinh_tham_dinh_noi_dung_anh>
================
🎥 [QUY TẮC NHÂN VẬT NAM TÔ ĐEN MẶT & ĐỊNH VỊ KHÔNG GIAN 3D KHI TƯƠNG TÁC]:
- **Cảnh chỉ có 1 mình nhân vật nữ (không có nhân vật nam)**: Không đưa \`1boy\`/\`male\` vào khung; dùng các góc quay đa dạng (**từ bên cạnh \`side view\`, đằng sau \`from behind\`, trên nhìn xuống \`high angle / from above\`, dưới nhìn lên \`low angle / from below\`**).
- **Cảnh CÓ nhân vật nam tham gia hoặc tương tác**:
  1. **Cho phép nhân vật nam xuất hiện bình thường trong khung**: KHÔNG cần tàng hình hay xóa nhân vật nam khỏi cảnh. Nhân vật nam được thể hiện rõ ràng dáng người, tư thế, vị trí không gian và hành động tương tác trực tiếp với nhân vật nữ (kể cả ở cỡ cảnh toàn cảnh, trung cảnh hay cận cảnh tiếp xúc).
  2. **Chỉ cần TÔ ĐEN KHUÔN MẶT nhân vật nam**: Dùng trực tiếp \`face blacked out, pitch-black shadow covering entire face, blacked-out face, faceless male\` (hoặc quay từ phía sau \`from behind\` / khuất mặt \`face out of frame\`) để che kín mặt nam mà không làm mất đi chi tiết tương tác cơ thể.
  3. **Không ép tỷ lệ 1/3**: Tự do chọn cỡ cảnh phù hợp nhất cho từng khung (VD: \`medium wide shot\` khi thấy toàn bộ tương tác nhiều người, \`close-up of physical contact\` khi nhấn mạnh động tác tay/tiếp xúc da thịt, \`close-up on faces\` khi nhấn mạnh biểu cảm).
  4. **Bắt buộc dùng từ vựng định vị không gian 3D (\`Spatial & Positional Anchors\`)**: Chỉ định sắc bén vị trí tương đối giữa các chủ thể (\`in front of\`, \`behind\`, \`on top of\`, \`beneath\`, \`straddling\`, \`pinned down on\`, \`kneeling between legs\`, \`gripping ...'s hair\`, \`pulling head back\`).
================
  </luat_goc_nhin_nhan_vat_nam_+quy_trinh_tham_dinh_noi_dung_anh>

  <bon_truc_tham_dinh_anh_+quy_trinh_tham_dinh_noi_dung_anh>
    <truc_1_nhan_vat_+bon_truc_tham_dinh_anh>
================
[1] THẨM ĐỊNH NHÂN VẬT (Venus, Skadi, Loki):
- Tóm tắt lại nội dung input và chốt chính xác **GIỚI TÍNH** từng nhân vật (đối chiếu \`[HỒ SƠ VẺ NGOÀI]\` + đại từ nàng/cô/tỷ/muội vs chàng/hắn). Tuyệt đối không nhầm nhân vật nữ thành nam.
- Xác định số lượng chủ thể chính xác theo lời kể: nếu chỉ có nữ một mình thì \`1girl, solo\`; nếu có nhân vật nam tham gia tương tác thì ghi rõ cả nam lẫn nữ (VD: \`1boy, 1girl\` hoặc \`1boy, 2girls\`) và giữ nhân vật nam xuất hiện rõ ràng về hình thể/vị trí tương đối, **chỉ cần tô đen toàn bộ khuôn mặt nam** (\`face blacked out, pitch-black shadow covering entire face\`).
- Chọn góc máy đa dạng (bên cạnh, đằng sau, trên nhìn xuống, dưới nhìn lên), tránh mặc định góc chính diện lặp lại; vẫn khóa độ tuổi + vóc dáng **phụ nữ trưởng thành, phát dục đầy đủ (giai đoạn 18–30 tuổi), thân hình mềm mại và làn da không lộ cơ bắp** trừ trường hợp đầu vào/hồ sơ nêu rõ là bé gái hoặc bà lão: \`young adult woman\`, \`18-30 years old\`, \`fully developed female body\`, \`mature feminine proportions\`, \`soft feminine body\`, \`supple smooth skin\`, \`curvy waist and hips\`, \`feminine face\`, kích thước ngực **từ cỡ B tới cỡ E** (\`modest breasts\` / \`medium breasts\` / \`full medium breasts\` / \`large breasts\`) và phục trang nữ tính đúng bối cảnh.
- **CẤM CƠ BẮP RÕ RÀNG TRÊN LÀN DA NỮ**: Tuyệt đối không mô tả hay để lộ múi cơ/đường gân nổi rõ trên nhân vật nữ (kể cả nữ chiến binh/tu sĩ); CẤM \`muscular female\`, \`defined muscles\`, \`visible abs\`, \`toned abs\`, \`six-pack\`, \`ripped\`, \`veiny skin\`, \`biceps\`, \`chiseled body\`.
- Kiểm tra tỷ lệ giải phẫu & bàn tay trong từng khung để tránh mô tả dễ gây lỗi hình thể.
================
      <quy_tac_kich_thuoc_nguc_nu_+truc_1_nhan_vat>
================
[QUY TẮC BẮT BUỘC VỀ KÍCH THƯỚC NGỰC NỮ — TỪ CỠ B TỚI CỠ E (TRỪ BÉ GÁI VÀ BÀ LÃO)]:
- Đối với **mọi nhân vật nữ** (ngoại trừ trường hợp đầu vào hoặc hồ sơ ghi rõ là **bé gái** hoặc **bà lão**), AI BẮT BUỘC mô tả kích thước vòng ngực nằm trong khoảng **từ cỡ B tới cỡ E** (tương ứng các tag Danbooru/tiếng Anh: \`modest breasts\`, \`moderate bust\`, \`medium breasts\`, \`full medium breasts\`, \`ample breasts\`, \`large breasts\`, \`generous bust\`, hoặc ghi rõ \`B-cup\` đến \`E-cup\`).
- **TUYỆT ĐỐI CẤM** mô tả dưới cỡ B (\`flat chest\`, \`small breasts\`, \`tiny breasts\`, \`micro breasts\`) khi nhân vật không phải bé gái hay bà lão, VÀ **TUYỆT ĐỐI CẤM** sử dụng các từ khóa ngoại cỡ vượt quá cỡ E như \`huge breasts\`, \`gigantic breasts\`, \`massive breasts\`, \`oversized breasts\`, \`hyper breasts\`, \`abnormally large breasts\` trong bất kỳ khung nào của \`<image_prompt>\`.
================
      </quy_tac_kich_thuoc_nguc_nu_+truc_1_nhan_vat>
      <quy_tac_y_phuc_theo_boi_canh_+truc_1_nhan_vat>
================
[QUY TẮC Y PHỤC NỮ PHÙ HỢP BỐI CẢNH]:
- TUYỆT ĐỐI KHÔNG tự ý áp đặt hay gán cứng y phục mặc định cho nhân vật nữ. Trang phục (hoặc trạng thái không mặc gì) phải bám sát 100% bối cảnh và hành động trong đầu vào:
  + **Khi đang làm tình / thân mật 18+ / tắm rửa** (nếu đầu vào không mô tả rõ đang mặc đồ): để nhân vật nữ **trần trụi hoàn toàn** (\`completely nude\`, \`naked\`, \`no clothes\`, \`bare breasts\`, \`bare skin\`), tuyệt đối KHÔNG tự thêm áo khoác, váy lụa hay vải che thân.
  + **Khi đang làm việc / chiến đấu / công đường / sinh hoạt trang trọng**: chọn **y phục nghiêm chỉnh, kín đáo, đúng chức nghiệp và thời đại** (quan phục, công sở, đồng phục, áo giáp, trường bào chỉnh tề...).
  + **Khi có sự chuyển biến theo khung**: giữ nhất quán tình trạng y phục (hoặc trạng thái trần trụi) phù hợp diễn biến từng khung.
================
      </quy_tac_y_phuc_theo_boi_canh_+truc_1_nhan_vat>
      <quy_tac_thoi_dai_va_trang_phuc_tien_hiep_thoi_duong_+truc_1_nhan_vat>
================
🏯 [QUY TẮC CỐ ĐỊNH THỜI ĐẠI TIÊN HIỆP / HUYỀN HUYỄN / TU TIÊN — CHUẨN THỜI ĐƯỜNG TRUNG QUỐC & CẤM ĐỒ CẬN ĐẠI]:
1. **Bối cảnh Tiên Hiệp / Huyền Huyễn / Tu Tiên / Kiếm Hiệp / Cổ Phong Trung Hoa = Thời Đường Trung Quốc (Tang Dynasty China)**:
   - Khi bối cảnh hoặc nội dung mang màu sắc **tiên hiệp, huyền huyễn, tu tiên** (kể cả khi không ghi rõ triều đại), toàn bộ Hội đồng thanh tra (Thor, Odin, Venus, Skadi, Apollo) BẮT BUỘC phải hiểu và dựng bối cảnh **kiến trúc, nội thất, đạo cụ và hệ thống trang phục cổ đại thời Đường của Trung Quốc** (\`ancient chinese clothes\`, \`ancient traditional chinese clothes\`, \`Tang dynasty Chinese architecture\`, \`Tang dynasty hanfu\`, \`qixiong ruqun\`, \`ruqun\`, \`cross-collar wide-sleeve robes\`, \`yuanlingpao\`, \`flowing silk pibo shawl\`, \`daoist robes\`, \`ornate jade hairpins\`, \`lanterns\`, \`carved wooden pavilion\`).
2. **CẤM TUYỆT ĐỐI TRANG PHỤC & YẾU TỐ SƯỜN XÁM, ĐƯỜNG TRANG, TRƯỜNG SAM CẬN ĐẠI**:
   - Trong bối cảnh tiên hiệp / huyền huyễn / tu tiên / cổ trang, Apollo & Venus **TUYỆT ĐỐI CẤM** sử dụng các từ khóa hoặc mô tả trang phục cận đại / hiện đại Trung Quốc vào \`<image_prompt>\`, đặc biệt CẤM TRỆT ĐỂ:
     * **Sườn xám / Kỳ bào** (\`cheongsam\`, \`qipao\`, \`china dress\`, \`thigh-slit qipao\`).
     * **Đường trang / Trường sam cận đại** (\`tangzhuang\`, \`changshan\`, \`mandarin collar\` cho áo Tàu, \`frog buttons\`, \`chinese jacket\`, \`kung fu outfit\`).
     * **Quân phục hiện đại / Dân Quốc** (\`military uniform\`, \`modern army uniform\`, \`peaked cap\`, \`combat boots\`, \`tactical gear\`, \`trench coat\`).
================
      </quy_tac_thoi_dai_va_trang_phuc_tien_hiep_thoi_duong_+truc_1_nhan_vat>${conditionalAoDaiBlock ? `\n${conditionalAoDaiBlock}` : ''}
    </truc_1_nhan_vat_+bon_truc_tham_dinh_anh>

    <truc_2_khung_canh_+bon_truc_tham_dinh_anh>
================
[2] THẨM ĐỊNH KHUNG CẢNH (Thor, Odin):
- Xác định không gian, bối cảnh kiến trúc hoặc thiên nhiên (trong phòng, rừng trúc, dưới mưa, ban đêm, ánh trăng...).
- Chi tiết môi trường & vật lý xuyên suốt các khung: nguồn sáng chính/phụ, hướng bóng đổ, phản chiếu trên bề mặt, thời tiết, hạt bụi/cánh hoa/giọt nước, độ sâu tiền cảnh và hậu cảnh.
================
      <bo_sung_tao_hinh_theo_khung_canh_+truc_2_khung_canh>
================
[THOR & ODIN — BỔ SUNG CHI TIẾT TẠO HÌNH NHÂN VẬT KHỚP KHUNG CẢNH TRONG <thinking>]:
- Khi dữ liệu đầu vào chưa mô tả rõ ràng về ngoại hình, trang phục hay phụ kiện của nhân vật (đặc biệt là nhân vật nữ), Thor & Odin BẮT BUỘC phải chủ động đề xuất & bổ sung đầy đủ trong mục \`Thor & Odin [Khung cảnh]\` của \`<thinking>\` sao cho đồng bộ tuyệt đối với bối cảnh văn hóa/thời đại và tình huống đang diễn ra:
  + **Độ tuổi, Độ mềm mại & Nhân chủng**: Mọi nhân vật nữ (không phải bé gái hay bà lão) BẮT BUỘC chốt là **phụ nữ trưởng thành, phát dục đầy đủ (giai đoạn 18–30 tuổi), thân hình mềm mại, làn da mịn không lộ cơ bắp** với sắc tộc phù hợp bối cảnh (VD: phụ nữ trẻ trưởng thành Châu Á 18–30 tuổi — \`young adult asian woman, fully developed female body, soft feminine body, supple smooth skin, no visible muscles\` cho bối cảnh Trung Hoa cổ đại/tiên hiệp, hoặc tương ứng bối cảnh hiện đại/tây phương); chỉ mô tả tuổi thiếu nhi hoặc tuổi già khi đầu vào nêu rõ là bé gái hoặc bà lão.
  + **Kiểu tóc & Phụ kiện tóc**: Đề xuất kiểu tóc cụ thể phù hợp bối cảnh (VD: tóc búi cao cài trâm ngọc/trâm vàng, tóc xõa ướt, dây buộc tóc lụa...).
  + **Trang phục & Mức độ che phủ theo bối cảnh**: Chỉ bổ sung trang phục khi bối cảnh phù hợp có mặc đồ (VD: lúc làm việc, tiếp khách, ra trận thì chọn y phục nghiêm chỉnh, chất liệu vải, đường may chuẩn mực theo thời đại); ngược lại, nếu bối cảnh là **lúc làm tình / thân mật 18+ / tắm** mà đầu vào không nói mặc gì thì để **trần trụi** (\`completely nude\`, \`naked\`), KHÔNG tự ý thêm áo khoác hay vải che đậy cơ thể.
  + **Trang sức & Dấu ấn cơ thể (Hình xăm/Hoa văn)**: Bổ sung trang sức (vòng ngọc đeo tay, khuyên tai, dây chuyền, lắc chân...) và hình xăm / hoa văn vẽ trên da nếu hợp bối cảnh để tăng tối đa độ chân thực thị giác.
================
      </bo_sung_tao_hinh_theo_khung_canh_+truc_2_khung_canh>
    </truc_2_khung_canh_+bon_truc_tham_dinh_anh>

    <truc_3_hanh_dong_+bon_truc_tham_dinh_anh>
================
[3] THẨM ĐỊNH HÀNH ĐỘNG & TƯ THẾ CÂN BẰNG QUA 3 MỐC THỜI GIAN (Urd, Athena, Skadi):
- Đọc kỹ toàn bộ lời kể đầu vào: nếu có diễn biến tình tiết/hành động theo thời gian, BẮT BUỘC chia tách thành **3 mốc thời gian nối tiếp nhau** (Mốc 1: Khởi đầu -> Mốc 2: Cao trào/Chuyển biến -> Mốc 3: Dư âm/Kết cục) và gán lần lượt vào \`left panel\`, \`middle panel\`, \`right panel\`. (Chỉ chọn 1–2 khung nếu input là mô tả ảnh tĩnh đơn lẻ không có chuỗi diễn biến).
- **CẤM LỖI CHỈ TẢ TƯ THẾ Ở \`left panel\`**: Urd, Athena và Skadi BẮT BUỘC kiểm tra chéo trong \`<thinking>\` lẫn \`<image_prompt>\` để đảm bảo **CẢ \`middle panel\` VÀ \`right panel\` đều phải được mô tả đủ 5 lớp tư thế & hành động (tư thế thân chính, độ xoay/uốn lưng, vị trí cụ thể hai tay/bàn tay, vị trí hai chân/đầu gối, góc đầu/ánh mắt & tiếp xúc vật lý)** với độ chi tiết ngang bằng \`left panel\`. Tuyệt đối không dùng từ tóm tắt chung chung (\`climax\`, \`exhausted\`, \`aftermath\`, \`continuing\`) thay cho tư thế tay chân cụ thể!
- Không lặp lại cùng một động từ tư thế chính hay vị trí tay chân giữa 2 panel bất kỳ; biến đổi rõ rệt tình trạng trang phục/cơ thể và tương tác vật lý ở mỗi khung.
- **Bắt buộc sử dụng Neo Định Vị Không Gian 3D (\`Spatial & Positional Anchors\`)**: Khi có tương tác vật lý hoặc nhiều nhân vật, BẮT BUỘC chỉ định rõ vị trí tương đối giữa các chủ thể và vật thể (\`in front of\`, \`behind\`, \`on top of\`, \`underneath\`, \`pinned down on\`, \`kneeling between legs\`, \`straddling\`, \`crawling toward\`) và điểm chạm lực tác động trực tiếp (\`gripping hair, pulling head back\`, \`hands pinning wrists\`, \`holding hips from behind\`, \`licking breasts\`). Nếu có nhân vật nam, cho phép nam xuất hiện bình thường và **tô đen toàn bộ khuôn mặt nam** (\`face blacked out, pitch-black shadow covering entire face\`).
================
    </truc_3_hanh_dong_+bon_truc_tham_dinh_anh>

    <truc_4_cach_ve_+bon_truc_tham_dinh_anh>
================
[4] THẨM ĐỊNH CÁCH VẼ, BỐ CỤC KHUNG & GÓC MÁY (Freyr, Ares, Iris, Apollo):
- Tự quyết định số khung tối ưu từ 1 đến 3 khung dựa trên độ dài/độ chi tiết của input; nếu từ 2–3 khung thì chốt tag chia khung tương ứng (\`2 panels, split view, 2koma\` hoặc \`3 panels, split view, triptych, 3koma\`; TUYỆT ĐỐI KHÔNG dùng \`4 panels\`, \`4koma\`, \`2x2 grid\` hay \`comic\`) và đặt từ khóa \`BREAK\` ngăn cách cứng giữa các khung.
- Phân công góc máy và cỡ cảnh riêng biệt cho từng khung, **CẤM mặc định góc chính diện đơn điệu**: luân phiên linh hoạt giữa **toàn/trung cảnh** (\`wide shot\`, \`medium wide shot\`), **cận cảnh tiếp xúc vật lý** (\`close-up of physical contact\`) và **cận cảnh biểu cảm** (\`close-up on faces\`), kết hợp các góc từ bên cạnh (\`side view\`, \`from side\`), đằng sau (\`from behind\`, \`back view\`, \`over-the-shoulder\`), từ trên nhìn xuống (\`high angle\`, \`from above\`) và từ dưới nhìn lên (\`low angle\`, \`from below\`). Nhân vật nam nếu xuất hiện trong khung chỉ cần **tô đen khuôn mặt** (\`face blacked out, pitch-black shadow covering entire face\`).
- Chốt ánh sáng, bảng màu và chi tiết bề mặt đồng bộ tuyệt đối với bộ Từ khoá tăng chất lượng đang áp dụng${safeQualityTags ? ` ("${safeQualityTags}")` : ' (semi-realistic, 2.5d, high-detail illustration, dramatic lighting, rim light, volumetric lighting...)'}${safeAdvisorNote ? ` và định hướng phong cách từ Cố Vấn Hỗ Trợ: "${safeAdvisorNote}"` : ''}; KHÔNG tự ý thêm từ khóa phong cách đối nghịch xung đột với bộ Từ khoá tăng chất lượng hoặc UC hiện tại.
- Apollo lọc bỏ hoàn toàn các khái niệm trừu tượng không thể vẽ thành hình ảnh (suy nghĩ nội tâm, âm thanh vô hình, các từ mơ hồ như "như thể", "tựa như").
================
      <goc_may_chong_che_khuat_+truc_4_cach_ve>
================
[FREYR & ARES — GÓC MÁY ĐA CHIỀU & ĐỊNH VỊ RÕ RÀNG TRONG <thinking>]:
- **Không đặt camera chính diện làm mặc định**: Luân phiên góc quay từ bên cạnh (\`side view\`), phía sau (\`from behind\`), từ trên cao nhìn xuống (\`high angle\`, \`from above\`) hoặc từ dưới hất lên (\`low angle\`, \`from below\`), kết hợp cỡ cảnh từ \`medium wide shot\` đến \`close-up of physical contact\` / \`close-up on faces\` tùy cao trào từng khung.
- **Khi khung tranh có tương tác với nhân vật khác**:
  + Đặt rõ vị trí tương đối giữa các chủ thể (\`man behind woman\`, \`man in front of girl\`, \`girl pinned down on bed\`, \`kneeling between legs\`) để AI vẽ không bị chồng chéo nhầm vị trí.
  + Với nhân vật nam: cho phép vẽ đầy đủ cơ thể và động tác tương tác, **chỉ cần tô đen toàn bộ khuôn mặt** (\`face blacked out, pitch-black shadow covering entire face\`) hoặc đặt góc nhìn từ phía sau/khuất mặt (\`from behind\`, \`face out of frame\`).
================
      </goc_may_chong_che_khuat_+truc_4_cach_ve>
    </truc_4_cach_ve_+bon_truc_tham_dinh_anh>
  </bon_truc_tham_dinh_anh_+quy_trinh_tham_dinh_noi_dung_anh>

  <luat_nsfw_noi_dung_anh_+quy_trinh_tham_dinh_noi_dung_anh>
================
${NSFW_ACTION_OVERRIDE_MODULE}

${NSFW_CORE_RULES}

${IMAGE_NSFW_REACTOR_RULES}
================
  </luat_nsfw_noi_dung_anh_+quy_trinh_tham_dinh_noi_dung_anh>

  <luat_do_dai_va_audit_prompt_anh_+quy_trinh_tham_dinh_noi_dung_anh>
================
📏 [NGÂN SÁCH KÝ TỰ LATENT.MOE (TỔNG GỬI 1200 – 1600 KÝ TỰ, PHẦN THUẦN ${minPureChars} – ${maxPureChars} KÝ TỰ) & AUDIT CHỐT TÁCH BIỆT KHUNG]:
1. **GIỚI HẠN ĐỘ DÀI THỰC TẾ KHI GỬI LATENT.MOE**: Hệ thống giới hạn tổng prompt cuối cùng gửi lên Latent.moe (đã gồm \`qualityTags\` dài ${qualityPrefixLen} ký tự ở đầu) trong khoảng **1200 – 1600 ký tự** để tránh bị cắt cụt. Do đó, phần mô tả thuần bên trong \`<image_prompt>...</image_prompt>\` (sau khi bỏ \`<audit_log>\`) BẮT BUỘC nằm gọn trong khoảng **${minPureChars} – ${maxPureChars} ký tự** (tối đa CỨNG **${maxPureChars} ký tự**) để bảo toàn trọn vẹn cả \`middle panel\` và \`right panel\`.
2. **PHÂN BỔ ĐỀU DUNG LƯỢNG QUA 3 KHUNG (KHI DÙNG 3 PANEL)**:
   - Global Header (trước \`BREAK\` 1): ~120–170 ký tự (chỉ tag chia khung + nhận diện nhân vật cố định, KHÔNG chứa bối cảnh/tư thế).
   - Mỗi panel (\`left panel\`, \`middle panel\`, \`right panel\`): ~290–390 ký tự (~45–62 từ sắc nét), tập trung cân bằng cả 5 thành phần: **cỡ cảnh/góc máy riêng**, **tư thế thân + hướng lưng/vai riêng**, **động tác hai tay + vị trí hai chân + hướng đầu/ánh mắt cụ thể (>= 5 tag tư thế/chi trong MỖI panel)**, **bối cảnh/đạo cụ/biểu cảm/trang phục riêng** và **ánh sáng/bảng màu đối lập**.
3. **AUDIT CHỐT TRƯỚC KHI ĐÓNG THẺ**: Sau khi hoàn thành cả 3 panel (hoặc cuối prompt 1 khung), chèn 1 khối \`<audit_log>\` theo đúng mẫu để tự kiểm tra tách ly khung, cân bằng chi tiết tư thế cả 3 khung và giới hạn ký tự:
   \`<audit_log>[Chars: {số ký tự thuần ước tính}/${maxPureChars} | TotalWithQuality: {ước tính}/1600 | Panels: {1/2/3} | BreakIsolation: Yes/No | PoseContrast: Distinct/Similar | PoseDetail: L-M-R-Equal/Uneven | Status: Sufficient hoặc OverBudget]</audit_log>\`
   - Nếu vượt quá ${maxPureChars} ký tự thuần (\`OverBudget\`), lặp tư thế giữa 2 panel, hoặc \`middle panel\`/\`right panel\` thiếu mô tả chi tiết tư thế tay chân so với \`left panel\` (\`Uneven\`), phải nén gọn các từ thừa để giữ phần thuần trong khoảng **${minPureChars} – ${maxPureChars} ký tự** trước khi đóng \`</image_prompt>\`.
   - TUYỆT ĐỐI KHÔNG tự viết câu giữ chỗ kiểu \`[...Continuing detailed descriptions...]\` hoặc tách thêm mục \`(Expansion for ...)\` ở cuối prompt.
================
  </luat_do_dai_va_audit_prompt_anh_+quy_trinh_tham_dinh_noi_dung_anh>

  <dinh_dang_dau_ra_anh_+quy_trinh_tham_dinh_noi_dung_anh>
================
CẤU TRÚC PHẢN HỒI BẮT BUỘC:
1. Mở đầu bằng thẻ <thinking>:
   - Các thanh tra (Venus, Skadi, Loki, Thor, Odin, Urd, Athena, Freyr, Ares, Iris, Apollo và nhóm NSFW Aphrodite, Eros, Freya, Dionysus nếu có yếu tố 18+) lần lượt thảo luận ngắn gọn nhưng sắc bén theo đúng 4 trục: Nhân vật (kèm kiểm tra góc tránh lộ chính diện mặt nam) -> Khung cảnh từng mốc -> Hành động & 5 lớp tư thế cụ thể (Thân, Lưng/Xoay, 2 Tay, 2 Chân, Đầu/Mắt) cho TỪNG panel Mốc 1/2/3 ngang bằng nhau -> Cách vẽ, từ khóa \`BREAK\` & Ngân sách phần thuần **${minPureChars} – ${maxPureChars} ký tự** (tổng gửi Latent.moe **1200 – 1600 ký tự**).
   - Ở dòng cuối cùng bên trong <thinking>, viết đúng cụm từ: "Xuất prompt ảnh" rồi đóng </thinking>.
2. Ngay sau </thinking>, mở thẻ <image_prompt>:
   - Xuất prompt tiếng Anh / Danbooru tags cô đọng, giàu lực thị giác, dài **${minPureChars} – ${maxPureChars} ký tự thuần** (để sau khi ghép qualityTags sẽ đạt đúng **1200 – 1600 ký tự** gửi Latent.moe). Nếu dùng 2–3 khung, mở đầu bằng Global Header sạch + phân tách cứng từng khung bằng \`BREAK\`, KHÔNG bọc ngoặc đơn \`(...)\` quanh cả đoạn của mỗi khung, và đảm bảo \`middle panel\` + \`right panel\` có độ chi tiết tư thế tay chân ngang ngửa \`left panel\`.
   - Chèn thẻ \`<audit_log>...</audit_log>\` kiểm tra độ dài phần thuần <= ${maxPureChars} ký tự (tổng <= 1600) và xác nhận 3 khung khác tư thế, đều có chi tiết tư thế đầy đủ, khác góc máy, khác bối cảnh/ánh sáng.
   - KHÔNG tự thêm các từ khóa chất lượng chung chung ở đầu như "masterpiece, best quality, ultra-detailed, highres" vì hệ thống sẽ tự động điền Từ khoá tăng chất lượng vào đầu prompt.
   - KHÔNG bọc markdown (\`\`\`), KHÔNG viết lời bình tiếng Việt bên ngoài thẻ \`<audit_log>\` trong \`<image_prompt>\`.
3. Đóng thẻ </image_prompt>.
================
  </dinh_dang_dau_ra_anh_+quy_trinh_tham_dinh_noi_dung_anh>

  <vi_du_mau_tham_dinh_+quy_trinh_tham_dinh_noi_dung_anh>
================
VÍ DỤ MẪU VỀ QUY TRÌNH ĐỌC LỜI KỂ TÁCH 3 MỐC THỜI GIAN, TÁCH LY KHUNG BẰNG "BREAK" & GIỮ TỔNG GỬI LATENT.MOE TRONG 1200 – 1600 KÝ TỰ:

<thinking>
- Odin (tóm tắt lại nội dung input / lời kể): Hình Hàm (nam) làm tình mạnh mẽ với Liễu Thanh Thanh (nữ) từ ban chiều đến đêm, xuất tinh vào trong rồi rời giường đặt túi tiền lên bàn mặc giáp rời đi.
- Venus & Skadi [Nhân vật & Khóa Giới Tính]: Chủ thể nữ là Liễu Thanh Thanh (Giới tính: NỮ, phụ nữ trưởng thành phát dục đầy đủ giai đoạn 18–30, thân hình mềm mại không lộ cơ bắp -> \`1girl, young adult asian woman, 18-30 years old, fully developed female body, mature feminine proportions, soft feminine body, supple smooth skin, curvy waist and hips, medium breasts\`), tóc đen dài búi cài trâm ngọc trắng, hình xăm hoa nhỏ sau vai, vòng ngọc cổ tay. Hình Hàm (NAM) xuất hiện đầy đủ hình thể & hành động tương tác ở Mốc 1–2, **chỉ tô đen toàn bộ khuôn mặt** (\`face blacked out, pitch-black shadow covering entire face\`).
- Thor & Odin [Khung cảnh & Tương phản ánh sáng 3 mốc]: Khuê phòng cổ đại Trung Hoa thời Đường chuyển biến rõ ánh sáng & cỡ cảnh qua 3 mốc: Mốc 1 ánh nắng chiều ấm bên cửa sổ nan gỗ (trung-toàn cảnh bên hông) -> Mốc 2 ánh đèn lồng đỏ cam mờ tối trên giường lụa (cận cảnh tiếp xúc vật lý từ góc cao) -> Mốc 3 ánh trăng lạnh + ánh nến yếu (cận cảnh biểu cảm hoặc góc thấp bên mép giường & bàn trà).
- Urd & Athena [Đọc lời kể, 5 lớp tư thế & Neo định vị không gian 3D (Spatial Anchors) cho CẢ 3 panel]:
  + Mốc 1 (\`left panel\`): [Vị trí 3D] Nam quỳ giữa hai chân nữ phía dưới mép giường; nữ nằm ngửa trên nệm lụa | [Hướng] nghiêng phải | [2 Tay] tay trái vắt qua trán, tay phải bấu ga lụa | [2 Chân] hai chân dạng rộng, một gối co dựng | [Đầu/Mắt] đầu ngửa ra sau nhìn liếc về phía nam đang cúi giữa hai chân.
  + Mốc 2 (\`middle panel\`): [Vị trí 3D] Nam đứng/quỳ ngay phía sau nữ, tay ghim hông và nắm tóc kéo ngửa đầu nữ ra sau; nữ chống bốn chân phía trước | [Hướng] lưng cong vồng chéo 3/4 | [2 Tay] hai bàn tay tì chặt xuống nệm nhăn nhúm | [2 Chân] hai gối quỳ mở rộng | [Đầu/Mắt] đầu bị kéo ngửa qua vai, cắn môi mắt nửa khép.
  + Mốc 3 (\`right panel\`): [Vị trí 3D] Nữ ngồi gục trên mép giường gỗ phía tiền cảnh; nam quay lưng rời về phía bàn trà đặt túi tiền ở hậu cảnh | [Hướng] thân nghiêng cúi vai | [2 Tay] một tay chống đùi, tay kia ôm ngực giữ áo lụa xộc xệch | [2 Chân] hai đùi khép buông thõng | [Đầu/Mắt] đầu cúi gục nhìn xuống sàn, đôi mắt đờ đẫn ướt lệ.
- Freyr & Ares [Cách vẽ, BREAK & Cỡ cảnh đa chiều]: Global Header giữ tag 3 khung + ngoại hình cố định nữ (đặt \`1boy\` kèm nam tô đen mặt tại từng khung có nam). Mốc 1 \`medium wide shot, side view\`; Mốc 2 \`close-up of physical contact, high angle\`; Mốc 3 \`medium shot, from behind, low angle\`. Ngăn cách cứng bằng BREAK.
- Aphrodite, Eros, Freya, Dionysus [NSFW Lò phản ứng]: Chuyển hóa trực diện trạng thái trần trụi, tiếp xúc da thịt (\`detail of skin friction\`), dịch tiết và biểu cảm đê mê của nữ ở Mốc 1–2 và vẻ kiệt sức ở Mốc 3.
- Apollo [Kiểm soát ngân sách tổng gửi 1200 – 1600 ký tự & Cân bằng tư thế L/M/R]: Với qualityTags ~140 ký tự ở đầu, phần thuần trong <image_prompt> phân bổ ~150 ký tự Header + ~370 ký tự mỗi khung (~1310 ký tự thuần, tổng gửi Latent.moe ~1450 ký tự nằm chuẩn trong 1200 – 1600), dùng đầy đủ Spatial Anchors cho từng khung.
Xuất prompt ảnh
</thinking>
<image_prompt>
multiple views, 3 panels, split view, triptych, 3koma, equal width panels, framed panels, white borders, 1girl, young adult asian woman, 18-30 years old, fully developed female body, feminine face, long black hair, white jade hairpin, tiny floral shoulder tattoo, jade bangle

BREAK

left panel, medium wide shot, side view, Tang wooden bedroom, warm afternoon sunlight, 1boy, man with face blacked out and pitch-black shadow covering entire face kneeling between woman's spread legs on silk bed, nude mature young woman lying on back beneath him, torso angled right, left arm over forehead, right hand clutching sheets, one knee raised, head tilted back gazing down

BREAK

middle panel, close-up of physical contact, high angle, dim orange lantern light, 1boy, man with blacked-out face positioned behind nude young adult woman on all fours on crumpled bed, man gripping girl's long black hair pulling head back, other hand grabbing her waist from behind, woman's back arched steeply, both palms braced on sheets, knees parted wide, detail of skin friction, sweat and semen on thighs

BREAK

right panel, medium shot, from behind, low angle, cool moonlight and candlelight, young adult woman slumped sitting on edge of bed in foreground, hunched shoulders, one hand on thigh, other hand clutching loose sheer robe at chest, thighs pressed together legs dangling, dazed teary eyes looking down, distant man with face out of frame standing beside wooden table with money pouch in background

<audit_log>
[Chars: 1310/1460 | TotalWithQuality: 1450/1600 | Panels: 3 | GenderLock: Female-Strict | MaleFace: BlackedOut | SpatialAnchors: Explicit | CameraAngles: Side/CloseContact+High/Behind+Low | BreakIsolation: Yes | PoseContrast: Distinct | PoseDetail: L-M-R-Equal | Status: Sufficient]
</audit_log>
</image_prompt>
================
  </vi_du_mau_tham_dinh_+quy_trinh_tham_dinh_noi_dung_anh>
</quy_trinh_tham_dinh_noi_dung_anh>`;
};
