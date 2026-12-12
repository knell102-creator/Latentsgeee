import { KnowledgeBase, NPC } from '../types';
import { PregnancyService } from './PregnancyService';
import { formatWorldDateShort } from '../utils/timeUtils';

export class PregnancyPromptService {
  private static getAllPregnantRevealedNpcs(kb: KnowledgeBase): NPC[] {
    const seen = new Set<string>();
    const result: NPC[] = [];
    const listNames = ['discoveredNPCs', 'wives', 'slaves', 'prisoners', 'companions'] as const;

    listNames.forEach((listName) => {
      const list = (kb as any)[listName] as NPC[] | undefined;
      if (!Array.isArray(list)) return;
      list.forEach((npc) => {
        if (npc && npc.id && !seen.has(npc.id)) {
          seen.add(npc.id);
          if (npc.pregnancy?.isPregnant && npc.pregnancy?.isRevealed) {
            result.push(npc);
          }
        }
      });
    });

    return result;
  }

  /**
   * Tiêm cơ học bối cảnh thai kỳ đã lộ diện và chỉ thị gặp lại NPC mẹ giới thiệu con kèm độ tuổi chính xác.
   * AI chỉ cần tập trung tạo lời kể dựa trên dữ liệu đã tính toán sẵn.
   */
  public static buildPromptLayers(kb: KnowledgeBase): string {
    const pregnantNpcs = this.getAllPregnantRevealedNpcs(kb);
    const trackedChildren = PregnancyService.getAllTrackedChildren(kb);
    const unintroducedChildren = trackedChildren.filter((c) => !c.introducedToMc);

    if (pregnantNpcs.length === 0 && unintroducedChildren.length === 0) {
      return '';
    }

    let xmlBlock = `\n<he_thong_sinh_no_va_huyet_thong>\n`;

    if (pregnantNpcs.length > 0) {
      xmlBlock += `  <thai_ky_hien_tai_+he_thong_sinh_no_va_huyet_thong>\n================\n`;
      pregnantNpcs.forEach((npc) => {
        const ctx = PregnancyService.getPregnancyContext(npc, kb.worldDate);
        if (ctx) {
          xmlBlock += `- ${npc.name} (ID: ${npc.id}): ${ctx.trim()}\n`;
        }
      });
      xmlBlock += `================\n  </thai_ky_hien_tai_+he_thong_sinh_no_va_huyet_thong>\n`;
    }

    if (unintroducedChildren.length > 0) {
      xmlBlock += `  <tai_ngo_me_va_con_+he_thong_sinh_no_va_huyet_thong>\n`;
      xmlBlock += `    <chi_thi_gioi_thieu_con_+tai_ngo_me_va_con>\n================\n`;
      xmlBlock += `[CƠ CHẾ CƠ HỌC - GẶP LẠI MẸ VÀ CON LẦN ĐẦU TIÊN]:\n`;
      xmlBlock += `Các cặp mẹ - con dưới đây đã trải qua sự kiện sinh nở nhưng NPC con CHƯA TỪNG được giới thiệu trực tiếp với MC:\n`;

      unintroducedChildren.forEach((info, index) => {
        xmlBlock += `${index + 1}. NPC Mẹ: ${info.motherName} | NPC Con: ${info.child.name} (${info.child.gender}) | Ngày sinh: ${formatWorldDateShort(info.birthDate)} | Độ tuổi chính xác hiện tại: ${info.ageLabel} | Cha: ${info.fatherName}\n`;
      });

      xmlBlock += `\nQUY TẮC BẮT BUỘC CHO AI KỂ CHUYỆN:\n`;
      xmlBlock += `- Nếu trong lượt này MC gặp lại, trò chuyện hoặc tiếp xúc trực tiếp với bất kỳ NPC Mẹ nào ở danh sách trên, AI BẮT BUỘC phải miêu tả NPC Mẹ dắt theo (hoặc bế theo nếu còn sơ sinh/nhỏ tuổi) NPC Con bên mình, nêu rõ ngoại hình phù hợp với độ tuổi chính xác đã tính sẵn (VD: ${unintroducedChildren[0].ageLabel}), và để NPC Mẹ chủ động giới thiệu đứa trẻ với MC.\n`;
      xmlBlock += `- TUYỆT ĐỐI KHÔNG tự ý bịa sai độ tuổi hay năm sinh của đứa trẻ.\n`;
      xmlBlock += `================\n    </chi_thi_gioi_thieu_con_+tai_ngo_me_va_con>\n`;
      xmlBlock += `  </tai_ngo_me_va_con_+he_thong_sinh_no_va_huyet_thong>\n`;
    }

    xmlBlock += `</he_thong_sinh_no_va_huyet_thong>\n`;
    return xmlBlock;
  }
}
