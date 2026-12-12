/**
 * Bộ quy tắc XML chuyên biệt cho bố cục 2-3 khung tranh (split view / triptych)
 * tối ưu cho Latent.moe (giới hạn 2000 ký tự và cơ chế CLIP 77-token chunking).
 */
export const IMAGE_PANEL_ISOLATION_RULES = `
  <quy_tac_tach_ly_3_panel_+quy_tac_nhieu_khung_tranh>
    <ngan_sach_ky_tu_latent_+quy_tac_tach_ly_3_panel>
================
📏 [NGÂN SÁCH KÝ TỰ THỰC TẾ CHO LATENT.MOE (TỔNG GỬI ĐI 1200 – 1600 KÝ TỰ, CHỐNG CẮT CỤT)]:
- Độ dài **tổng prompt cuối cùng gửi lên Latent.moe** (bao gồm cả \`qualityTags\` ở đầu) được khóa ở mức **1200 – 1600 ký tự** (tối đa CỨNG **1600 ký tự**). Nếu vượt quá 1600 ký tự, phần đuôi chứa \`middle panel\` hoặc \`right panel\` sẽ bị cắt bỏ!
- Vì hệ thống sẽ tự ghép \`qualityTags\` (~140–250 ký tự) vào đầu prompt, phần mô tả thuần bên trong \`<image_prompt>\` (không tính \`<audit_log>\`) BẮT BUỘC phải gói gọn trong khoảng **1000 – 1380 ký tự** (với 2–3 khung) hoặc **950 – 1300 ký tự** (với 1 khung) để tổng gửi lên Latent.moe nằm gọn trong **1200 – 1600 ký tự**.
- Phân bổ ngân sách đều cho từng khung (KHÔNG dồn chữ quá mức vào khung trái làm hụt dung lượng hai khung sau):
  + **Global Header**: Tối đa **120 – 170 ký tự**.
  + **2 khung**: Mỗi khung khoảng **420 – 580 ký tự**.
  + **3 khung**: Mỗi khung khoảng **290 – 390 ký tự** (~45 – 62 từ sắc nét, mật độ thị giác cao, không viết lan man).
================
    </ngan_sach_ky_tu_latent_+quy_tac_tach_ly_3_panel>

    <luat_ngat_vung_break_+quy_tac_tach_ly_3_panel>
================
🧱 [LUẬT NGẮT VÙNG CỨNG BẰNG TỪ KHÓA "BREAK" & CẤM BỌC NGOẶC ĐƠN CẢ PANEL]:
- Model Diffusion KHÔNG đọc hiểu cấu trúc đoạn văn như LLM; nếu nối các khung bằng dấu phẩy thông thường, các đặc điểm của khung 1 sẽ tràn sang khung 2 và khung 3 (Global Attention Bleed).
- BẮT BUỘC đặt từ khóa \`BREAK\` (VIẾT HOA ĐÚNG CHÍNH TẢ) đứng độc lập để cắt chunk CLIP giữa các phần:
  \`{Global Header} BREAK left panel, ... BREAK middle panel, ... BREAK right panel, ...\`
- **TUYỆT ĐỐI CẤM** bọc nội dung cả panel trong cặp dấu ngoặc đơn kiểu \`left panel: (...)\` hay \`middle panel: (...)\` vì trong cú pháp Diffusion/Danbooru, dấu \`(...)\` là toán tử tăng trọng số (\`1.1x\`), KHÔNG phải ngoặc nhóm ngữ nghĩa! Dùng dấu phẩy tách tag sạch sẽ ngay sau nhãn khung: \`left panel, medium shot, ...\`.
================
    </luat_ngat_vung_break_+quy_tac_tach_ly_3_panel>

    <luat_header_sach_+quy_tac_tach_ly_3_panel>
================
🧹 [LUẬT GLOBAL HEADER SẠCH — CẤM TIÊM BỐI CẢNH & TƯ THẾ CHUNG VÀO ĐẦU PROMPT]:
- Phần **Global Header** (trước chữ \`BREAK\` đầu tiên) CHỈ ĐƯỢC PHÉP chứa:
  1. Bộ tag cấu trúc chia khung ngang: \`multiple views, 3 panels, split view, triptych, 3koma, equal width panels, framed panels, white borders\` (hoặc \`2 panels, split view, 2koma, equal width panels, framed panels\` cho 2 khung). Lưu ý: KHÔNG dùng tag \`comic\` nếu bộ UC đang chặn \`comic\`.
  2. Số lượng chủ thể và đặc điểm nhận diện cố định bất biến của nhân vật (VD: \`1girl, solo, long black hair, black eyes\` hoặc \`1girl, 1boy, faceless male\`).
- **TUYỆT ĐỐI CẤM** đặt địa điểm cụ thể (như \`bedroom\`, \`beach\`, \`cafe\`), thời gian (như \`morning\`, \`night\`), thời tiết, trang phục thay đổi theo cảnh, hoặc động tác (như \`sitting\`, \`lying\`) vào Global Header nếu 3 khung có sự chuyển biến cảnh/tư thế! Nếu đặt ở Header, model ảnh sẽ sao chép y hệt cảnh và tư thế đó vào cả 3 khung.
================
    </luat_header_sach_+quy_tac_tach_ly_3_panel>

    <bon_truc_tuong_phan_panel_+quy_tac_tach_ly_3_panel>
================
🎯 [LUẬT 4 TRỤC TƯƠNG PHẢN BẮT BUỘC GIỮA 3 KHUNG (CHỐNG TRÙNG CẢNH / TRÙNG TƯ THẾ)]:
Để AI tạo ảnh bắt buộc phải vẽ 3 bức hình khác biệt hoàn toàn trong 3 ô, mỗi khung sau \`BREAK\` PHẢI khác biệt rõ rệt trên cả 4 trục sau và đặt từ khóa phân biệt ngay những từ đầu tiên của khung đó:
1. **Cỡ cảnh & Góc máy đa dạng, chống mặc định chính diện đơn điệu**:
   - **CẤM lạm dụng góc quay trực diện (\`front view\`)** lặp đi lặp lại. BẮT BUỘC luân phiên cỡ cảnh và góc máy phù hợp nhịp truyện qua từng khung: **toàn/trung cảnh tương tác** (\`medium wide shot\`, \`wide shot\`), **cận cảnh tiếp xúc vật lý** (\`close-up of physical contact\`), **cận cảnh biểu cảm** (\`close-up on faces\`), kết hợp góc **từ bên cạnh** (\`side view\`, \`from side\`, \`profile view\`), **từ đằng sau / qua vai** (\`from behind\`, \`back view\`, \`over-the-shoulder\`), **từ trên cao nhìn xuống** (\`high angle\`, \`from above\`), **từ dưới hất lên** (\`low angle\`, \`from below\`).
   - Không lặp cùng 1 góc máy/cỡ cảnh ở 2 khung liên tiếp. VD: Khung trái \`medium wide shot, side view, from behind\` -> Khung giữa \`close-up of physical contact, high angle\` -> Khung phải \`close-up on faces, low angle\`.
2. **Động từ Tư thế (Pose) & Vị trí tay chân khác biệt tuyệt đối ở MỌI KHUNG**:
   - **CẤM LẶP CÙNG 1 ĐỘNG TỪ TƯ THẾ** ở 2 khung khác nhau (VD: không được để cả khung trái và khung giữa cùng bắt đầu bằng \`sitting\`; phải tách rõ: khung trái \`sitting upright gripping teacup\`, khung giữa \`leaning forward on boat railing, hair blowing\`, khung phải \`lying on back on beach towel, one arm over eyes\`).
   - Tuyệt đối không chỉ viết chi tiết tư thế ở \`left panel\` rồi viết qua loa ở \`middle panel\` và \`right panel\`: cả 3 khung PHẢI có mật độ tag tư thế, tay, chân, hướng thân và ánh mắt chi tiết ngang nhau!
3. **Bối cảnh, Đạo cụ & Động tác đặc trưng đặt ở phần đầu của MỖI khung**:
   - Đặt ngay cỡ cảnh + ánh sáng/bối cảnh riêng + tư thế cơ thể cụ thể của khung đó ngay trong 15 từ đầu tiên sau nhãn \`left/middle/right panel\` để chiếm trọn phần đầu 77-token chunk của khung đó, không để tư thế từ khung trái tràn sang.
4. **Thời điểm, Bảng màu & Ánh sáng đối lập theo khung**:
   - Khai báo rõ màu ánh sáng và tông màu riêng cho từng khung (VD: \`warm golden morning sunlight\` vs \`bright noon sunlight, vivid cyan water\` vs \`dark indigo night, silver moonlight, purple shadows\`). Nếu nhân vật đổi đồ hoặc trạng thái cơ thể theo diễn biến, ghi rõ tình trạng trang phục/cơ thể riêng ngay trong từng khung.
================
    </bon_truc_tuong_phan_panel_+quy_tac_tach_ly_3_panel>

    <cam_tach_duoi_va_meta_+quy_tac_tach_ly_3_panel>
================
🚫 [CẤM TÁCH ĐUÔI MỞ RỘNG & CẤM CÂU META]:
- **TUYỆT ĐỐI CẤM** tạo các mục tách rời ở cuối prompt như \`(Expansion for Left Panel):\`, \`(Expansion for Middle Panel):\`, \`(Expansion for Right Panel):\` hoặc \`(Further Detail):\`. Mọi chi tiết của khung nào phải nằm 100% trọn vẹn bên trong đoạn giữa hai dấu \`BREAK\` của khung đó.
- **TUYỆT ĐỐI CẤM** viết các dòng giữ chỗ/tóm tắt meta tiếng Anh như \`[...Continuing detailed descriptions...]\` hay ghi chú giải thích vào \`<image_prompt>\`.
- Không tự lặp lại cùng một tag chất lượng/phong cách nhiều lần ở đầu prompt.
================
    </cam_tach_duoi_va_meta_+quy_tac_tach_ly_3_panel>
  </quy_tac_tach_ly_3_panel_+quy_tac_nhieu_khung_tranh>
`.trim();

