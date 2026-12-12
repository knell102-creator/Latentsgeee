import { KnowledgeBase } from '../../types';
import { parseTagValue } from '../parseTagValue';

/**
 * Xử lý tag [NHAMCHAN_UPDATE: value="..."] hoặc [NHAMCHAN: value="..."]
 * để cập nhật trực tiếp biến `nhamchan` vào KnowledgeBase.
 */
export const processNhamChanUpdate = (
  currentKb: KnowledgeBase,
  tagParams: Record<string, string> | string
): { updatedKb: KnowledgeBase } => {
  const newKb = currentKb;
  const params =
    typeof tagParams === 'string' ? parseTagValue(tagParams) : tagParams || {};

  const rawVal = (
    params.value ??
    params.nhamchan ??
    params.set ??
    params.delta ??
    ''
  )
    .toString()
    .trim();

  if (!rawVal) {
    return { updatedKb: newKb };
  }

  const currentVal = Math.max(0, Math.floor(Number(newKb.nhamchan ?? 0) || 0));

  if (/^\+=\s*\d+$/i.test(rawVal) || /^\+\s*\d+$/i.test(rawVal)) {
    const delta = parseInt(rawVal.replace(/[^\d]/g, ''), 10);
    if (!isNaN(delta)) {
      newKb.nhamchan = Math.max(0, currentVal + delta);
    }
  } else if (/^-=\s*\d+$/i.test(rawVal)) {
    const delta = parseInt(rawVal.replace(/[^\d]/g, ''), 10);
    if (!isNaN(delta)) {
      newKb.nhamchan = Math.max(0, currentVal - delta);
    }
  } else {
    const parsed = parseInt(rawVal.replace(/[^-\d]/g, ''), 10);
    if (!isNaN(parsed)) {
      newKb.nhamchan = Math.max(0, parsed);
    }
  }

  return { updatedKb: newKb };
};

/**
 * Quét cơ học từ rawText / <update_data> để bắt các trường hợp AI viết
 * thẻ XML, tag ngoặc vuông hoặc câu tự nhiên cập nhật `nhamchan`.
 */
export const extractNhamChanTagsFromText = (rawText: string): string[] => {
  if (!rawText) return [];

  const updateMatch = rawText.match(
    /<(?:update_data|xml_updates)>([\s\S]*?)(?:<\/(?:update_data|xml_updates)>|$)/i
  );
  const scope = updateMatch ? updateMatch[1] : rawText;

  // 1. Tag dạng [NHAMCHAN_UPDATE: value="2"] hoặc [NHAMCHAN: value="0"]
  const bracketMatch = scope.match(
    /\[NHAMCHAN(?:_UPDATE)?\s*:\s*([^\]]+)\]/i
  );
  if (bracketMatch && bracketMatch[1]) {
    const parsed = parseTagValue(bracketMatch[1]);
    const val = parsed.value ?? parsed.nhamchan ?? parsed.set ?? parsed.delta;
    if (val !== undefined && val !== '') {
      return [`[NHAMCHAN_UPDATE: value="${val}"]`];
    }
  }

  // 2. XML <nhamchan_update value="2" /> hoặc <nhamchan>2</nhamchan>
  const xmlAttrMatch = scope.match(
    /<nhamchan(?:_update)?[^>]*\b(?:value|nhamchan)\s*=\s*["']?([+\-=]*\d+)["']?[^>]*\/?>/i
  );
  if (xmlAttrMatch && xmlAttrMatch[1]) {
    return [`[NHAMCHAN_UPDATE: value="${xmlAttrMatch[1]}"]`];
  }

  const xmlBodyMatch = scope.match(
    /<nhamchan(?:_update)?>\s*([+\-=]*\d+)\s*<\/nhamchan(?:_update)?>/i
  );
  if (xmlBodyMatch && xmlBodyMatch[1]) {
    return [`[NHAMCHAN_UPDATE: value="${xmlBodyMatch[1]}"]`];
  }

  // 3. Ngôn ngữ tự nhiên trong <update_data>: "reset nhamchan về 0", "nhamchan = 2", "nhamchan +1"
  if (updateMatch) {
    if (/(?:reset|đặt lại|đưa)\s+nhamchan\s+(?:về|=|thành)\s*0/i.test(scope)) {
      return [`[NHAMCHAN_UPDATE: value="0"]`];
    }
    const assignMatch = scope.match(/\bnhamchan\s*(?:=|:|là|thành)\s*(\d+)\b/i);
    if (assignMatch && assignMatch[1]) {
      return [`[NHAMCHAN_UPDATE: value="${assignMatch[1]}"]`];
    }
    const incMatch = scope.match(/\bnhamchan\s*(?:\+=|\+)\s*(\d+)\b/i);
    if (incMatch && incMatch[1]) {
      return [`[NHAMCHAN_UPDATE: value="+=${incMatch[1]}"]`];
    }
  }

  return [];
};

/**
 * Áp dụng trực tiếp toàn bộ tag NHAMCHAN_UPDATE / NHAMCHAN trong tagBatch vào KnowledgeBase.
 */
export const applyNhamChanTagsToKb = (
  kb: KnowledgeBase,
  tagBatch: string[]
): KnowledgeBase => {
  if (!kb || !Array.isArray(tagBatch) || tagBatch.length === 0) return kb;

  let workingKb = kb;
  for (const rawTag of tagBatch) {
    if (!rawTag || typeof rawTag !== 'string') continue;
    const match = rawTag
      .trim()
      .match(/^\[(NHAMCHAN_UPDATE|NHAMCHAN)(?::\s*([\s\S]*))?\]$/i);
    if (match) {
      const { updatedKb } = processNhamChanUpdate(workingKb, match[2] || '');
      workingKb = updatedKb;
    }
  }
  return workingKb;
};
