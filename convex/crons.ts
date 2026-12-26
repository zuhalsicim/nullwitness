import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "recheck watched SQL migration URLs via Firecrawl",
  { hours: 6 },
  internal.firecrawlImport.recheckWatchedWorkspaces,
);

export default crons;
