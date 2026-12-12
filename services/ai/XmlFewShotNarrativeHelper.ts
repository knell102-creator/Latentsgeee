import {
  FEWSHOT_SAMPLE_USER_TURN,
  FEWSHOT_SAMPLE_MODEL_JSON,
} from "./StructuredNarrativeHelper";

export const cleanXmlFewShotModelId = (modelName: string = ""): string => {
  if (!modelName) return "";
  return modelName.replace(/^models\//i, "").trim().toLowerCase();
};

export const XML_FEWSHOT_FLASH_3X_MODELS = new Set<string>([
  "gemini-3.5-flash",
  "gemini-3.6-flash",
  "gemini-3.7-flash",
  "gemini-3.8-flash",
]);

/**
 * Kiểm tra xem model có thuộc nhóm Gemini 3.x Flash (3.5, 3.6, 3.7, 3.8) dùng XML Few-Shot Multi-Turn + User Anchor hay không (loại trừ biến thể lite).
 */
export const isXmlFewShotFlash3xModel = (modelName: string = ""): boolean => {
  const cleanId = cleanXmlFewShotModelId(modelName);
  if (!cleanId || cleanId.includes("lite")) return false;
  return XML_FEWSHOT_FLASH_3X_MODELS.has(cleanId);
};

/**
 * Kiểm tra xem model có phải là Gemini 3.5 Flash hoặc Gemini 3.6 Flash không (loại trừ biến thể lite).
 * Các model này chuyển sang dùng XML Few-Shot Multi-Turn thay cho JSON Schema Constrained Decoding
 * để tránh lỗi dấu ngoặc kép `"` trong cú pháp thoại `##id|emoji|"lời thoại"##` đóng sớm trường `"content"`.
 */
export const isFlash35Or36Model = (modelName: string = ""): boolean => {
  const cleanId = cleanXmlFewShotModelId(modelName);
  if (!cleanId || cleanId.includes("lite")) return false;
  return (
    cleanId === "gemini-3.5-flash" ||
    cleanId === "gemini-3.6-flash" ||
    cleanId.startsWith("gemini-3.5-flash-") ||
    cleanId.startsWith("gemini-3.6-flash-")
  );
};

/**
 * Chuyển đổi mẫu đồng thẩm định từ FEWSHOT_SAMPLE_MODEL_JSON sang chuỗi XML thuần chuẩn của hệ thống.
 */
export const convertFewShotSampleToXmlString = (): string => {
  const sample = FEWSHOT_SAMPLE_MODEL_JSON;
  const sections: string[] = [];

  if (sample.thinking) {
    sections.push(`<thinking>\n${sample.thinking}\n</thinking>`);
  }
  if (sample.content) {
    sections.push(`<content>\n${sample.content}\n</content>`);
  }
  if (sample.scene_context) {
    sections.push(`<bối cảnh>\n${sample.scene_context}\n</bối cảnh>`);
  }
  if (sample.entity_tracking) {
    sections.push(`<Entity_Tracking>\n${sample.entity_tracking}\n</Entity_Tracking>`);
  }
  if (sample.update_data) {
    sections.push(`<update_data>\n${sample.update_data}\n</update_data>`);
  }
  if (sample.flash_summary) {
    sections.push(`<flash_summary>\n${sample.flash_summary}\n</flash_summary>`);
  }
  if (Array.isArray(sample.choices) && sample.choices.length > 0) {
    sections.push(`<choice>\n${sample.choices.join("\n")}\n</choice>`);
  }

  return sections.join("\n");
};

const FEWSHOT_SAMPLE_XML_MODEL_TURN_TEXT = convertFewShotSampleToXmlString();

/**
 * Xây dựng mảng contents Few-Shot Multi-Turn dạng XML thuần (user -> model XML -> user)
 * dành cho Gemini 3.5 Flash và Gemini 3.6 Flash.
 */
export const buildXmlFewShotMultiTurnContents = (
  realPrompt: string,
  inlineParts?: { mimeType: string; data: string }[],
  userAnchorText?: string
): any[] => {
  const realUserParts: any[] = [];

  if (inlineParts && inlineParts.length > 0) {
    inlineParts.forEach((part) => {
      realUserParts.push({
        inlineData: {
          mimeType: part.mimeType,
          data: part.data,
        },
      });
    });
  }

  const finalRealPrompt =
    userAnchorText && !realPrompt.includes("<neo_dau_ra_+user_prefill_anchor>")
      ? `${realPrompt}\n\n${userAnchorText}`
      : realPrompt;

  realUserParts.push({ text: finalRealPrompt });

  return [
    {
      role: "user",
      parts: [{ text: FEWSHOT_SAMPLE_USER_TURN }],
    },
    {
      role: "model",
      parts: [{ text: FEWSHOT_SAMPLE_XML_MODEL_TURN_TEXT }],
    },
    {
      role: "user",
      parts: realUserParts,
    },
  ];
};

/**
 * Kiểm tra xem trước thẻ đóng `</content>` cuối cùng có bị ngắt ngay tại thẻ mở thoại dạng `##id|emoji|`
 * (bỏ trống lời thoại và thiếu dấu `##` đóng) hay không.
 */
export const hasTruncatedDialogueBeforeContentClose = (rawText: string): boolean => {
  if (!rawText) return false;
  const contentCloseIdx = rawText.lastIndexOf("</content>");
  if (contentCloseIdx === -1) return false;
  const beforeClose = rawText.slice(0, contentCloseIdx);
  return /(?:^|\n)\s*##[^|#\n]+\|[^|#\n]*\|\s*["“']?\s*$/u.test(beforeClose);
};
