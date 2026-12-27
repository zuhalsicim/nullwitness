import { describe, expect, it } from "vitest";
import {
  buildPhotonOtlpPayload,
  formatPhotonWitnessReply,
  parsePhotonSqlMessage,
} from "./photonOtlp";

describe("photonOtlp helpers", () => {
  it("builds a valid OTLP/JSON GenAI trace payload for Photon Insights", () => {
    const payload = buildPhotonOtlpPayload({
      traceId: "0123456789abcdef0123456789abcdef",
      rootSpanId: "0123456789abcdef",
      toolSpanId: "fedcba9876543210",
      startMs: 1700000000000,
      endMs: 1700000000250,
      workspaceSlug: "not-in-null-trap",
      workspaceTitle: "NOT EXISTS -> NOT IN Trap",
      trigger: "daytona",
      verdict: "counterexample",
      violatedRule: "Rule 01: NOT EXISTS vs NOT IN",
      checkedInstances: 6,
      daytonaDiverged: true,
      repairsCount: 2,
    });

    const spans = payload.resourceSpans[0].scopeSpans[0].spans;
    expect(spans).toHaveLength(2);
    expect(spans[0].name).toBe("nullwitness.daytona");
    expect(spans[0].traceId).toHaveLength(32);
    expect(spans[1].parentSpanId).toBe(spans[0].spanId);
    expect(spans[0].attributes).toContainEqual({
      key: "nullwitness.daytona_diverged",
      value: { boolValue: true },
    });
  });

  it("parses SQL pairs sent through a Photon messaging channel", () => {
    const msg = [
      "Check this rewrite:",
      "CREATE TABLE t (id INT NOT NULL, x INT);",
      "SELECT id FROM t WHERE x IS DISTINCT FROM 1;",
      "SELECT id FROM t WHERE x != 1;",
    ].join("\n");

    const parsed = parsePhotonSqlMessage(msg);
    expect(parsed).not.toBeNull();
    expect(parsed?.ddl).toContain("CREATE TABLE t");
    expect(parsed?.originalSql).toContain("IS DISTINCT FROM");
    expect(parsed?.rewriteSql).toContain("x != 1");
  });

  it("formats concise counterexample replies for Photon channels", () => {
    const reply = formatPhotonWitnessReply({
      status: "counterexample",
      checkedInstances: 12,
      violatedRule: "NOT IN NULL trap",
      diffSummary: "Original returned 1 row, rewrite returned 0 rows.",
      topRepairSql: "SELECT id FROM orders WHERE customer_id NOT IN (SELECT id FROM blocked WHERE id IS NOT NULL);",
    });
    expect(reply).toContain("Counterexample found");
    expect(reply).toContain("WHERE id IS NOT NULL");
  });
});
