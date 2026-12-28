export const decode = (s) =>
  String(s)
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();

/** Markup that is not text to read. It goes before the tags do, or what is inside it would stay. */
const NOT_TEXT = /<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi;

/** What a page says, without its code. */
export function pageText(html, { lines = false } = {}) {
  const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1] ?? html;
  if (lines) {
    // A manual is read by its headings and its paragraphs, so they are kept; the menus around the text are not.
    const main = /<(main|article)\b[^>]*>([\s\S]*)<\/\1>/i.exec(body)?.[2] ?? body;
    const marked = main.replace(NOT_TEXT, ' ').replace(/<(nav|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n\n${'#'.repeat(Number(n))} `).replace(/<(?:br|\/?(?:p|div|li|tr|pre|ul|ol|table|section|dt|dd|h[1-6]))\b[^>]*>/gi, '\n');
    return decode(marked.replace(/<[^>]+>/g, '')).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  return decode(body.replace(NOT_TEXT, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
