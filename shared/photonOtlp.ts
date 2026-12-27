import { extractSqlFromDocument } from "./sqlExtract";

export interface PhotonOtlpTraceInput {
  traceId: string;
  rootSpanId: string;
  toolSpanId: string;
  startMs: number;
  endMs: number;
  workspaceSlug: string;
  workspaceTitle: string;
  trigger: "manual" | "mastra" | "daytona" | "webhook";
  verdict: string;
  violatedRule?: string;
  checkedInstances: number;
  daytonaDiverged?: boolean;
  repairsCount?: number;
}

type OtlpAttr = {
  key: string;
  value: { stringValue: string } | { intValue: string } | { boolValue: boolean };
};

function strAttr(key: string, value: string): OtlpAttr {
  return { key, value: { stringValue: value } };
}

function intAttr(key: string, value: number): OtlpAttr {
  return { key, value: { intValue: String(Math.round(value)) } };
}

function boolAttr(key: string, value: boolean): OtlpAttr {
  return { key, value: { boolValue: value } };
}

/**
 * Builds an OpenTelemetry OTLP/JSON ExportTraceServiceRequest payload matching
 * Photon Insights' GenAI semantic conventions (`invoke_agent` + `execute_tool`).
 */
export function buildPhotonOtlpPayload(input: PhotonOtlpTraceInput) {
  const startNs = `${Math.max(0, Math.floor(input.startMs))}000000`;
  const endNs = `${Math.max(Math.floor(input.startMs) + 1, Math.floor(input.endMs))}000000`;
  const midMs = Math.floor((input.startMs + Math.max(input.startMs + 1, input.endMs)) / 2);
  const midNs = `${midMs}000000`;

  const rootAttrs: OtlpAttr[] = [
    strAttr("gen_ai.operation.name", "invoke_agent"),
    strAttr("gen_ai.agent.name", "NullWitness"),
    strAttr("gen_ai.conversation.id", `nullwitness:${input.workspaceSlug}`),
    strAttr("nullwitness.workspace.slug", input.workspaceSlug),
    strAttr("nullwitness.workspace.title", input.workspaceTitle),
    strAttr("nullwitness.trigger", input.trigger),
    strAttr("nullwitness.verdict", input.verdict),
    intAttr("nullwitness.checked_instances", input.checkedInstances),
  ];
  if (input.violatedRule) {
    rootAttrs.push(strAttr("nullwitness.violated_rule", input.violatedRule));
  }
  if (typeof input.daytonaDiverged === "boolean") {
    rootAttrs.push(boolAttr("nullwitness.daytona_diverged", input.daytonaDiverged));
  }
  if (typeof input.repairsCount === "number") {
    rootAttrs.push(intAttr("nullwitness.repairs_count", input.repairsCount));
  }

  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            strAttr("service.name", "nullwitness"),
            strAttr("service.version", "0.2.0"),
            strAttr("deployment.environment", "production"),
          ],
        },
        scopeSpans: [
          {
            scope: {
              name: "nullwitness.photon.insights",
              version: "0.2.0",
            },
            spans: [
              {
                traceId: input.traceId,
                spanId: input.rootSpanId,
                name: `nullwitness.${input.trigger}`,
                kind: 1,
                startTimeUnixNano: startNs,
                endTimeUnixNano: endNs,
                attributes: rootAttrs,
                status: { code: 1 },
              },
              {
                traceId: input.traceId,
                spanId: input.toolSpanId,
                parentSpanId: input.rootSpanId,
                name: "sql3vl.verify_rewrite",
                kind: 1,
                startTimeUnixNano: startNs,
                endTimeUnixNano: midNs,
                attributes: [
                  strAttr("gen_ai.operation.name", "execute_tool"),
                  strAttr("gen_ai.tool.name", "kleene_3vl_witness_finder"),
                  strAttr("nullwitness.verdict", input.verdict),
                  intAttr("nullwitness.checked_instances", input.checkedInstances),
                ],
                status: { code: 1 },
              },
            ],
          },
        ],
      },
    ],
  };
}

/**
 * Parses an incoming Photon message (SMS/Telegram/WhatsApp/iMessage/Email)
 * into a DDL + original/rewrite SQL query pair.
 */
export function parsePhotonSqlMessage(text: string): {
  ddl: string;
  originalSql: string;
  rewriteSql: string;
} | null {
  const extracted = extractSqlFromDocument(text);
  if (extracted.selects.length < 2) return null;
  return {
    ddl: extracted.ddl,
    originalSql: extracted.selects[0],
    rewriteSql: extracted.selects[1],
  };
}

export function formatPhotonWitnessReply(args: {
  status: string;
  checkedInstances: number;
  violatedRule?: string;
  diffSummary?: string;
  topRepairSql?: string;
}): string {
  if (args.status === "counterexample") {
    const parts = [
      `NullWitness: Counterexample found (${args.violatedRule ?? "3VL mismatch"}).`,
      args.diffSummary ?? `Diverged within ${args.checkedInstances} bounded instances.`,
    ];
    if (args.topRepairSql) {
      parts.push(`Verified guarded repair: ${args.topRepairSql}`);
    }
    return parts.join(" ");
  }
  if (args.status === "equivalent_bounded") {
    return `NullWitness: Equivalent across ${args.checkedInstances} bounded 3VL instances (no NULL counterexample found).`;
  }
  return `NullWitness: Could not parse SQL pair (${args.diffSummary ?? "parse_error"}).`;
}