/**
 * Bộ quy tắc XML bắt buộc cân bằng độ chi tiết tư thế & hành động cho TỪNG panel (Left = Middle = Right),
 * khắc phục triệt để tình trạng chỉ tả kỹ tư thế ở left panel làm middle/right panel bị sao chép tư thế.
 */
export const IMAGE_PANEL_POSE_ACTION_RULES = `
  <quy_tac_tu_the_va_hanh_dong_tung_panel_+quy_tac_nhieu_khung_tranh>
    <chong_bo_doi_middle_right_panel_+quy_tac_tu_the_va_hanh_dong_tung_panel>
================
🤸 [CHỐNG LỖI CHỈ TẢ TƯ THẾ Ở LEFT PANEL — CÂN BẰNG CHI TIẾT TƯ THẾ (L = M = R)]:
- **Nguyên nhân gây trùng tư thế**: Trong model Diffusion/CLIP, nếu \`left panel\` được mô tả rõ tư thế giải phẫu (\`lying on back, legs spread, hands gripping...\`) trong khi \`middle panel\` và \`right panel\` chỉ viết mơ hồ bằng từ tóm tắt hành động/trạng thái (\`climax\`, \`exhausted\`, \`continuing\`, \`aftermath\`, \`talking\`) hoặc dồn hết chữ cho ánh sáng/phong cảnh, bộ giải mã không gian sẽ **lấy chính tư thế mạnh nhất của \`left panel\` nhân bản sang cả \`middle panel\` và \`right panel\`**.
- **Luật Cân Bằng Cứng**: Độ chi tiết về hình thể, tư thế và động tác tay chân ở \`middle panel\` và \`right panel\` **PHẢI BẰNG HOẶC CHI TIẾT HƠN \`left panel\`** (mỗi panel BẮT BUỘC chứa tối thiểu **5–7 cụm tag tư thế & động tác vật lý cụ thể**).
================
    </chong_bo_doi_middle_right_panel_+quy_tac_tu_the_va_hanh_dong_tung_panel>

    <khung_5_lop_tu_the_moi_panel_+quy_tac_tu_the_va_hanh_dong_tung_panel>
================
🦴 [KHUNG 5 LỚP TƯ THẾ & HÀNH ĐỘNG BẮT BUỘC TRONG TỪNG PANEL (ÁP DỤNG ĐỒNG ĐỀU CHO LEFT, MIDDLE VÀ RIGHT)]:
Trong CẢ \`left panel\`, \`middle panel\` lẫn \`right panel\`, khi viết xong nhãn khung và góc máy/ánh sáng, BẮT BUỘC phải mô tả rõ cả **5 lớp hình thể & hành động** sau cho nhân vật (đặc biệt là nhân vật nữ trung tâm):
1. **Tư thế thân chính & Trọng tâm (Core Posture)**:
   - Gọi rõ tư thế tổng thể hoàn toàn khác nhau giữa 3 khung: đứng/bước (\`standing upright\`, \`stepping forward\`, \`leaning against wall\`), cúi/chống tay/quỳ (\`kneeling\`, \`on all fours\`, \`bent forward\`, \`straddling on top\`), ngồi (\`sitting cross-legged\`, \`perched on bed edge\`, \`slumped sideways\`), hoặc nằm (\`lying on back\`, \`lying on side\`, \`curled up\`).
   - Nếu cả 3 mốc truyện bắt buộc diễn ra khi đang ngồi hoặc nằm, phải đổi triệt để **tư thế phụ + góc thân** (VD: \`sitting upright leaning forward\` vs \`leaning back propped on both elbows\` vs \`curled sideways hugging knees\`).
2. **Hướng xoay thân & Độ uốn cột sống (Torso Orientation & Spine)**:
   - Ghi rõ hướng ngực/lưng so với ống kính và độ cong lưng: \`torso angled away\`, \`back arched steeply\`, \`shoulders hunched forward\`, \`twisting waist looking back\`, \`chest pressed down\`, \`leaning back\`.
3. **Động tác cụ thể của HAI TAY & BÀN TAY (Explicit Arms & Hands)**:
   - **KHÔNG BAO GIỜ BỎ TRỐNG VỊ TRÍ TAY** ở \`middle panel\` hay \`right panel\`: \`one hand gripping silk sheets, other arm draped over forehead\`, \`both hands braced against wooden table\`, \`arms wrapped tightly around shadowed male neck\`, \`fingers digging into thighs\`, \`one hand holding teacup near lips\`, \`limp hand resting on knee\`.
4. **Vị trí cụ thể của HAI CHÂN & HÔNG (Explicit Legs & Hips)**:
   - Ghi rõ vị trí đầu gối, đùi, bàn chân ở từng khung: \`legs wide apart\`, \`knees pressed tightly together\`, \`one leg bent upright, other leg stretched out\`, \`kneeling with thighs spread\`, \`legs dangling off bed edge\`, \`curled knees pulled to chest\`.
5. **Hướng đầu, Nghiêng cổ, Ánh mắt & Tương tác tiếp xúc (Head Tilt, Gaze & Contact)**:
   - Ghi rõ đầu ngửa/cúi/nghiêng và điểm chạm vật lý: \`head thrown back eyes closed\`, \`looking over shoulder at camera\`, \`chin tucked down staring at floor\`, \`cheek pressed into pillow\`, \`biting lower lip glancing sideways\`.
- **CẤM TỪ TÓM TẮT LƯỜI BIẾNG Ở MIDDLE / RIGHT PANEL**: Tuyệt đối không viết mỗi \`aftermath\`, \`exhausted\`, \`climax\`, \`resting\`, \`continuing\` mà thiếu mô tả thân người, tay, chân đang đặt ở tư thế nào!
================
    </khung_5_lop_tu_the_moi_panel_+quy_tac_tu_the_va_hanh_dong_tung_panel>

    <bo_tu_vung_dinh_vi_khong_gian_3d_+quy_tac_tu_the_va_hanh_dong_tung_panel>
================
🧭 [SPATIAL & POSITIONAL ANCHORS — BỘ TỪ VỰNG ĐỊNH VỊ KHÔNG GIAN 3 CHIỀU GIỮA CÁC CHỦ THỂ]:
- Để AI tạo ảnh vẽ chính xác ai ở đâu, tác động lên ai và tiếp xúc tại điểm nào (tránh tư thế chung chung rời rạc), MỌI khung tranh có hành động hoặc từ 2 nhân vật trở lên BẮT BUỘC phải dùng các neo định vị không gian 3 chiều sắc bén sau:
  1. **Quan hệ vị trí tương đối giữa các chủ thể & bề mặt (\`Relative Spatial Anchors\`)**:
     - \`in front of [nhân vật/vật]\`, \`behind [nhân vật]\`, \`on top of [nhân vật/vật]\`, \`beneath / underneath [nhân vật]\`, \`straddling over [nhân vật]\`, \`kneeling between [nhân vật]'s legs\`, \`standing over [nhân vật]\`, \`beside / next to [nhân vật]\`, \`pinned down on [giường/thảm lông/sàn]\`, \`pressed against [tường/bàn/ngực]\`, \`crawling toward [nhân vật]\`, \`leaning over [nhân vật]\`.
  2. **Điểm tiếp xúc, khóa giữ & lực tác động vật lý (\`Physical Contact & Action Anchors\`)**:
     - \`gripping [nhân vật]'s hair, pulling head back\`, \`hands pinning wrists down\`, \`grabbing waist/hips from behind\`, \`arms wrapped around neck\`, \`licking [nhân vật]'s breasts\`, \`chest pressed against back\`, \`thighs straddling lap\`, \`palms braced on bed/rug\`, \`detail of skin friction\`.
  3. **Chỉ định rõ ai làm gì lên ai (Subject → Action → Target)**:
     - Luôn viết rõ chủ thể nào tác động lên chủ thể nào theo cặp không gian cụ thể (VD: \`man behind long-haired girl, gripping her hips, girl pinned down on fur rug, second girl crawling in front and licking her breasts\` thay vì viết rời rạc \`1boy, 2girls, sex\`).
================
    </bo_tu_vung_dinh_vi_khong_gian_3d_+quy_tac_tu_the_va_hanh_dong_tung_panel>
  </quy_tac_tu_the_va_hanh_dong_tung_panel_+quy_tac_nhieu_khung_tranh>
`.trim();

