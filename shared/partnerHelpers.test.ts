import { describe, expect, it } from "vitest";
import {
  buildComposioGithubPayload,
  buildCounterexampleNarration,
  buildSupermemoryDocument,
  buildTregSqlDocsQuery,
  normalizeGitCafeUrl,
  pcm16ToWav,
} from "./partnerHelpers";

describe("partnerHelpers", () => {
  it("wraps PCM16 mono bytes in a valid 44-byte RIFF/WAVE header", () => {
    const pcm = new Uint8Array([0, 0, 127, 0, 128, 255]);
    const wav = pcm16ToWav(pcm, 24000, 1);
    expect(wav.byteLength).toBe(44 + pcm.byteLength);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE");
    expect(String.fromCharCode(...wav.slice(36, 40))).toBe("data");
    const view = new DataView(wav.buffer);
    expect(view.getUint32(24, true)).toBe(24000);
    expect(view.getUint32(40, true)).toBe(pcm.byteLength);
  });

  it("normalizes git.cafe repo, blob, and PR URLs to native Markdown endpoints", () => {
    expect(normalizeGitCafeUrl("https://git.cafe/theo/t3code")).toEqual({
      fetchUrl: "https://git.cafe/theo/t3code/llms.txt",
      displayUrl: "https://git.cafe/theo/t3code",
      kind: "llms_txt",
    });
    expect(normalizeGitCafeUrl("https://git.cafe/acme/sql-app/pull/42")).toEqual({
      fetchUrl: "https://git.cafe/acme/sql-app/pull/42/diffs.md",
      displayUrl: "https://git.cafe/acme/sql-app/pull/42",
      kind: "pr_diff",
    });
    expect(normalizeGitCafeUrl("https://git.cafe/acme/sql-app/blob/main/queries.sql")).toEqual({
      fetchUrl: "https://git.cafe/acme/sql-app/blob/main/queries.sql?format=markdown",
      displayUrl: "https://git.cafe/acme/sql-app/blob/main/queries.sql",
      kind: "file_markdown",
    });
    expect(() => normalizeGitCafeUrl("https://example.com/foo/bar")).toThrow(/git\.cafe/i);
  });

  it("builds concise AssemblyAI narration, Supermemory record, and Composio PR comment", () => {
    const script = buildCounterexampleNarration({
      title: "NOT IN vs NOT EXISTS",
      status: "counterexample",
      violatedRule: "NOT IN with nullable subquery",
      diffSummary: "Original returns 1 row; rewrite returns 0 rows.",
      guardSql: "SELECT o.id FROM orders o WHERE NOT EXISTS (SELECT 1 FROM blocked b WHERE b.id = o.customer_id);",
    });
    expect(script.length).toBeLessThanOrEqual(420);
    expect(script).toContain("Counterexample found");

    const memDoc = buildSupermemoryDocument({
      slug: "not-in-null-trap",
      title: "NOT IN vs NOT EXISTS",
      status: "counterexample",
      violatedRule: "NOT IN with nullable subquery",
      ddl: "CREATE TABLE blocked (id INT);",
      originalSql: "SELECT 1;",
      rewriteSql: "SELECT 2;",
    });
    expect(memDoc).toContain("Violated 3VL Rule");

    const comment = buildComposioGithubPayload({
      slug: "not-in-null-trap",
      title: "NOT IN vs NOT EXISTS",
      status: "counterexample",
      violatedRule: "NOT IN with nullable subquery",
      originalSql: "SELECT 1;",
      rewriteSql: "SELECT 2;",
      guardSql: "SELECT 1;",
    });
    expect(comment).toContain("BLOCKED");
    expect(comment).toContain("Verified Guarded Replacement");

    const tregQuery = buildTregSqlDocsQuery({
      title: "NOT IN vs NOT EXISTS NULL trap",
      violatedRule: "NOT IN with nullable subquery",
      dialect: "PostgreSQL",
    });
    expect(tregQuery).toContain("SQL three valued logic NULL");
    expect(tregQuery).toContain("PostgreSQL");
    expect(tregQuery.length).toBeLessThanOrEqual(140);
  });
});
