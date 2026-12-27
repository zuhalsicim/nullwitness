export interface ExtractedSqlBundle {
  ddl: string;
  selects: string[];
  format: "markdown" | "html" | "plain";
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ");
}

function stripHtmlTags(input: string): string {
  return decodeHtmlEntities(
    input
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  );
}

function splitSqlStatements(source: string): { ddl: string; selects: string[] } {
  const statements = source
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);

  const ddls = statements.filter((s) => /\bCREATE\s+TABLE\b/i.test(s));
  const selects = statements.filter((s) => /^\s*SELECT\b/i.test(s));

  return {
    ddl: ddls.map((d) => `${d};`).join("\n\n"),
    selects: selects.map((s) => `${s};`),
  };
}

/**
 * Extracts CREATE TABLE DDL and SELECT queries from Markdown fenced blocks,
 * rendered Chromium HTML (<pre>/<code> blocks from Anchor Browser), or raw SQL.
 */
export function extractSqlFromDocument(raw: string): ExtractedSqlBundle {
  // 1. Markdown fenced SQL blocks
  const mdBlocks: string[] = [];
  const fenceRe = /```(?:sql|postgresql|postgres|sqlite|mysql)?\s*\r?\n([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(raw)) !== null) {
    mdBlocks.push(m[1]);
  }
  if (mdBlocks.length > 0) {
    const parsed = splitSqlStatements(mdBlocks.join("\n;\n"));
    if (parsed.ddl || parsed.selects.length > 0) {
      return { ...parsed, format: "markdown" };
    }
  }

  // 2. Rendered HTML <pre> / <code> blocks (e.g., Anchor Browser Web Unlocker)
  const looksLikeHtml = /<(?:html|body|pre|code|div|article)\b/i.test(raw);
  if (looksLikeHtml) {
    const htmlBlocks: string[] = [];
    const preRe = /<pre\b[^>]*>([\s\S]*?)<\/pre>/gi;
    const withoutPre = raw.replace(preRe, (_full, inner: string) => {
      htmlBlocks.push(stripHtmlTags(inner));
      return "\n";
    });
    const codeRe = /<code\b[^>]*>([\s\S]*?)<\/code>/gi;
    while ((m = codeRe.exec(withoutPre)) !== null) {
      const text = stripHtmlTags(m[1]);
      if (/\b(?:CREATE\s+TABLE|SELECT)\b/i.test(text)) {
        htmlBlocks.push(text);
      }
    }
    if (htmlBlocks.length > 0) {
      const parsed = splitSqlStatements(htmlBlocks.join("\n;\n"));
      if (parsed.ddl || parsed.selects.length > 0) {
        return { ...parsed, format: "html" };
      }
    }
    const stripped = stripHtmlTags(
      raw.replace(/<(?:script|style|noscript)\b[^>]*>[\s\S]*?<\/(?:script|style|noscript)>/gi, "\n"),
    );
    const parsedStripped = splitSqlStatements(stripped);
    return { ...parsedStripped, format: "html" };
  }

  // 3. Plain SQL text
  return { ...splitSqlStatements(raw), format: "plain" };
}
