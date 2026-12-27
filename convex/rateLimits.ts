import { RateLimiter, MINUTE, HOUR } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";

export const rateLimiter = new RateLimiter(components.rateLimiter, {
  daytonaWorkspace: { kind: "fixed window", rate: 1, period: 15_000 },
  daytonaGlobal: { kind: "fixed window", rate: 45, period: HOUR },
  assemblyaiTts: { kind: "token bucket", rate: 12, period: MINUTE, capacity: 4 },
  supermemorySync: { kind: "token bucket", rate: 25, period: MINUTE, capacity: 8 },
  composioDiscover: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 6 },
  gitcafeImport: { kind: "token bucket", rate: 25, period: MINUTE, capacity: 8 },
  tregSearch: { kind: "token bucket", rate: 15, period: MINUTE, capacity: 5 },
});
