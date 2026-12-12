export const generateTimelineCluePrompt = (currentTurn: number, currentEvent: any, _nextEvent?: any): string => {
  if (!currentEvent) return "";

  const currentEventName = currentEvent.eventName || "Sự kiện hiện tại";

  if (currentTurn > 0 && currentTurn % 2 === 0) {
    return `
<quy_tac_manh_moi_timeline>
   <luat_nhip_do_hai_luot_+quy_tac_manh_moi_timeline>
================
LƯỢT HIỆN TẠI (Lượt ${currentTurn}) LÀ LƯỢT ĐIỂM RƠI CHU KỲ 2 LƯỢT:
Bạn BẮT BUỘC phải lồng ghép khéo léo vào lời kể:
1. MANH MỐI SỰ KIỆN ĐANG LÀM: Xuất hiện ít nhất một manh mối trực quan (vết tích, vật phẩm rơi lại, lời nói lỡ miệng của NPC, hoặc biến cố tại hiện trường) thúc đẩy MC giải quyết sự kiện hiện tại "${currentEventName}".
2. CẤM MỚM MỒI SỰ KIỆN KẾ TIẾP:
   <cam_mom_moi_su_kien_tiep_theo_+luat_nhip_do_hai_luot>
================
   TUYỆT ĐỐI KHÔNG chèn thêm bất kỳ thông tin mớm mồi, điềm báo, tin đồn hay chi tiết hé lộ nào về nhiệm vụ hoặc sự kiện cốt truyện kế tiếp vào lời kể. Hãy tập trung 100% vào sự kiện hiện tại "${currentEventName}".
================
   </cam_mom_moi_su_kien_tiep_theo_+luat_nhip_do_hai_luot>
3. NGUYÊN TẮC KHÁCH QUAN: Manh mối của sự kiện hiện tại phải xuất hiện tự nhiên qua giác quan MC (nhìn thấy, nghe thấy, phát hiện), tuyệt đối cấm tự ý cấy suy nghĩ vô cớ thẳng vào đầu MC.
================
   </luat_nhip_do_hai_luot_+quy_tac_manh_moi_timeline>
</quy_tac_manh_moi_timeline>
`;
  }

  return `
<quy_tac_manh_moi_timeline>
   <luat_tiet_che_mach_truyen_+quy_tac_manh_moi_timeline>
================
LƯỢT HIỆN TẠI (Lượt ${currentTurn}): Tập trung giải quyết hành động chi tiết của người chơi và tương tác vi mô tại chỗ cho sự kiện hiện tại, tiết chế không tung thêm manh mối lớn và TUYỆT ĐỐI KHÔNG mớm mồi thông tin cho sự kiện cốt truyện kế tiếp.
================
   </luat_tiet_che_mach_truyen_+quy_tac_manh_moi_timeline>
</quy_tac_manh_moi_timeline>
`;
};
