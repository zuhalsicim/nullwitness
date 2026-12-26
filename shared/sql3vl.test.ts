import { describe, expect, it } from "vitest";
import { analyzeRewrite, proposeGuardedRewrites } from "./sql3vl";
import { SQL_PRESETS } from "./presets";

describe("NullWitness 3-Valued Logic Witness Engine", () => {
  it("catches the NOT IN NULL trap with a minimal concrete witness", () => {
    const preset = SQL_PRESETS.find((p) => p.slug === "not-in-null-trap")!;
    const res = analyzeRewrite(preset.ddl, preset.originalSql, preset.rewriteSql);
    expect(res.status).toBe("counterexample");
    expect(res.witness).toBeDefined();
    expect(Object.keys(res.witness!.tables).sort()).toEqual(["blocked", "orders"]);
    expect(res.witness!.tables.blocked.some((r) => r.id === null)).toBe(true);
    expect(res.witness!.originalRows.length).toBeGreaterThan(res.witness!.rewriteRows.length);
  });

  it("catches LEFT JOIN filter pushed into WHERE", () => {
    const preset = SQL_PRESETS.find((p) => p.slug === "left-join-where-pushdown")!;
    const res = analyzeRewrite(preset.ddl, preset.originalSql, preset.rewriteSql);
    expect(res.status).toBe("counterexample");
    expect(res.witness?.violatedRule).toMatch(/LEFT JOIN/i);
  });

  it("catches COUNT(col) vs COUNT(*) drift when col is nullable", () => {
    const preset = SQL_PRESETS.find((p) => p.slug === "count-col-vs-count-star")!;
    const res = analyzeRewrite(preset.ddl, preset.originalSql, preset.rewriteSql);
    expect(res.status).toBe("counterexample");
    expect(res.witness?.violatedRule).toMatch(/COUNT/i);
  });

  it("catches != vs IS DISTINCT FROM under Kleene 3VL", () => {
    const preset = SQL_PRESETS.find((p) => p.slug === "not-equal-vs-distinct-from")!;
    const res = analyzeRewrite(preset.ddl, preset.originalSql, preset.rewriteSql);
    expect(res.status).toBe("counterexample");
    expect(res.witness!.tables.flags.some((r) => r.state === null)).toBe(true);
  });

  it("catches OR split into UNION ALL duplicate rows", () => {
    const preset = SQL_PRESETS.find((p) => p.slug === "or-to-union-all-dup")!;
    const res = analyzeRewrite(preset.ddl, preset.originalSql, preset.rewriteSql);
    expect(res.status).toBe("counterexample");
    expect(res.witness!.rewriteRows.length).toBeGreaterThan(res.witness!.originalRows.length);
  });

  it("proves schema-guarded NOT NULL equivalence and flags constraint sensitivity", () => {
    const preset = SQL_PRESETS.find((p) => p.slug === "schema-guarded-not-null-proof")!;
    const res = analyzeRewrite(preset.ddl, preset.originalSql, preset.rewriteSql);
    expect(res.status).toBe("equivalent_bounded");
    expect(res.sensitivities.some((s) => s.table === "blocked" && s.column === "id")).toBe(true);
  });

  it("synthesizes and machine-verifies safe guarded rewrites", () => {
    const preset = SQL_PRESETS.find((p) => p.slug === "not-in-null-trap")!;
    const repairs = proposeGuardedRewrites(preset.ddl, preset.originalSql, preset.rewriteSql);
    expect(repairs.length).toBeGreaterThan(0);
    expect(repairs.some((r) => r.verifiedEquivalent)).toBe(true);
  });
});
