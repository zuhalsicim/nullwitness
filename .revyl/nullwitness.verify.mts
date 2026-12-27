import { open } from "@revyl/verify";

const targetUrl =
  process.env.NULLWITNESS_URL || "https://zuhalsicimkaradavut.com/nullwitness/";

const session = await open({
  platform: "web",
  app: {
    url: targetUrl,
    name: "NullWitness",
  },
  viewport: {
    width: 1440,
    height: 900,
  },
});

try {
  await session.validation(
    "The NullWitness workbench loads with the title NullWitness, a Counterexample Found banner for NOT IN, and a Minimal Counterexample Database table containing at least one NULL chip.",
  );

  await session.instruction(
    'Click the "Verify in Daytona Sandbox" button and wait for the Daytona Live SQL Sandbox Execution panel to update.',
  );

  await session.validation(
    "The Daytona Live SQL Sandbox Execution panel shows Confirmed divergence in real SQLite and displays both Original Query and Rewrite Query result tables.",
  );

  await session.instruction(
    'Click the "Emit Photon Trace" button in the Photon Insights panel and wait for the trace status badge to update.',
  );

  await session.validation(
    "The Photon Insights panel displays an ingested OTLP trace ID and HTTP 200 status.",
  );

  await session.screenshot({ path: ".verify/nullwitness-revyl-pass.png" });
} finally {
  await session.close();
}
