import { describe, expect, it } from "vitest";
import { analyzeRewrite } from "./sql3vl";
import { SQL_PRESETS } from "./presets";
import {
  buildDaytonaPythonScript,
  buildSeedInserts,
  parseDaytonaSandboxOutput,
} from "./daytonaScript";

describe("Daytona live SQL sandbox script builder", () => {
  it("builds concrete NULL witness INSERT statements for broken presets", () => {
    const preset = SQL_PRESETS.find((p) => p.slug === "not-in-null-trap")!;
    const analysis = analyzeRewrite(preset.ddl, preset.originalSql, preset.rewriteSql);
    expect(analysis.status).toBe("counterexample");
    const inserts = buildSeedInserts(analysis.witness?.tables, analysis.inferredTables);
    expect(inserts.length).toBeGreaterThanOrEqual(2);
    expect(inserts.some((s) => s.includes('INSERT INTO "blocked"') && s.includes("NULL"))).toBe(true);
    expect(inserts.some((s) => s.includes('INSERT INTO "orders"'))).toBe(true);
  });

  it("builds non-empty fallback seed rows for bounded-equivalent presets", () => {
    const preset = SQL_PRESETS.find((p) => p.slug === "schema-guarded-not-null-proof")!;
    const analysis = analyzeRewrite(preset.ddl, preset.originalSql, preset.rewriteSql);
    expect(analysis.status).toBe("equivalent_bounded");
    const inserts = buildSeedInserts(analysis.witness?.tables, analysis.inferredTables);
    expect(inserts.length).toBeGreaterThanOrEqual(4);
    expect(inserts.some((s) => s.includes('INSERT INTO "orders"'))).toBe(true);
  });

  it("safely Base64-encodes SQL payloads with quotes and newlines into Python", () => {
    const script = buildDaytonaPythonScript({
      ddl: "CREATE TABLE t (id INT, note TEXT);",
      inserts: ["INSERT INTO \"t\" (\"id\", \"note\") VALUES (1, 'O''Brien');"],
      originalSql: "SELECT id FROM t WHERE note IS DISTINCT FROM 'a';",
      rewriteSql: "SELECT id FROM t WHERE note != 'a';",
    });
    expect(script).toContain("base64.b64decode");
    expect(script).toContain('print("NULLWITNESS_JSON:"');
    expect(script).not.toContain("O''Brien");
  });

  it("parses structured NULLWITNESS_JSON output even with leading sandbox noise", () => {
    const raw = [
      "booting python runtime...",
      'NULLWITNESS_JSON:{"ok":true,"sqliteVersion":"3.45.1","pythonVersion":"3.12.3","originalCols":["id"],"originalRows":[{"id":1}],"rewriteCols":["id"],"rewriteRows":[],"diverged":true}',
    ].join("\n");
    const parsed = parseDaytonaSandboxOutput(raw);
    expect(parsed.ok).toBe(true);
    expect(parsed.sqliteVersion).toBe("3.45.1");
    expect(parsed.diverged).toBe(true);
    expect(parsed.originalRows).toEqual([{ id: 1 }]);
    expect(parsed.rewriteRows).toEqual([]);
  });

  it("throws a helpful error if structured marker is missing", () => {
    expect(() => parseDaytonaSandboxOutput("Traceback: syntax error")).toThrow(
      /did not return structured SQL output/i,
    );
  });
});
