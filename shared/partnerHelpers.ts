export interface GitCafeTarget {
  fetchUrl: string;
  displayUrl: string;
  kind: "pr_diff" | "file_markdown" | "llms_txt";
}

/**
 * Wraps raw 16-bit signed little-endian PCM bytes in a standard 44-byte RIFF/WAVE header
 * so AssemblyAI TTS-1.1 audio plays directly inside HTML5 <audio> elements in all browsers.
 */
export function pcm16ToWav(pcm: Uint8Array, sampleRate = 24000, channels = 1): Uint8Array {
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const wav = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(wav.buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  wav.set(pcm, 44);
  return wav;
}

/**
 * Normalizes any public git.cafe URL into its native agent-friendly Markdown / diff endpoint
 * (https://git.cafe/docs/agent-workflows.md) without requiring authentication.
 */
export function normalizeGitCafeUrl(input: string): GitCafeTarget {
  const trimmed = input.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Enter a valid https://git.cafe/<owner>/<repo>... URL.");
  }
  if (parsed.hostname !== "git.cafe" && parsed.hostname !== "www.git.cafe") {
    throw new Error("Git Cafe importer requires a https://git.cafe/... repository, file, or PR URL.");
  }

  const pathname = parsed.pathname.replace(/\/+$/, "");
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length < 2) {
    throw new Error("Expected https://git.cafe/<owner>/<repo> (or a blob/pull path).");
  }

  const displayUrl = `https://git.cafe${pathname}`;

  if (pathname.endsWith("/llms.txt")) {
    return { fetchUrl: `https://git.cafe${pathname}`, displayUrl, kind: "llms_txt" };
  }
  if (pathname.endsWith("/diffs.md")) {
    return { fetchUrl: `https://git.cafe${pathname}`, displayUrl, kind: "pr_diff" };
  }
  if (segments.length >= 4 && segments[2] === "pull") {
    return {
      fetchUrl: `https://git.cafe/${segments[0]}/${segments[1]}/pull/${segments[3]}/diffs.md`,
      displayUrl,
      kind: "pr_diff",
    };
  }
  if (segments.length === 2) {
    return {
      fetchUrl: `https://git.cafe/${segments[0]}/${segments[1]}/llms.txt`,
      displayUrl,
      kind: "llms_txt",
    };
  }
  const url = new URL(`https://git.cafe${pathname}`);
  url.searchParams.set("format", "markdown");
  return { fetchUrl: url.toString(), displayUrl, kind: "file_markdown" };
}

/**
 * Builds a concise spoken walkthrough script (< 420 chars) for AssemblyAI TTS-1.1 narration.
 */
export function buildCounterexampleNarration(args: {
  title: string;
  status: string;
  violatedRule?: string;
  diffSummary?: string;
  guardSql?: string;
}): string {
  if (args.status === "counterexample") {
    const parts = [
      `NullWitness audit for ${args.title}.`,
      args.violatedRule ? `Counterexample found: ${args.violatedRule}.` : "Counterexample found under three-valued logic.",
      args.diffSummary ?? "The candidate rewrite returns different rows when nullable columns contain NULL.",
      args.guardSql
        ? "A machine-verified guarded SQL replacement has been synthesized and is ready to apply."
        : "Review the minimal NULL witness table to add an explicit IS NOT NULL guard.",
    ];
    return parts.join(" ").slice(0, 420);
  }
  return `NullWitness audit for ${args.title}. No NULL counterexample was found across bounded three-valued logic instances. Check constraint sensitivity before dropping NOT NULL constraints.`.slice(
    0,
    420,
  );
}

/**
 * Formats a verified SQL 3VL finding for long-term recall in Supermemory.
 */
export function buildSupermemoryDocument(args: {
  slug: string;
  title: string;
  status: string;
  violatedRule?: string;
  diffSummary?: string;
  ddl: string;
  originalSql: string;
  rewriteSql: string;
  guardSql?: string;
}): string {
  return [
    `Workspace: ${args.title} (${args.slug})`,
    `Verdict: ${args.status}`,
    args.violatedRule ? `Violated 3VL Rule: ${args.violatedRule}` : null,
    args.diffSummary ? `Divergence: ${args.diffSummary}` : null,
    `DDL:\n${args.ddl.trim()}`,
    `Original SQL:\n${args.originalSql.trim()}`,
    `Candidate Rewrite:\n${args.rewriteSql.trim()}`,
    args.guardSql ? `Verified Guarded Rewrite:\n${args.guardSql.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Builds a GitHub PR/Issue Markdown audit comment payload compatible with Composio GitHub tools.
 */
export function buildComposioGithubPayload(args: {
  slug: string;
  title: string;
  status: string;
  violatedRule?: string;
  diffSummary?: string;
  originalSql: string;
  rewriteSql: string;
  guardSql?: string;
}): string {
  const verdict =
    args.status === "counterexample"
      ? `**BLOCKED — 3VL NULL Counterexample Found** (${args.violatedRule ?? "Kleene 3VL mismatch"})`
      : "**PASSED — Equivalent Across Bounded 3VL Instances**";

  const lines = [
    `### NullWitness SQL 3VL Verification: \`${args.title}\``,
    "",
    verdict,
    args.diffSummary ? `> ${args.diffSummary}` : "",
    "",
    "**Original Query:**",
    "```sql",
    args.originalSql.trim(),
    "```",
    "**Candidate Rewrite:**",
    "```sql",
    args.rewriteSql.trim(),
    "```",
  ];

  if (args.guardSql) {
    lines.push("**Verified Guarded Replacement (Mastra + NullWitness):**", "```sql", args.guardSql.trim(), "```");
  }

  lines.push("", `_Generated by NullWitness (\`${args.slug}\`) via Convex + Composio remediation schema._`);
  return lines.filter((l) => l !== undefined).join("\n");
}

/**
 * Builds a concise SQL documentation search query for Treg routed web search (`treg.web.search`).
 */
export function buildTregSqlDocsQuery(args: {
  title: string;
  violatedRule?: string;
  dialect?: string;
}): string {
  const focus = args.violatedRule?.trim() || args.title.trim();
  const dialect = args.dialect?.trim() || "PostgreSQL";
  return `SQL three valued logic NULL ${focus} ${dialect} documentation`
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}
