import { formatTimelineObjectivesForPrompt } from '../utils/timelineQuestMapper';

/**
 * Tạo khối XML <active_quests> hiển thị đầy đủ danh sách từng mục tiêu con
 * kèm trạng thái [ĐÃ HOÀN THÀNH] / [CHƯA HOÀN THÀNH] để Tag Extractor kiểm tra chính xác.
 */
export const buildTagExtractorActiveQuestsXml = (quests: any[]): string => {
  let xml = '  <active_quests>\n';
  if (quests && quests.length > 0) {
    quests.forEach((q: any, idx: number) => {
      const objectivesList = Array.isArray(q.objectives) ? q.objectives : [];
      const totalCount = objectivesList.length;
      const completedCount = objectivesList.filter((o: any) => Boolean(o?.completed)).length;
      const remainingCount = Math.max(0, totalCount - completedCount);

      xml += `    <quest_13_1_${idx + 1} id="${q.id}">\n`;
      xml += `      <title>${q.title}</title>\n`;
      xml += `      <description>${q.description || ''}</description>\n`;
      if (totalCount > 0) {
        xml += `      <progress_summary>${completedCount}/${totalCount} mục tiêu đã hoàn thành (còn ${remainingCount} mục tiêu chưa hoàn thành)</progress_summary>\n`;
        xml += '      <objectives>\n';
        objectivesList.forEach((obj: any, oIdx: number) => {
          const statusLabel = obj?.completed ? 'ĐÃ HOÀN THÀNH' : 'CHƯA HOÀN THÀNH';
          xml += `        ${oIdx + 1}. [${statusLabel}] ${obj?.text || ''}\n`;
        });
        xml += '      </objectives>\n';
      } else {
        xml += `      <objectives>${q.description || 'Hoàn thành nhiệm vụ'}</objectives>\n`;
      }
      xml += `      <promised_rewards>${q.rewardText || ''}</promised_rewards>\n`;
      xml += `    </quest_13_1_${idx + 1}>\n`;
    });
  } else {
    xml += '    <no_quests>Hiện không có nhiệm vụ nào đang làm</no_quests>\n';
  }
  xml += '  </active_quests>\n';
  return xml;
};

/**
 * Tạo khối XML <original_timeline_event> kèm đầy đủ trạng thái từng mục tiêu của sự kiện cốt truyện.
 */
export const buildTagExtractorTimelineEventXml = (knowledgeBase: any): string => {
  if (!knowledgeBase?.arcState || knowledgeBase.arcState.originalTimelineIndex == null || !knowledgeBase.worldConfig?.timelineEvents) {
    return '';
  }

  const idx = knowledgeBase.arcState.originalTimelineIndex;
  const evt = knowledgeBase.worldConfig.timelineEvents[idx];
  if (!evt || knowledgeBase.arcState.originalEventResolved) {
    return '';
  }

  const activeMainStoryQuest = (knowledgeBase.allQuests || []).find((q: any) => q.id === `mainsq-${idx}`);
  const objectivesText = formatTimelineObjectivesForPrompt(evt, activeMainStoryQuest);

  let xml = '  <original_timeline_event>\n';
  xml += `    <name>${evt.eventName}</name>\n`;
  xml += `    <target>${evt.requiredAction || evt.description || 'Chưa xác định'}</target>\n`;
  xml += `    <objectives_checklist>\n${objectivesText}\n    </objectives_checklist>\n`;
  xml += '    <special_instructions>Đối với sự kiện có nhiều mục tiêu trong objectives_checklist: nếu MC mới hoàn thành MỘT hoặc MỘT SỐ mục tiêu (vẫn còn mục tiêu [CHƯA HOÀN THÀNH]), CHỈ xuất [QUEST_UPDATED] cho mục tiêu vừa xong và [EVENT_CHECK]. TUYỆT ĐỐI CẤM xuất [EVENT_COMPLETE] hoặc [QUEST_COMPLETED] khi vẫn còn bất kỳ mục tiêu nào [CHƯA HOÀN THÀNH].</special_instructions>\n';
  xml += '  </original_timeline_event>\n';
  return xml;
};