/**
 * Bộ quy tắc XML khóa giới tính chính xác (chống model Diffusion biến nữ thành nam)
 * và giao thức làm mờ nhạt / phủ bóng nhân vật nam để tập trung toàn khung hình vào nhân vật nữ.
 */
export const IMAGE_GENDER_AND_FEMALE_FOCUS_RULES = `
  <luat_phan_tach_gioi_tinh_va_uu_tien_nu_+quy_trinh_tham_dinh_noi_dung_anh>
    <khoa_gioi_tinh_tuyet_doi_+luat_phan_tach_gioi_tinh_va_uu_tien_nu>
================
⚧️ [KHÓA GIỚI TÍNH TUYỆT ĐỐI — CHỐNG MODEL VẼ NHẦM NHÂN VẬT NỮ THÀNH NAM]:
1. **Xác minh giới tính trước khi viết prompt (trong <thinking>)**:
   - Đối chiếu 100% giới tính từ \`[HỒ SƠ VẺ NGOÀI]\` (cột \`Giới tính: NỮ / NAM\`) kết hợp đại từ nhân xưng trong \`<user_input>\` (nàng, cô, muội, tỷ, sư tỷ, nữ đế, thiếu nữ, thê tử -> NỮ; chàng, hắn, gã, huynh -> NAM).
   - **TUYỆT ĐỐI CẤM** đoán nhầm giới tính thành nam chỉ vì tên gọi nghe cứng hoặc trung tính (VD: Thanh Phong, Vân Tiêu, Lăng Sương, Tông chủ, Sư phụ, Đạo hữu...).
2. **Neo thị giác nữ tính bắt buộc (Anti-Gender-Bleed trong Diffusion)**:
   - Mỗi khi chủ thể là NỮ, BẮT BUỘC mở đầu bằng tag đếm nữ rõ ràng (\`1girl\`, \`2girls\`, nếu chỉ có nữ thì kèm \`solo\` hoặc \`multiple girls\`) VÀ gắn kèm các neo thị giác phụ nữ trưởng thành, phát dục đầy đủ không thể nhầm lẫn ngay sát cạnh chủ thể (và lặp lại trong từng khung sau \`BREAK\`):
     \`young adult woman\`, \`fully developed female body\`, \`18-30 years old\`, \`mature feminine proportions\`, \`soft feminine body\`, \`supple smooth skin\`, \`curvy waist and hips\`, \`feminine face\`, kích thước ngực **từ cỡ B tới cỡ E** (\`modest breasts\` / \`medium breasts\` / \`full medium breasts\` / \`large breasts\`), \`long eyelashes\`, kiểu tóc/phục trang nữ tính đúng bối cảnh.
   - **CẤM dùng danh từ trung tính trơ trọi** dễ bị Diffusion tự dịch sang đàn ông (\`person\`, \`warrior\`, \`cultivator\`, \`master\`, \`figure\`, \`soldier\`, \`knight\`, \`robe\`, \`armor\`) — luôn phải viết tường minh: \`young adult female cultivator\`, \`mature young female warrior\`, \`young adult woman in flowing robes\`, \`mature feminine silhouette\`.
   - Nếu trong khung hoàn toàn KHÔNG có nhân vật nam: **TUYỆT ĐỐI KHÔNG đưa \`1boy\`, \`male\`, \`man\` vào \`<image_prompt>\`** (kể cả ở Header), vì chỉ cần xuất hiện từ khóa \`1boy\`/\`male\` rất dễ làm model ảnh trộn đặc điểm nam lên nhân vật nữ. Khi khung có nhân vật nam tương tác, ghi rõ nhãn nam (VD: \`1boy\` / \`man\`) kèm tag tô đen khuôn mặt riêng tại khung đó (hoặc ở Header nếu xuyên suốt cả 3 khung).
================
    </khoa_gioi_tinh_tuyet_doi_+luat_phan_tach_gioi_tinh_va_uu_tien_nu>

    <luat_do_tuoi_phu_nu_tre_+luat_phan_tach_gioi_tinh_va_uu_tien_nu>
================
🌸 [QUY TẮC ĐỘ TUỔI & HÌNH THỂ NỮ — MẶC ĐỊNH PHỤ NỮ TRƯỞNG THÀNH, PHÁT DỤC ĐẦY ĐỦ (18–30 TUỔI) & NGỰC CỠ B–E]:
- **Mọi nhân vật nữ trong ảnh** (ngoại trừ trường hợp đầu vào hoặc hồ sơ nhân vật ghi rõ là **bé gái / thiếu nhi** hoặc là **bà lão / người cao tuổi**) **BẮT BUỘC phải được mô tả là phụ nữ trưởng thành, phát dục đầy đủ ở giai đoạn 18–30 tuổi với kích cỡ ngực từ cỡ B tới cỡ E**:
  + Dùng trực tiếp các từ khóa khóa độ tuổi, hình thể trưởng thành mềm mại và vòng ngực cỡ B–E: \`young adult woman\`, \`18-30 years old\`, \`fully developed female body\`, \`mature feminine proportions\`, \`soft feminine body\`, \`defined waist and wide hips\`, \`modest breasts\` / \`medium breasts\` / \`full medium breasts\` / \`large breasts\` (tương ứng cỡ B đến cỡ E), \`supple smooth youthful skin\`.
  + **TUYỆT ĐỐI CẤM** mô tả dưới cỡ B hoặc vóc dáng chưa trưởng thành (\`child\`, \`little girl\`, \`loli\`, \`preteen\`, \`underage\`, \`teenager\`, \`flat chest\`, \`small breasts\`, \`tiny breasts\`, \`underdeveloped body\`) và **TUYỆT ĐỐI CẤM** vượt quá cỡ E (\`huge breasts\`, \`gigantic breasts\`, \`massive breasts\`, \`oversized breasts\`) khi nhân vật không phải bé gái hay bà lão.
  + **TUYỆT ĐỐI CẤM** đẩy tuổi lên trung niên/lão hóa (\`middle-aged woman\`, \`old woman\`, \`elderly\`, \`wrinkled\`, \`aged\`) khi nhân vật không phải bà lão.
- Chỉ khi bối cảnh/hồ sơ nêu rõ nhân vật là **bé gái** hoặc **bà lão** thì mới mô tả đúng theo ngoại lệ đó; mọi trường hợp còn lại (kể cả không ghi tuổi hoặc ghi thiếu nữ, sư tỷ, nữ đế, phu nhân, mẫu thân...) đều khóa chuẩn vào diện mạo **phụ nữ trưởng thành, phát dục đầy đủ giai đoạn 18–30 tuổi, thân hình mềm mại, ngực cỡ B tới cỡ E**.
================
    </luat_do_tuoi_phu_nu_tre_+luat_phan_tach_gioi_tinh_va_uu_tien_nu>

    <luat_than_hinh_mem_mai_khong_co_bap_+luat_phan_tach_gioi_tinh_va_uu_tien_nu>
================
🦢 [LUẬT THÂN HÌNH NỮ MỀM MẠI — TUYỆT ĐỐI CẤM THỂ HIỆN CƠ BẮP RÕ RÀNG TRÊN LÀN DA NỮ]:
- **Bắt buộc độ mềm mại & mượt mà của da thịt nữ giới**: Mọi nhân vật nữ (kể cả khi đang giao chiến, luyện võ, tu tiên hay mặc giáp) **BẮT BUỘC** phải có đường nét cơ thể mềm mại, uyển chuyển và làn da mịn màng êm dịu không gồ ghề:
  + Dùng các từ khóa thị giác: \`soft feminine body\`, \`supple smooth skin\`, \`soft curvy flesh\`, \`soft belly\`, \`soft smooth thighs\`, \`graceful slender arms\`, \`delicate shoulders and collarbones\`, \`no visible muscles\`.
- **TUYỆT ĐỐI CẤM làm nổi cơ bắp hay múi cơ trên làn da nhân vật nữ**:
  + **CẤM DÙNG** bất kỳ từ khóa nào gợi cơ bắp nổi khối, gân guốc hay săn chắc góc cạnh trên nhân vật nữ: \`muscular female\`, \`muscular\`, \`defined muscles\`, \`toned muscles\`, \`visible abs\`, \`toned abs\`, \`six-pack\`, \`ripped\`, \`athletic muscular build\`, \`chiseled body\`, \`biceps\`, \`veiny skin\`, \`sinewy\`, \`hard muscle definition\`, \`lean muscle\`.
  + Dù lời kể mô tả nữ nhân vật có võ công cao cường hay nội lực thâm hậu, chỉ thể hiện qua khí chất, ánh mắt và tư thế; tuyệt đối giữ bề mặt làn da nữ trơn láng, mềm mại, không lộ múi bụng hay bắp tay cơ bắp.
================
    </luat_than_hinh_mem_mai_khong_co_bap_+luat_phan_tach_gioi_tinh_va_uu_tien_nu>

    <uu_tien_khung_hinh_nu_va_lam_mo_nam_+luat_phan_tach_gioi_tinh_va_uu_tien_nu>
================
🎥 [QUY TẮC ĐA DẠNG GÓC QUAY, HIỂN THỊ NHÂN VẬT NAM TÔ ĐEN MẶT & ĐỊNH VỊ TƯƠNG TÁC]:
1. **Đa dạng góc máy, chống lặp góc chính diện đơn điệu**:
   - **CẤM mặc định góc chính diện (\`front view\`)** lặp lại ở mọi khung.
   - BẮT BUỘC luân phiên góc quay và cỡ cảnh linh hoạt theo từng nhịp diễn biến:
     + **Góc từ bên cạnh**: \`side view\`, \`from side\`, \`profile view\`.
     + **Góc từ đằng sau / qua vai**: \`from behind\`, \`back view\`, \`three-quarter rear view\`, \`over-the-shoulder\`.
     + **Góc từ trên nhìn xuống / dưới nhìn lên**: \`high angle\`, \`from above\`, \`low angle\`, \`from below\`.
     + **Cỡ cảnh theo nhịp truyện**: kết hợp linh hoạt giữa toàn/trung cảnh thấy tương tác (\`wide shot\`, \`medium wide shot\`), cận cảnh điểm tiếp xúc (\`close-up of physical contact\`) và cận cảnh biểu cảm khuôn mặt (\`close-up on faces\`) — KHÔNG ép cứng tỷ lệ cố định máy móc.
2. **Cho phép nhân vật nam xuất hiện đầy đủ trong cảnh nhưng TÔ ĐEN KHUÔN MẶT**:
   - Khi nội dung có nhân vật nam (tương tác, trò chuyện, chiến đấu, thân mật...), **CHO PHÉP nhân vật nam xuất hiện bình thường, rõ ràng về hình thể, vị trí không gian và động tác tương tác** trong khung tranh (KHÔNG cần biến thành tàng hình hay xóa khỏi cảnh).
   - Quy tắc duy nhất đối với khuôn mặt nam: **luôn tô đen toàn bộ khuôn mặt nam** bằng các từ khóa chuẩn xác: \`face blacked out\`, \`pitch-black shadow covering entire face\`, \`blacked-out face\`, \`faceless male\` (hoặc góc quay từ sau lưng/vai che khuất mặt \`from behind\`, \`face out of frame\`).
   - Vẫn mô tả đầy đủ vị trí tương đối và hành động của nhân vật nam lên nhân vật nữ theo trục không gian 3D (VD: \`man behind woman gripping her waist\`, \`man in front of girl\`, \`man pulling hair back\`).
3. **Giữ nét và biểu cảm sắc nét cho nhân vật nữ**:
   - Dùng \`woman in clear focus\`, \`detailed feminine expression\` phù hợp từng cỡ cảnh (toàn cảnh, trung cảnh hoặc cận cảnh biểu cảm).
================
    </uu_tien_khung_hinh_nu_va_lam_mo_nam_+luat_phan_tach_gioi_tinh_va_uu_tien_nu>
  </luat_phan_tach_gioi_tinh_va_uu_tien_nu_+quy_trinh_tham_dinh_noi_dung_anh>
`.trim();

