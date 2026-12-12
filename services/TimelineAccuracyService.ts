import { streamSetupTaskWithPrefill } from './aiSetupStreamService';

export interface TimelineAccuracyResult {
  originLanguage: string;
  nativeTitle: string;
  nativeQuery: string;
  searchSummary: string;
  accuracyContext: string;
}

const TIMELINE_API_COOLDOWN_SECONDS = 15;

export class TimelineAccuracyService {
  /**
   * Nghỉ đếm ngược giữa Cuộc gọi #1 (Tra cứu bản địa) và Cuộc gọi #2 (Xuất tag sự kiện) để tránh lỗi 429.
   */
  private static async waitCooldownBetweenCalls(
    seconds: number,
    label: string,
    summaryHeader: string,
    onProgress?: (msg: string) => void,
    onChunk?: (text: string) => void
  ): Promise<void> {
    for (let remaining = seconds; remaining > 0; remaining--) {
      const statusMsg = `⏳ ${label}: còn ${remaining}s...`;
      if (onProgress) {
        onProgress(statusMsg);
      }
      if (onChunk) {
        onChunk(`<tuong_than>\n${summaryHeader}\n${statusMsg}\n</tuong_than>`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  /**
   * Bước 1/2: Gộp nhận diện quốc gia/tên gốc bản địa và kích hoạt Google Search Grounding
   * tra cứu niên biểu nguyên tác trong cùng 1 cuộc gọi API duy nhất.
   */
  static async searchOriginAndCanonTimeline(
    worldTheme: string,
    originalStorySummary: string,
    onProgress?: (msg: string) => void,
    onChunk?: (text: string) => void
  ): Promise<{ originLanguage: string; nativeTitle: string; nativeQuery: string; searchSummary: string }> {
    if (onProgress) {
      onProgress('[Bước 1/2] Đang nhận diện nguyên tác & tra cứu Google Search bản địa...');
    }

    const prompt = `
<quy_tac_tra_cuu_nguyen_tac>
  <nhiem_vu_hop_nhat_+quy_tac_tra_cuu_nguyen_tac>
================
Bạn là chuyên gia tra cứu cốt truyện & niên biểu nguyên tác. Hãy thực hiện trọn vẹn cả việc nhận diện ngôn ngữ gốc và tra cứu Google Search trong MỘT lượt duy nhất.

Tên Tác Phẩm / Chủ Đề: ${worldTheme}
Tóm Tắt Cốt Truyện Nguyên Tác:
${originalStorySummary || 'Chưa có tóm tắt'}

    <buoc_nhan_dien_ban_dia_+nhiem_vu_hop_nhat>
================
1. Xác định quốc gia/ngôn ngữ nguyên tác (Trung Quốc, Nhật Bản, Hàn Quốc, Âu Mỹ, Việt Nam...).
2. Xác định Tên Gốc bằng ngôn ngữ bản địa (ví dụ: "Phàm Nhân Tu Tiên" -> "凡人修仙传", "Đấu La Đại Lục" -> "斗罗大陆", "Naruto" -> "NARUTO -ナルト-").
3. Tự lập từ khóa tìm kiếm bằng chính ngôn ngữ bản địa của tác phẩm (ví dụ: "凡人修仙传 剧情 年表 章节 顺序", "Naruto timeline canon events").
================
    </buoc_nhan_dien_ban_dia_+nhiem_vu_hop_nhat>

    <buoc_google_search_+nhiem_vu_hop_nhat>
================
4. BẮT BUỘC dùng Google Search Grounding tra cứu trực tiếp bằng từ khóa bản địa vừa xác định để thu thập niên biểu cốt truyện nguyên tác chuẩn xác (Wiki, Baike, Fandom...).
5. Trích xuất danh sách các cột mốc sự kiện quan trọng theo đúng thứ tự thời gian diễn ra trong nguyên tác (rõ tên thời kỳ/giai đoạn, tên sự kiện, nhân vật chính tham gia và địa điểm diễn ra) rồi tóm tắt ngắn gọn, chính xác bằng tiếng Việt.
================
    </buoc_google_search_+nhiem_vu_hop_nhat>

    <dinh_dang_dau_ra_+nhiem_vu_hop_nhat>
================
Dòng đầu tiên BẮT BUỘC ghi đúng 1 thẻ:
[ORIGIN_INFO: originLanguage="..." nativeTitle="..." nativeQuery="..."]

Ngay bên dưới là bản tóm tắt niên biểu các cột mốc sự kiện nguyên tác bằng tiếng Việt (theo đúng trình tự thời gian) để bước tiếp theo dùng làm tài liệu xuất tag dòng thời gian.
================
    </dinh_dang_dau_ra_+nhiem_vu_hop_nhat>
================
  </nhiem_vu_hop_nhat_+quy_tac_tra_cuu_nguyen_tac>
</quy_tac_tra_cuu_nguyen_tac>
`;

    try {
      const { cleanContent } = await streamSetupTaskWithPrefill(
        prompt,
        '',
        onChunk ? (accumulatedText) => onChunk(accumulatedText) : undefined,
        undefined,
        'economy',
        true,
        `Bước 1/2: Nhận diện tên gốc & Google Search bản địa (${worldTheme}) : services/TimelineAccuracyService.ts`,
        false
      );

      const match = cleanContent.match(/\[ORIGIN_INFO:\s*originLanguage="([^"]*)"\s*nativeTitle="([^"]*)"\s*nativeQuery="([^"]*)"\]/i);
      const originLanguage = match?.[1]?.trim() || 'Chưa xác định';
      const nativeTitle = match?.[2]?.trim() || worldTheme;
      const nativeQuery = match?.[3]?.trim() || `${nativeTitle} timeline canon events`;
      const cleanedSummary = cleanContent
        .replace(/\[ORIGIN_INFO:[^\]]*\]\s*/i, '')
        .trim();

      return {
        originLanguage,
        nativeTitle,
        nativeQuery,
        searchSummary: cleanedSummary || 'Không tìm thấy dữ liệu bổ trợ tra cứu trực tuyến.'
      };
    } catch (err) {
      console.warn('Lỗi Bước 1/2 (nhận diện & Google Search bản địa):', err);
      if (onChunk) {
        onChunk(`<tuong_than>\n[Bước 1/2 gặp lỗi tra cứu trực tuyến, chuyển sang bước xuất tag dự phòng]\n</tuong_than>`);
      }
      return {
        originLanguage: 'Chưa xác định',
        nativeTitle: worldTheme,
        nativeQuery: `${worldTheme} niên biểu sự kiện diễn biến cốt truyện`,
        searchSummary: 'Không thể kết nối tra cứu trực tuyến.'
      };
    }
  }

  /**
   * Tổng hợp ngữ cảnh tra cứu chuẩn xác nguyên tác (Bước 1/2) và chờ tránh 429 trước Bước 2/2 (Xuất tag).
   */
  static async getAccuracyContext(
    worldTheme: string,
    originalStorySummary: string,
    onProgress?: (msg: string) => void,
    onChunk?: (text: string) => void
  ): Promise<TimelineAccuracyResult> {
    // Bước 1/2: Gộp nhận diện nguyên tác bản địa + Google Search Grounding trong 1 cuộc gọi duy nhất
    const { originLanguage, nativeTitle, nativeQuery, searchSummary } = await this.searchOriginAndCanonTimeline(
      worldTheme,
      originalStorySummary,
      onProgress,
      onChunk
    );

    const originHeader = originLanguage && originLanguage !== 'Chưa xác định'
      ? `${nativeTitle} (${originLanguage})`
      : nativeTitle;

    // Nghỉ 15s giữa Cuộc gọi #1 (Tra cứu bản địa) và Cuộc gọi #2 (Xuất tag) để tránh 429
    await this.waitCooldownBetweenCalls(
      TIMELINE_API_COOLDOWN_SECONDS,
      'Nghỉ tránh 429 trước Cuộc gọi #2 (Xuất tag sự kiện dòng thời gian)',
      `[Hoàn tất Bước 1/2 - Đã tra cứu bản địa: ${originHeader}]`,
      onProgress,
      onChunk
    );

    if (onProgress) {
      onProgress('[Bước 2/2] Đã thu thập dữ liệu niên biểu bản địa, đang gọi AI xuất tag sự kiện...');
    }

    const accuracyContext = `
=== THÔNG TIN ĐỐI CHIẾU TRA CỨU NGUYÊN TÁC TRỰC TUYẾN ===
- Quốc gia/Ngôn ngữ nguyên tác: ${originLanguage}
- Tên gốc bản địa: ${nativeTitle}
- Dữ liệu niên biểu trích xuất từ tìm kiếm thực tế:
${searchSummary}
======================================================
`;

    return {
      originLanguage,
      nativeTitle,
      nativeQuery,
      searchSummary,
      accuracyContext
    };
  }
}
