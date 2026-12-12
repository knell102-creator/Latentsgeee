/**
 * Đọc Response từ các endpoint /api/* một cách an toàn:
 * phát hiện sớm trường hợp hosting (Netlify / Cloudflare / Render Static) trả về HTML fallback (<!DOCTYPE html>)
 * thay vì để JSON.parse ném lỗi khó hiểu "Unexpected token '<'".
 */
export async function parseJsonResponseSafely<T = any>(
  response: Response,
  endpointLabel: string
): Promise<T> {
  const rawText = await response.text();
  const trimmed = (rawText || '').trim();
  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  const looksLikeHtml =
    /^<!doctype/i.test(trimmed) ||
    /^<html/i.test(trimmed) ||
    (trimmed.startsWith('<') && !trimmed.startsWith('{') && !trimmed.startsWith('[')) ||
    contentType.includes('text/html');

  if (looksLikeHtml) {
    throw new Error(
      `Endpoint ${endpointLabel} trả về trang HTML thay vì JSON (HTTP ${response.status}). ` +
        `Nguyên nhân thường gặp: bạn đang deploy bản tĩnh mà thiếu Backend Proxy / Functions ` +
        `(cần bật Netlify Functions + netlify.toml, Cloudflare Pages Functions trong thư mục functions/, ` +
        `hoặc deploy dạng Web Service "npm start" trên Render).`
    );
  }

  if (!trimmed) {
    if (!response.ok) {
      throw new Error(`Endpoint ${endpointLabel} trả về phản hồi rỗng (HTTP ${response.status}).`);
    }
    return {} as T;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const preview = trimmed.slice(0, 140).replace(/\s+/g, ' ');
    throw new Error(
      `Endpoint ${endpointLabel} trả về dữ liệu không phải JSON hợp lệ (HTTP ${response.status}): ${preview}`
    );
  }
}