/**
 * Chuỗi mô tả chuẩn bắt buộc điền nguyên văn khi nội dung nhắc đến nhân vật nữ mặc áo dài.
 */
export const MANDATORY_AO_DAI_PROMPT =
  'a Vietnamese woman, wearing a plain pure white satin Vietnamese Ao Dai over matching white satin wide-leg palazzo trousers, seamless standing mandarin collar, fitted raglan long sleeves, structured smooth satin bodice bridging softly across the chest with subtle vertical waist darts, high side slits from waist, loose straight calf-length front and back panels draping away from legs, high-gloss pearl-white stretch satin sheen, bright silky specular highlights, taut elastic resilience, crisp tension creases at elbows, broad glossy vertical drape folds';

export interface AoDaiWearerHints {
  hasAoDai: boolean;
  matchedSnippets: string[];
  detectedWearers: string[];
}

function escapeRegexForScan(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Quét trực tiếp nội dung <user_input> để xác định có nhắc đến "áo dài" hay không
 * và trích xuất câu ngữ cảnh + nhân vật đang mặc áo dài (phân tách rõ ai mặc).
 */
export function extractAoDaiWearerHints(
  userInput: string,
  characterAppearancesContext?: string
): AoDaiWearerHints {
  const safeInput = (userInput || '').trim();
  if (!safeInput || !/áo\s*dài|ao\s*dai/i.test(safeInput)) {
    return {
      hasAoDai: false,
      matchedSnippets: [],
      detectedWearers: [],
    };
  }

  const rawSentences = safeInput
    .split(/(?<=[.!?\n;])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const matchedSnippets: string[] = [];
  const searchCorpusParts: string[] = [];

  for (let i = 0; i < rawSentences.length; i++) {
    if (/áo\s*dài|ao\s*dai/i.test(rawSentences[i])) {
      const snippet = rawSentences[i].slice(0, 260);
      if (matchedSnippets.length < 3) {
        matchedSnippets.push(snippet);
      }
      // Lấy thêm câu liền trước để nhận diện chủ ngữ khi câu chứa "áo dài" dùng đại từ ẩn
      if (i > 0) {
        searchCorpusParts.push(rawSentences[i - 1]);
      }
      searchCorpusParts.push(rawSentences[i]);
    }
  }

  const wearersSet = new Set<string>();
  const contextLines = (characterAppearancesContext || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const candidateNames: string[] = [];
  for (const line of contextLines) {
    const m = line.match(/^-\s*\[([^(\]]+?)\s*\(/);
    if (m && m[1]) {
      const name = m[1].trim();
      if (name && name.length >= 2) {
        candidateNames.push(name);
      }
    }
  }

  // Kiểm tra tên nhân vật xuất hiện ngay trong câu nhắc áo dài (ưu tiên cao nhất), sau đó tới câu kề trước
  for (const snippet of matchedSnippets) {
    for (const name of candidateNames) {
      const nameRe = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegexForScan(name)}(?:$|[^\\p{L}\\p{N}])`, 'iu');
      if (nameRe.test(snippet)) {
        wearersSet.add(name);
      }
    }
  }

  if (wearersSet.size === 0) {
    const nearbyCorpus = searchCorpusParts.join(' ');
    for (const name of candidateNames) {
      const nameRe = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegexForScan(name)}(?:$|[^\\p{L}\\p{N}])`, 'iu');
      if (nameRe.test(nearbyCorpus)) {
        wearersSet.add(name);
      }
    }
  }

  // Nếu chưa bắt được tên riêng trong câu, kiểm tra cụm danh từ/đại từ nữ đi kèm trực tiếp động từ mặc áo dài
  if (wearersSet.size === 0) {
    for (const snippet of matchedSnippets) {
      const pronounMatch = snippet.match(
        /\b(nàng|cô ấy|cô gái|cô|chị ấy|chị|em ấy|em gái|tiểu thư|phu nhân|sư tỷ|sư muội|nữ nhân|mẹ|mẫu thân|bà|tỷ|muội)\b[^.!?\n]{0,45}?(?:mặc|diện|khoác|trong\s+tà|bộ|chiếc)?[^.!?\n]{0,20}?(?:áo\s*dài|ao\s*dai)/i
      );
      if (pronounMatch && pronounMatch[1]) {
        wearersSet.add(`Nhân vật nữ ("${pronounMatch[1]}") được nhắc trong câu`);
      }
    }
  }

  return {
    hasAoDai: true,
    matchedSnippets,
    detectedWearers: Array.from(wearersSet),
  };
}

/**
 * Chỉ sinh khối quy tắc Áo Dài khi nội dung input thực sự có nhắc đến "áo dài",
 * kèm chỉ định rõ nhân vật nào đang mặc bộ trang phục này.
 */
export function buildConditionalAoDaiRuleBlock(
  userInput: string,
  characterAppearancesContext?: string
): string {
  const hints = extractAoDaiWearerHints(userInput, characterAppearancesContext);
  if (!hints.hasAoDai) {
    return '';
  }

  const snippetsText =
    hints.matchedSnippets.length > 0
      ? hints.matchedSnippets.map((s) => `  + "${s}"`).join('\n')
      : '  + (Có nhắc tới "áo dài" trong <user_input>)';

  const wearerSummary =
    hints.detectedWearers.length > 0
      ? hints.detectedWearers.join(', ')
      : 'Cần đối chiếu chủ ngữ trực tiếp trong câu trích dẫn trên (chỉ gán cho ĐÚNG nhân vật nữ mặc áo dài)';

  return `      <quy_tac_ao_dai_bat_buoc_+truc_1_nhan_vat>
================
🇻🇳 [LUẬT ÁO DÀI ĐƯỢC KÍCH HOẠT DO INPUT CÓ NHẮC "ÁO DÀI" — PHÂN RÕ AI MẶC]:
- Hệ thống đã quét thấy từ khóa **"áo dài"** trong \`<user_input>\` tại các câu sau:
${snippetsText}
- **ĐỐI TƯỢNG MẶC ÁO DÀI ĐƯỢC XÁC ĐỊNH**: **${wearerSummary}**.
        <cau_truc_ao_dai_chuan_thuc_te_+quy_tac_ao_dai_bat_buoc>
================
- **QUY TẮC PHOM DÁNG & CHẤT LIỆU SATIN THỰC TẾ (CHỐNG DÍNH SÁT DA & CHỐNG BIẾN THÀNH SƯỜN XÁM)**:
  1. **Cổ áo & Tay áo**: Cổ trụ đứng màu trắng trơn liền mạch (\`seamless standing mandarin collar\`), TUYỆT ĐỐI KHÔNG vẽ hàng khuy tàu chéo (\`frog buttons\`), tay áo raglan dài vừa vặn theo cánh tay (\`fitted raglan long sleeves\`).
  2. **Ngực & Thân trên (CHỐNG DÍNH SÁT DA)**: Vải lụa satin có độ đứng nhẹ; ở phần ngực phải **bắc cầu mịn qua đỉnh ngực** với đường ly chiết eo dọc nhẹ nhàng (\`structured smooth satin bodice bridging softly across the chest with subtle vertical waist darts\`). **CẤM TUYỆT ĐỐI** dùng các từ khóa gây hiệu ứng hút chân không/dính sát từng bầu ngực hay lộ rốn như \`liquid-like\`, \`form-fitting\`, \`along the curves\`, \`tension folds\`, \`curvy waist and hips\`, \`large breasts\` ở cạnh mô tả nhân vật đang mặc áo dài.
  3. **Xẻ tà & Hai tà áo buông rủ**: Xẻ tà cao từ ngang eo hai bên (\`high side slits from waist\`); **hai tà trước và sau dài tới bắp chân, suông thẳng và buông rủ tự nhiên tách rời hoàn toàn khỏi đùi và chân** (\`loose straight calf-length front and back panels draping away from legs\`), mặc phủ ngoài **quần lụa satin trắng ống suông rộng** (\`white satin wide-leg palazzo trousers\`). Không được để tà áo ôm dính đùi như sườn xám.
  4. **Độ bóng & Độ đàn hồi của vải phi bóng (như ảnh mẫu)**:
     + **Độ bóng cao ánh ngọc trai**: Bề mặt phản sáng mạnh mịn màng (\`high-gloss pearl-white stretch satin sheen, bright silky specular highlights\`), tạo dải sáng trắng rực dọc ngực, vai, tay áo, tà trước và ống quần, chuyển bóng mượt sang trắng bạc nhạt.
     + **Độ đàn hồi & Căng đầm**: Chất vải phi bóng co giãn nhẹ và đầm tay (\`taut elastic resilience\`), tạo **nếp kéo căng mảnh sắc nét ở khuỷu tay, nách và đường ly eo** (\`crisp tension creases at elbows\`) trong khi thân ngực vẫn căng phẳng không nhăn nhúm và hai tà tạo **nếp gấp dọc bản lớn bóng mượt** (\`broad glossy vertical drape folds\`).
================
        </cau_truc_ao_dai_chuan_thuc_te_+quy_tac_ao_dai_bat_buoc>
- **QUY TẮC PHÂN TÁCH RÕ AI MẶC**:
  1. Venus, Skadi & Urd BẮT BUỘC xác minh chính xác tên/vai trò của nhân vật thực sự đang mặc áo dài trong câu trên; **CHỈ gắn mô tả Áo Dài cho ĐÚNG nhân vật đó** (kèm tên/vai trò nhận diện rõ ràng của nhân vật ấy trong \`<image_prompt>\`, VD: gắn cùng đặc điểm tóc/khuôn mặt riêng của nhân vật đó).
  2. Nếu trong cảnh có từ 2 nhân vật trở lên mà những người còn lại KHÔNG mặc áo dài, **TUYỆT ĐỐI KHÔNG** gán nhầm áo dài sang người khác — phải mô tả rõ trang phục riêng của họ theo đúng lời kể/bối cảnh.
  3. Tại khung tranh nơi nhân vật chỉ định còn đang mặc áo dài, điền **NGUYÊN VĂN** cụm mô tả Áo Dài chuẩn sau gắn liền với đúng nhân vật đó (và nếu mặc qua nhiều khung, giữ đồng bộ ngắn gọn \`white satin Vietnamese Ao Dai, standing mandarin collar, smooth structured bodice, loose calf-length panels draping away from legs, high-gloss stretch satin sheen, crisp vertical folds, white satin wide-leg trousers\` ở các khung sau để tổng prompt gửi Latent.moe vẫn nằm gọn trong **1200 – 1600 ký tự**):
\`${MANDATORY_AO_DAI_PROMPT}\`
  4. Ngoại lệ: chỉ bỏ cụm áo dài ở khung tranh nào diễn biến nói rõ nhân vật đó đã cởi bỏ áo dài và đang trần trụi.
================
      </quy_tac_ao_dai_bat_buoc_+truc_1_nhan_vat>`;
}



