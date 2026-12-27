import { useEffect, useMemo, useState } from "react";
import * as Sentry from "@sentry/react";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  Activity,
  AlertTriangle,
  Anchor,
  Box,
  Brain,
  CheckCircle2,
  Database,
  Flame,
  GitBranch,
  Globe,
  LogIn,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Terminal,
  Volume2,
  Wrench,
} from "lucide-react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import {
  analyzeRewrite,
  proposeGuardedRewrites,
  type AnalysisResult,
  type RepairCandidate,
  type Row,
  type Scalar,
} from "../shared/sql3vl";
import { SQL_PRESETS } from "../shared/presets";

interface AppProps {
  convexConfigured: boolean;
  sentryConfigured: boolean;
}

interface ComposioToolSummary {
  slug: string;
  name: string;
  toolkit: string;
  requiredParams: string[];
  paramCount: number;
}

interface SupermemoryMatch {
  id: string;
  snippet: string;
  similarity: number;
  slug?: string;
  rule?: string;
}

interface TregCitation {
  title: string;
  url: string;
  snippet: string;
  source?: string;
}

function renderCell(val: Scalar) {
  if (val === null || val === undefined) {
    return <span className="null-chip">NULL</span>;
  }
  return String(val);
}

function ResultMiniTable({
  title,
  cols,
  rows,
  badge,
}: {
  title: string;
  cols: string[];
  rows: Row[];
  badge?: string;
}) {
  return (
    <div className="mini-table-wrap">
      <div className="mini-table-title">
        <span>{title}</span>
        <span style={{ color: "var(--muted)", fontWeight: 500 }}>
          {badge ?? `${rows.length} row${rows.length === 1 ? "" : "s"}`}
        </span>
      </div>
      {rows.length === 0 ? (
        <div className="empty-note">(0 rows returned)</div>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr key={idx}>
                {cols.map((c) => (
                  <td key={c}>{renderCell(row[c] ?? null)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ConvexConnectedWorkbench({ sentryConfigured }: { sentryConfigured: boolean }) {
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "counterexample" | "equivalent_bounded"
  >("all");
  const [activeSlug, setActiveSlug] = useState<string>(SQL_PRESETS[0].slug);
  const [workosToken, setWorkosToken] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("workos_session");
    if (fromQuery) {
      window.localStorage.setItem("nullwitness_workos_token", fromQuery);
      params.delete("workos_session");
      const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState({}, "", next);
      return fromQuery;
    }
    return window.localStorage.getItem("nullwitness_workos_token") ?? "";
  });

  const workspaces = useQuery(api.workspaces.listWorkspaces, {
    searchText: searchText.trim() || undefined,
    statusFilter: statusFilter === "all" ? undefined : statusFilter,
  });
  const activeDetail = useQuery(api.workspaces.getWorkspaceBySlug, {
    slug: activeSlug,
  });
  const workosSession = useQuery(
    api.workspaces.getWorkosSession,
    workosToken ? { token: workosToken } : "skip",
  );

  const seedPresets = useMutation(api.workspaces.seedPresets);
  const saveAndVerify = useMutation(api.workspaces.saveAndVerify);
  const runRepair = useAction(api.mastraRepair.runRepair);
  const importFromUrl = useAction(api.firecrawlImport.importFromUrl);
  const renderWithAnchor = useAction(api.anchorImport.renderAndImportUrl);
  const importFromGitCafe = useAction(api.gitcafeImport.importFromGitCafe);
  const verifyInSandbox = useAction(api.daytonaVerify.verifyInSandbox);
  const emitPhotonTrace = useAction(api.photonTelemetry.emitRunTrace);
  const generateAudioBrief = useAction(api.assemblyaiBrief.generateAudioBrief);
  const rememberWorkspace = useAction(api.supermemoryRecall.rememberWorkspace);
  const recallSimilar = useAction(api.supermemoryRecall.recallSimilar);
  const prepareRemediationTools = useAction(api.composioAction.prepareRemediationTools);
  const citeSqlDocs = useAction(api.tregSearch.citeSqlDocs);
  const getWorkosAuthStatus = useAction(api.workosAuth.getAuthStatus);

  const [seeded, setSeeded] = useState(false);
  useEffect(() => {
    if (!seeded && workspaces !== undefined && workspaces.length === 0) {
      setSeeded(true);
      void seedPresets({});
    }
  }, [seeded, workspaces, seedPresets]);

  const initialPreset = SQL_PRESETS[0];
  const [title, setTitle] = useState(initialPreset.title);
  const [ddl, setDdl] = useState(initialPreset.ddl);
  const [originalSql, setOriginalSql] = useState(initialPreset.originalSql);
  const [rewriteSql, setRewriteSql] = useState(initialPreset.rewriteSql);
  const [importUrl, setImportUrl] = useState("");
  const [busySave, setBusySave] = useState(false);
  const [busyRepair, setBusyRepair] = useState(false);
  const [busyImport, setBusyImport] = useState(false);
  const [busyAnchor, setBusyAnchor] = useState(false);
  const [busyGitCafe, setBusyGitCafe] = useState(false);
  const [busySandbox, setBusySandbox] = useState(false);
  const [busyPhoton, setBusyPhoton] = useState(false);
  const [busyAudio, setBusyAudio] = useState(false);
  const [busyMemory, setBusyMemory] = useState(false);
  const [busyComposio, setBusyComposio] = useState(false);
  const [busyTreg, setBusyTreg] = useState(false);
  const [workosInfo, setWorkosInfo] = useState<{
    configured: boolean;
    loginUrl: string | null;
    orgCount: number;
    note: string;
  } | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    void getWorkosAuthStatus({})
      .then((res) => setWorkosInfo(res))
      .catch(() => {});
  }, [getWorkosAuthStatus]);

  useEffect(() => {
    const ws = activeDetail?.workspace;
    if (!ws) return;
    setTitle(ws.title);
    setDdl(ws.ddl);
    setOriginalSql(ws.originalSql);
    setRewriteSql(ws.rewriteSql);
    setImportUrl(ws.watchedUrl ?? "");
  }, [activeDetail?.workspace?._id, activeDetail?.workspace?.updatedAt]);

  // Live sub-5ms local preview while editing, synced to Convex on save
  const liveAnalysis: AnalysisResult = useMemo(
    () => analyzeRewrite(ddl, originalSql, rewriteSql),
    [ddl, originalSql, rewriteSql],
  );

  const convexSiteUrl = useMemo(() => {
    const raw = (import.meta.env.VITE_CONVEX_URL as string | undefined) ?? "";
    return raw.replace(".convex.cloud", ".convex.site");
  }, []);

  async function ensureWorkspaceId(): Promise<Id<"workspaces">> {
    if (activeDetail?.workspace?._id) {
      return activeDetail.workspace._id;
    }
    const saved = await saveAndVerify({
      slug: activeSlug,
      title: title.trim() || activeSlug,
      ddl,
      originalSql,
      rewriteSql,
      watchedUrl: importUrl.trim() || undefined,
      source: "manual",
    });
    return saved.workspaceId;
  }

  async function handleSaveAndSync(nextRewrite?: string) {
    setBusySave(true);
    setStatusNote(null);
    const rw = nextRewrite ?? rewriteSql;
    try {
      Sentry.addBreadcrumb({
        category: "nullwitness.verify",
        message: `Synced workspace ${activeSlug}`,
        level: "info",
      });
      await saveAndVerify({
        slug: activeSlug,
        title: title.trim() || activeSlug,
        ddl,
        originalSql,
        rewriteSql: rw,
        watchedUrl: importUrl.trim() || undefined,
        source: nextRewrite ? "mastra" : "manual",
      });
      setStatusNote("Saved to Convex and synced live.");
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "Failed to save workspace.");
    } finally {
      setBusySave(false);
    }
  }

  async function handleRunMastraRepair() {
    setBusyRepair(true);
    setStatusNote(null);
    try {
      const wsId = await ensureWorkspaceId();
      await runRepair({ workspaceId: wsId });
      setStatusNote("Mastra workflow synthesized and machine-verified guarded rewrites.");
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "Mastra repair failed.");
    } finally {
      setBusyRepair(false);
    }
  }

  async function handleFirecrawlImport() {
    if (!importUrl.trim()) return;
    setBusyImport(true);
    setStatusNote(null);
    try {
      const wsId = await ensureWorkspaceId();
      const res = await importFromUrl({ workspaceId: wsId, url: importUrl.trim() });
      setStatusNote(res.note);
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "Firecrawl import failed.");
    } finally {
      setBusyImport(false);
    }
  }

  async function handleGitCafeImport() {
    const target = importUrl.trim() || "https://git.cafe/theo/t3code/llms.txt";
    setImportUrl(target);
    setBusyGitCafe(true);
    setStatusNote(null);
    try {
      const wsId = await ensureWorkspaceId();
      const res = await importFromGitCafe({ workspaceId: wsId, url: target });
      setStatusNote(res.note);
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "Git Cafe import failed.");
    } finally {
      setBusyGitCafe(false);
    }
  }

  async function handleAnchorImport() {
    if (!importUrl.trim()) return;
    setBusyAnchor(true);
    setStatusNote(null);
    try {
      const wsId = await ensureWorkspaceId();
      Sentry.addBreadcrumb({
        category: "nullwitness.anchorbrowser",
        message: `Rendering SQL URL in Anchor Browser for ${activeSlug}`,
        level: "info",
      });
      const res = await renderWithAnchor({ workspaceId: wsId, url: importUrl.trim() });
      setStatusNote(res.note);
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "Anchor Browser render failed.");
    } finally {
      setBusyAnchor(false);
    }
  }

  async function handleEmitPhotonTrace() {
    setBusyPhoton(true);
    setStatusNote(null);
    try {
      const saved = await saveAndVerify({
        slug: activeSlug,
        title: title.trim() || activeSlug,
        ddl,
        originalSql,
        rewriteSql,
        watchedUrl: importUrl.trim() || undefined,
        source: "manual",
      });
      Sentry.addBreadcrumb({
        category: "nullwitness.photon",
        message: `Streaming OTLP trace to Photon Insights for ${activeSlug}`,
        level: "info",
      });
      const res = await emitPhotonTrace({ workspaceId: saved.workspaceId, trigger: "manual" });
      setStatusNote(res.note);
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "Photon trace sync failed.");
    } finally {
      setBusyPhoton(false);
    }
  }

  async function handleDaytonaVerify() {
    setBusySandbox(true);
    setStatusNote(null);
    try {
      const saved = await saveAndVerify({
        slug: activeSlug,
        title: title.trim() || activeSlug,
        ddl,
        originalSql,
        rewriteSql,
        watchedUrl: importUrl.trim() || undefined,
        source: "manual",
      });
      Sentry.addBreadcrumb({
        category: "nullwitness.daytona",
        message: `Executing witness in Daytona sandbox for ${activeSlug}`,
        level: "info",
      });
      const res = await verifyInSandbox({ workspaceId: saved.workspaceId });
      setStatusNote(res.note);
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "Daytona sandbox run failed.");
    } finally {
      setBusySandbox(false);
    }
  }

  async function handleAssemblyAiBrief() {
    setBusyAudio(true);
    setStatusNote(null);
    try {
      const wsId = await ensureWorkspaceId();
      const res = await generateAudioBrief({ workspaceId: wsId });
      setStatusNote(res.note);
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "AssemblyAI narration failed.");
    } finally {
      setBusyAudio(false);
    }
  }

  async function handleSupermemoryAction(mode: "remember" | "recall") {
    setBusyMemory(true);
    setStatusNote(null);
    try {
      const wsId = await ensureWorkspaceId();
      const res =
        mode === "remember"
          ? await rememberWorkspace({ workspaceId: wsId })
          : await recallSimilar({ workspaceId: wsId });
      setStatusNote(res.note);
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "Supermemory sync failed.");
    } finally {
      setBusyMemory(false);
    }
  }

  async function handleComposioTools() {
    setBusyComposio(true);
    setStatusNote(null);
    try {
      const wsId = await ensureWorkspaceId();
      const res = await prepareRemediationTools({ workspaceId: wsId });
      setStatusNote(res.note);
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "Composio tool schema fetch failed.");
    } finally {
      setBusyComposio(false);
    }
  }

  async function handleTregCitations() {
    setBusyTreg(true);
    setStatusNote(null);
    try {
      const wsId = await ensureWorkspaceId();
      const res = await citeSqlDocs({ workspaceId: wsId });
      setStatusNote(res.note);
    } catch (err) {
      Sentry.captureException(err);
      setStatusNote(err instanceof Error ? err.message : "Treg SQL docs lookup failed.");
    } finally {
      setBusyTreg(false);
    }
  }

  function handleNewWorkspace() {
    const slug = `custom-${Date.now().toString(36)}`;
    setActiveSlug(slug);
    setTitle("New SQL Rewrite Check");
    setDdl("CREATE TABLE t (\n  id INT NOT NULL,\n  val INT\n);");
    setOriginalSql("SELECT id FROM t WHERE val IS DISTINCT FROM 1;");
    setRewriteSql("SELECT id FROM t WHERE val != 1;");
    setImportUrl("");
    setStatusNote("Created new draft workspace. Click Save & Sync to persist on Convex.");
  }

  const displayedRepairs: RepairCandidate[] = useMemo(() => {
    if (activeDetail?.repairs && activeDetail.repairs.length > 0) {
      return activeDetail.repairs.map((r) => ({
        title: r.title,
        strategy: r.strategy,
        rewrittenSql: r.rewrittenSql,
        guardAdded: r.guardAdded,
        explanation: r.explanation,
        verifiedEquivalent: r.verifiedEquivalent,
        checkedInstances: r.checkedInstances,
      }));
    }
    if (liveAnalysis.status === "counterexample") {
      return proposeGuardedRewrites(ddl, originalSql, rewriteSql);
    }
    return [];
  }, [activeDetail?.repairs, liveAnalysis.status, ddl, originalSql, rewriteSql]);

  const latestAudio = activeDetail?.audioBriefs?.[0];
  const latestMemory = activeDetail?.memoryRuns?.[0];
  const latestRecall = activeDetail?.memoryRuns?.find((m) => m.action === "recall");
  const latestComposio = activeDetail?.composioRuns?.[0];
  const latestTreg = activeDetail?.tregRuns?.[0];

  let tregCitations: TregCitation[] = [];
  if (latestTreg?.citationsJson) {
    try {
      tregCitations = JSON.parse(latestTreg.citationsJson) as TregCitation[];
    } catch {
      tregCitations = [];
    }
  }

  let recallMatches: SupermemoryMatch[] = [];
  if (latestRecall?.matchesJson) {
    try {
      recallMatches = JSON.parse(latestRecall.matchesJson) as SupermemoryMatch[];
    } catch {
      recallMatches = [];
    }
  }

  let composioTools: ComposioToolSummary[] = [];
  if (latestComposio?.schemaSummaryJson) {
    try {
      composioTools = JSON.parse(latestComposio.schemaSummaryJson) as ComposioToolSummary[];
    } catch {
      composioTools = [];
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">3V</div>
          <div>
            <h1>NullWitness</h1>
            <p>Live SQL Three-Valued Logic Counterexample Workbench</p>
          </div>
        </div>
        <div className="partner-strip">
          <span className="pill pill-ok">Convex + RateLimiter</span>
          <span className="pill pill-ok">Daytona</span>
          <span className="pill pill-ok">Photon</span>
          <span className="pill pill-ok">Firecrawl</span>
          <span className="pill pill-accent">Mastra</span>
          <span className="pill pill-accent">AssemblyAI</span>
          <span className="pill pill-accent">Supermemory</span>
          <span className="pill pill-accent">Composio</span>
          <span className="pill pill-accent">Treg</span>
          <span className="pill">Git Cafe</span>
          <span className="pill">Revyl</span>
          <span className="pill">Sentry {sentryConfigured ? "Active" : "Wired"}</span>
          {workosSession ? (
            <button
              type="button"
              className="btn"
              style={{ padding: "4px 10px", fontSize: 12 }}
              onClick={() => {
                window.localStorage.removeItem("nullwitness_workos_token");
                setWorkosToken("");
              }}
            >
              WorkOS: {workosSession.email} (Sign out)
            </button>
          ) : (
            <a
              className="btn"
              style={{ padding: "4px 10px", fontSize: 12, textDecoration: "none" }}
              href={
                workosInfo?.loginUrl ??
                `${convexSiteUrl || "https://dapper-avocet-906.convex.site"}/api/workos/login`
              }
              title="Optional WorkOS AuthKit sign-in — workbench works without signing in"
            >
              <LogIn size={13} /> WorkOS AuthKit
            </a>
          )}
        </div>
      </header>

      <div className="layout">
        <aside className="sidebar">
          <div>
            <div className="section-label">Shared Convex Workspaces</div>
            <div style={{ position: "relative", marginBottom: 8 }}>
              <input
                className="input"
                placeholder="Search workspaces..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {(["all", "counterexample", "equivalent_bounded"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  className="btn"
                  style={{
                    padding: "4px 8px",
                    fontSize: 11,
                    borderColor: statusFilter === st ? "var(--accent)" : undefined,
                  }}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === "all" ? "All" : st === "counterexample" ? "Broken" : "Sound"}
                </button>
              ))}
              <button
                type="button"
                className="btn btn-primary"
                style={{ padding: "4px 9px", fontSize: 11, marginLeft: "auto" }}
                onClick={handleNewWorkspace}
              >
                <Plus size={13} /> New
              </button>
            </div>
          </div>

          <div className="ws-list">
            {(workspaces ?? []).map((ws) => (
              <button
                key={ws._id}
                type="button"
                className={`ws-item ${ws.slug === activeSlug ? "active" : ""}`}
                onClick={() => {
                  setActiveSlug(ws.slug);
                  setStatusNote(null);
                }}
              >
                <div className="ws-item-top">
                  <span className="ws-item-title">{ws.title}</span>
                  <span
                    className={`dot ${
                      ws.status === "counterexample"
                        ? "dot-danger"
                        : ws.status === "equivalent_bounded"
                          ? "dot-ok"
                          : "dot-warn"
                    }`}
                  />
                </div>
                <div className="ws-item-meta">
                  {ws.category} · {ws.checkedInstances} tables checked
                </div>
              </button>
            ))}
            {workspaces === undefined && (
              <div className="empty-note">Loading realtime workspaces from Convex...</div>
            )}
          </div>
        </aside>

        <main className="main">
          <div className="toolbar">
            <div className="toolbar-left">
              <input
                className="input title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-label="Workspace title"
              />
              <span className="pill">{activeSlug}</span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleSaveAndSync()}
                disabled={busySave}
              >
                <RefreshCw size={14} /> {busySave ? "Syncing..." : "Save & Sync on Convex"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleDaytonaVerify()}
                disabled={busySandbox || liveAnalysis.status === "parse_error"}
              >
                <Box size={14} /> {busySandbox ? "Running in Daytona..." : "Verify in Daytona Sandbox"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleRunMastraRepair()}
                disabled={busyRepair || liveAnalysis.status !== "counterexample"}
              >
                <Sparkles size={14} /> {busyRepair ? "Running Mastra..." : "Synthesize Guard (Mastra)"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleAssemblyAiBrief()}
                disabled={busyAudio || liveAnalysis.status === "parse_error"}
              >
                <Volume2 size={14} /> {busyAudio ? "Narrating..." : "Narrate Brief (AssemblyAI)"}
              </button>
            </div>
          </div>

          {statusNote && (
            <div className="pill pill-accent" style={{ alignSelf: "flex-start" }}>
              {statusNote}
            </div>
          )}

          {/* Live Verdict Banner */}
          <section
            className={`verdict-banner ${
              liveAnalysis.status === "counterexample"
                ? "verdict-danger"
                : liveAnalysis.status === "equivalent_bounded"
                  ? "verdict-ok"
                  : "verdict-warn"
            }`}
          >
            <div>
              <h2 className="verdict-heading">
                {liveAnalysis.status === "counterexample" && (
                  <>
                    <ShieldAlert size={18} style={{ verticalAlign: "-3px", marginRight: 8 }} />
                    Counterexample Found: {liveAnalysis.witness?.violatedRule}
                  </>
                )}
                {liveAnalysis.status === "equivalent_bounded" && (
                  <>
                    <CheckCircle2 size={18} style={{ verticalAlign: "-3px", marginRight: 8 }} />
                    Equivalent Across {liveAnalysis.checkedInstances} Bounded 3VL Database Instances
                  </>
                )}
                {liveAnalysis.status === "parse_error" && (
                  <>
                    <AlertTriangle size={18} style={{ verticalAlign: "-3px", marginRight: 8 }} />
                    SQL Parse Error
                  </>
                )}
              </h2>
              <p className="verdict-sub">
                {liveAnalysis.status === "counterexample" && liveAnalysis.witness?.diffSummary}
                {liveAnalysis.status === "equivalent_bounded" &&
                  "No divergent concrete witness table found under Kleene three-valued logic for current DDL constraints."}
                {liveAnalysis.status === "parse_error" && liveAnalysis.error}
              </p>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span className="pill">{liveAnalysis.checkedInstances} instances</span>
              <span className="pill">{liveAnalysis.elapsedMs} ms</span>
            </div>
          </section>

          {/* 3-Pane SQL + DDL Editors */}
          <section className="editors-grid">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">
                  <Database size={15} /> Schema DDL (NOT NULL & CHECK)
                </h3>
              </div>
              <textarea
                className="textarea"
                rows={8}
                value={ddl}
                onChange={(e) => setDdl(e.target.value)}
                spellCheck={false}
              />
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Original Query (Spec)</h3>
              </div>
              <textarea
                className="textarea"
                rows={8}
                value={originalSql}
                onChange={(e) => setOriginalSql(e.target.value)}
                spellCheck={false}
              />
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Candidate Rewrite</h3>
              </div>
              <textarea
                className="textarea"
                rows={8}
                value={rewriteSql}
                onChange={(e) => setRewriteSql(e.target.value)}
                spellCheck={false}
              />
            </div>
          </section>

          {/* Concrete Witness & Diff OR Constraint Sensitivity */}
          {liveAnalysis.witness && (
            <section className="two-col">
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">
                    <Search size={15} /> Minimal Counterexample Database
                  </h3>
                  <span className="pill pill-warn">Exact witness rows</span>
                </div>
                <div className="table-grid">
                  {Object.entries(liveAnalysis.witness.tables).map(([tableName, rows]) => {
                    const schema = liveAnalysis.inferredTables.find((t) => t.name === tableName);
                    const cols = schema
                      ? schema.columns.map((c) => c.name)
                      : rows[0]
                        ? Object.keys(rows[0])
                        : ["id"];
                    return (
                      <ResultMiniTable
                        key={tableName}
                        title={tableName}
                        cols={cols}
                        rows={rows}
                      />
                    );
                  })}
                </div>
                <ul className="trace-list">
                  {liveAnalysis.witness.threeValuedTrace.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>

              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Output Divergence on Witness</h3>
                  <span className="pill pill-danger">Mismatch</span>
                </div>
                <div className="table-grid">
                  <ResultMiniTable
                    title="Original Output"
                    cols={liveAnalysis.witness.originalCols}
                    rows={liveAnalysis.witness.originalRows}
                  />
                  <ResultMiniTable
                    title="Rewrite Output"
                    cols={liveAnalysis.witness.rewriteCols}
                    rows={liveAnalysis.witness.rewriteRows}
                  />
                </div>
              </div>
            </section>
          )}

          {liveAnalysis.status === "equivalent_bounded" && liveAnalysis.sensitivities.length > 0 && (
            <section className="card">
              <div className="card-header">
                <h3 className="card-title">
                  <AlertTriangle size={15} color="#fbbf24" /> Schema Constraint Sensitivity
                </h3>
                <span className="pill pill-warn">Fragile under migration</span>
              </div>
              <ul className="trace-list">
                {liveAnalysis.sensitivities.map((s, idx) => (
                  <li key={idx}>{s.exampleSummary}</li>
                ))}
              </ul>
            </section>
          )}

          {/* Daytona Live SQL Sandbox Execution */}
          <section className="card">
            <div className="card-header">
              <h3 className="card-title">
                <Box size={15} /> Daytona Live SQL Sandbox Execution
              </h3>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span className="pill pill-ok">@daytona/sdk ephemeral sandbox</span>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  onClick={() => void handleDaytonaVerify()}
                  disabled={busySandbox || liveAnalysis.status === "parse_error"}
                >
                  <Box size={13} /> {busySandbox ? "Executing..." : "Run Witness in SQLite"}
                </button>
              </div>
            </div>
            {(() => {
              const latest = activeDetail?.sandboxRuns?.[0];
              if (!latest) {
                return (
                  <div className="empty-note">
                    Click "Verify in Daytona Sandbox" to spin up a network-isolated ephemeral Daytona container, load the exact witness DDL and NULL rows into real SQLite, and compare actual returned rows side-by-side next to the 3VL verdict.
                  </div>
                );
              }
              let origCols: string[] = [];
              let origRows: Row[] = [];
              let rewCols: string[] = [];
              let rewRows: Row[] = [];
              try {
                origCols = JSON.parse(latest.originalColsJson) as string[];
                origRows = JSON.parse(latest.originalRowsJson) as Row[];
                rewCols = JSON.parse(latest.rewriteColsJson) as string[];
                rewRows = JSON.parse(latest.rewriteRowsJson) as Row[];
              } catch {
                // Keep empty arrays if JSON was malformed
              }
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <span
                      className={`pill ${
                        latest.status === "diverged"
                          ? "pill-danger"
                          : latest.status === "matched"
                            ? "pill-ok"
                            : "pill-warn"
                      }`}
                    >
                      {latest.status === "diverged"
                        ? "Confirmed divergence in real SQLite"
                        : latest.status === "matched"
                          ? "Confirmed identical rows in real SQLite"
                          : latest.status}
                    </span>
                    <span className="pill">{latest.engineVersion}</span>
                    {latest.region && <span className="pill">region: {latest.region}</span>}
                    {latest.sandboxId && (
                      <span className="pill">sandbox: {latest.sandboxId.slice(0, 12)}</span>
                    )}
                    <span className="pill">{latest.elapsedMs} ms</span>
                    {latest.matched3vl && (
                      <span className="pill pill-ok">Agrees with 3VL engine</span>
                    )}
                  </div>
                  {latest.note && (
                    <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)" }}>{latest.note}</p>
                  )}
                  {(latest.status === "diverged" || latest.status === "matched") && (
                    <div className="table-grid">
                      <ResultMiniTable
                        title="Original Query (Daytona SQLite)"
                        cols={origCols}
                        rows={origRows}
                      />
                      <ResultMiniTable
                        title="Rewrite Query (Daytona SQLite)"
                        cols={rewCols}
                        rows={rewRows}
                      />
                    </div>
                  )}
                  <details>
                    <summary style={{ cursor: "pointer", fontSize: 12, color: "var(--muted)" }}>
                      Executed witness DDL and INSERT statements
                    </summary>
                    <pre className="code-block" style={{ marginTop: 8 }}>
                      {latest.seedSql}
                    </pre>
                  </details>
                </div>
              );
            })()}
          </section>

          {/* Voice (AssemblyAI), Memory (Supermemory), & Remediation (Composio + WorkOS) */}
          <section className="two-col">
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <div className="card-header">
                  <h3 className="card-title">
                    <Volume2 size={15} /> AssemblyAI Spoken Diagnostic Brief
                  </h3>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="pill pill-accent">assemblyai-tts-1-1</span>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: "4px 10px", fontSize: 12 }}
                      onClick={() => void handleAssemblyAiBrief()}
                      disabled={busyAudio}
                    >
                      <Volume2 size={13} /> {busyAudio ? "Synthesizing..." : "Generate Audio"}
                    </button>
                  </div>
                </div>
                {latestAudio?.audioUrl ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <span className="pill pill-ok">{latestAudio.model}</span>
                      <span className="pill">{(latestAudio.durationMs / 1000).toFixed(1)}s WAV</span>
                      <span className="pill">Convex Storage</span>
                    </div>
                    <audio controls src={latestAudio.audioUrl} style={{ width: "100%", height: 36 }} />
                    <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
                      {latestAudio.script}
                    </p>
                  </div>
                ) : (
                  <div className="empty-note">
                    Synthesize a spoken explanation of this 3VL counterexample and verified SQL guard via AssemblyAI TTS-1.1, persisted in Convex File Storage.
                  </div>
                )}
              </div>

              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                <div className="card-header">
                  <h3 className="card-title">
                    <Brain size={15} /> Supermemory 3VL Pattern Recall
                  </h3>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: "4px 9px", fontSize: 12 }}
                      onClick={() => void handleSupermemoryAction("remember")}
                      disabled={busyMemory}
                    >
                      Save Pattern
                    </button>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: "4px 9px", fontSize: 12 }}
                      onClick={() => void handleSupermemoryAction("recall")}
                      disabled={busyMemory}
                    >
                      {busyMemory ? "Syncing..." : "Recall Similar"}
                    </button>
                  </div>
                </div>
                {latestMemory && (
                  <p style={{ margin: "0 0 8px", fontSize: 12, color: "var(--muted)" }}>
                    {latestMemory.note}
                  </p>
                )}
                {recallMatches.length > 0 ? (
                  <ul className="trace-list">
                    {recallMatches.map((m, idx) => (
                      <li key={idx}>
                        <strong>sim {m.similarity.toFixed(2)}</strong>
                        {m.slug ? ` (${m.slug})` : ""}: {m.snippet}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty-note">
                    Index verified NULL failure modes into Supermemory and recall past guarded SQL fixes across workspaces.
                  </div>
                )}
              </div>
            </div>

            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <div className="card-header">
                  <h3 className="card-title">
                    <Wrench size={15} /> Composio GitHub Remediation Schema
                  </h3>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="pill pill-accent">@composio/core</span>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: "4px 10px", fontSize: 12 }}
                      onClick={() => void handleComposioTools()}
                      disabled={busyComposio}
                    >
                      <Wrench size={13} /> {busyComposio ? "Loading..." : "Prepare PR Guard"}
                    </button>
                  </div>
                </div>
                {latestComposio ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {composioTools.map((t) => (
                        <span className="pill pill-ok" key={t.slug}>
                          {t.slug} ({t.paramCount} params)
                        </span>
                      ))}
                      <span className="pill">{latestComposio.elapsedMs} ms</span>
                    </div>
                    <details open>
                      <summary style={{ cursor: "pointer", fontSize: 12, color: "var(--muted)" }}>
                        Schema-validated PR audit comment payload
                      </summary>
                      <pre className="code-block" style={{ marginTop: 6, maxHeight: 180 }}>
                        {latestComposio.draftComment}
                      </pre>
                    </details>
                  </div>
                ) : (
                  <div className="empty-note">
                    Query live GitHub PR/Issue tool schemas from Composio and build a ready-to-post audit comment containing the minimal NULL counterexample and Mastra guard.
                  </div>
                )}
              </div>

              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                <div className="card-header" style={{ marginBottom: 6 }}>
                  <h3 className="card-title">
                    <LogIn size={15} /> WorkOS AuthKit Team Identity
                  </h3>
                  <span className={`pill ${workosInfo?.configured ? "pill-ok" : "pill-warn"}`}>
                    {workosInfo?.configured
                      ? `Live (${workosInfo.orgCount} org)`
                      : "Checking WorkOS..."}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
                  {workosSession
                    ? `Authenticated via WorkOS AuthKit as ${workosSession.email}.`
                    : "Public workbench runs with zero sign-in friction. Sign in with WorkOS AuthKit anytime for enterprise SSO session attribution."}
                </p>
              </div>

              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                <div className="card-header" style={{ marginBottom: 6 }}>
                  <h3 className="card-title">
                    <Search size={15} /> Treg Routed SQL Docs Citations
                  </h3>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="pill pill-accent">treg.web.search</span>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: "4px 10px", fontSize: 12 }}
                      onClick={() => void handleTregCitations()}
                      disabled={busyTreg}
                    >
                      <Search size={13} /> {busyTreg ? "Searching..." : "Cite SQL Docs"}
                    </button>
                  </div>
                </div>
                {latestTreg && (
                  <p style={{ margin: "0 0 6px", fontSize: 12, color: "var(--muted)" }}>
                    {latestTreg.note}
                  </p>
                )}
                {tregCitations.length > 0 ? (
                  <ul className="trace-list">
                    {tregCitations.map((c, idx) => (
                      <li key={idx}>
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: "var(--accent)", textDecoration: "none", fontWeight: 600 }}
                        >
                          {c.title}
                        </a>
                        {c.snippet ? ` — ${c.snippet}` : ""}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty-note">
                    Query Treg&apos;s smart-routed tool catalog (<code>treg.web.search</code>) to fetch live PostgreSQL / SQLite documentation citations for this 3VL rule.
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Mastra Guarded Repairs + Firecrawl / Git Cafe / Anchor Browser Importer */}
          <section className="two-col">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">
                  <Sparkles size={15} /> Mastra Guarded Repair Candidates
                </h3>
                <span className="pill pill-accent">@mastra/core workflow</span>
              </div>
              {displayedRepairs.length === 0 ? (
                <div className="empty-note">
                  No repair needed: current rewrite already matches the original query across all tested 3VL instances.
                </div>
              ) : (
                displayedRepairs.map((cand, idx) => (
                  <div className="repair-card" key={idx}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <strong style={{ fontSize: 13 }}>{cand.title}</strong>
                      <span className={`pill ${cand.verifiedEquivalent ? "pill-ok" : "pill-warn"}`}>
                        {cand.verifiedEquivalent
                          ? `Verified (${cand.checkedInstances} instances)`
                          : "Needs manual review"}
                      </span>
                    </div>
                    <p style={{ margin: "6px 0", fontSize: 12.5, color: "var(--muted)" }}>
                      {cand.explanation}
                    </p>
                    <pre className="repair-code">{cand.rewrittenSql}</pre>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: "5px 10px", fontSize: 12 }}
                      onClick={() => {
                        setRewriteSql(cand.rewrittenSql);
                        void handleSaveAndSync(cand.rewrittenSql);
                      }}
                    >
                      Apply & Sync Rewrite
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <div className="card-header">
                  <h3 className="card-title">
                    <Flame size={15} /> Import SQL via Firecrawl, Git Cafe, or Anchor Browser
                  </h3>
                  <span className="pill pill-warn">Cron re-checked every 6h</span>
                </div>
                <p style={{ margin: "0 0 8px", fontSize: 12.5, color: "var(--muted)" }}>
                  Scrape SQL docs live with <code>@mendable/firecrawl-js</code>, pull native Markdown or PR{" "}
                  <code>diffs.md</code> from <code>git.cafe</code>, or render JS pages via <code>anchorbrowser</code>.
                </p>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: "3px 8px", fontSize: 11 }}
                    onClick={() =>
                      setImportUrl(
                        "https://raw.githubusercontent.com/zuhalsicim/nullwitness/main/README.md",
                      )
                    }
                  >
                    Sample Firecrawl URL
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: "3px 8px", fontSize: 11 }}
                    onClick={() => setImportUrl("https://git.cafe/theo/t3code/llms.txt")}
                  >
                    Sample Git Cafe URL
                  </button>
                </div>
                <div className="inline-form">
                  <input
                    className="input"
                    placeholder="https://raw.githubusercontent.com/... or https://git.cafe/..."
                    value={importUrl}
                    onChange={(e) => setImportUrl(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void handleFirecrawlImport()}
                    disabled={busyImport || busyAnchor || busyGitCafe || !importUrl.trim()}
                  >
                    <Globe size={14} /> {busyImport ? "Scraping..." : "Firecrawl"}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void handleGitCafeImport()}
                    disabled={busyGitCafe || busyImport || busyAnchor}
                  >
                    <GitBranch size={14} /> {busyGitCafe ? "Fetching..." : "Git Cafe"}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void handleAnchorImport()}
                    disabled={busyAnchor || busyImport || busyGitCafe || !importUrl.trim()}
                  >
                    <Anchor size={14} /> {busyAnchor ? "Rendering..." : "Anchor Browser"}
                  </button>
                </div>
                {activeDetail?.watchRuns && activeDetail.watchRuns.length > 0 && (
                  <ul className="trace-list" style={{ marginTop: 10 }}>
                    {activeDetail.watchRuns.map((run) => (
                      <li key={run._id}>
                        <strong>{run.provider}</strong> ({run.status}): {run.note}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                <div className="card-header" style={{ marginBottom: 8 }}>
                  <h3 className="card-title">
                    <Activity size={15} /> Photon Insights & Messaging Webhook
                  </h3>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="pill pill-ok">@photon-ai/api</span>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: "4px 10px", fontSize: 12 }}
                      onClick={() => void handleEmitPhotonTrace()}
                      disabled={busyPhoton}
                    >
                      <Activity size={13} /> {busyPhoton ? "Streaming..." : "Emit Photon Trace"}
                    </button>
                  </div>
                </div>
                {(() => {
                  const latestPhoton = activeDetail?.photonRuns?.[0];
                  if (!latestPhoton) {
                    return (
                      <div className="empty-note" style={{ marginBottom: 10 }}>
                        Streams GenAI OpenTelemetry traces for Mastra repairs and Daytona runs to Photon Insights and exposes{" "}
                        <code>POST /api/photon</code> for incoming SQL checks over Photon channels.
                      </div>
                    );
                  }
                  return (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                        <span
                          className={`pill ${
                            latestPhoton.status === "ingested" ? "pill-ok" : "pill-warn"
                          }`}
                        >
                          {latestPhoton.status === "ingested"
                            ? `Photon Insights HTTP ${latestPhoton.httpStatus}`
                            : latestPhoton.status}
                        </span>
                        <span className="pill">trace: {latestPhoton.traceId.slice(0, 12)}</span>
                        <span className="pill">trigger: {latestPhoton.trigger}</span>
                        <span className="pill">{latestPhoton.elapsedMs} ms</span>
                      </div>
                      {latestPhoton.note && (
                        <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
                          {latestPhoton.note}
                        </p>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                <div className="card-header" style={{ marginBottom: 4 }}>
                  <h3 className="card-title">
                    <Terminal size={15} /> Convex HTTP CI & Photon Webhooks
                  </h3>
                  <span className="pill">POST /api/verify · /api/photon</span>
                </div>
                <pre className="code-block">
{`curl -X POST ${convexSiteUrl || "https://<deployment>.convex.site"}/api/verify \\
  -H "Content-Type: application/json" \\
  -d '{"ddl":"CREATE TABLE blocked (id INT);","originalSql":"SELECT id FROM orders WHERE NOT EXISTS (SELECT 1 FROM blocked b WHERE b.id = orders.customer_id)","rewriteSql":"SELECT id FROM orders WHERE customer_id NOT IN (SELECT id FROM blocked)"}'`}
                </pre>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

function LocalFallbackWorkbench({ sentryConfigured }: { sentryConfigured: boolean }) {
  const [activeIdx, setActiveIdx] = useState(0);
  const preset = SQL_PRESETS[activeIdx];
  const [ddl, setDdl] = useState(preset.ddl);
  const [originalSql, setOriginalSql] = useState(preset.originalSql);
  const [rewriteSql, setRewriteSql] = useState(preset.rewriteSql);

  const analysis = useMemo(
    () => analyzeRewrite(ddl, originalSql, rewriteSql),
    [ddl, originalSql, rewriteSql],
  );
  const repairs = useMemo(
    () =>
      analysis.status === "counterexample"
        ? proposeGuardedRewrites(ddl, originalSql, rewriteSql)
        : [],
    [analysis.status, ddl, originalSql, rewriteSql],
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">3V</div>
          <div>
            <h1>NullWitness</h1>
            <p>Live SQL Three-Valued Logic Counterexample Workbench</p>
          </div>
        </div>
        <div className="partner-strip">
          <span className="pill pill-warn">Local Preview (set VITE_CONVEX_URL)</span>
          <span className="pill">Sentry {sentryConfigured ? "Active" : "Wired"}</span>
        </div>
      </header>
      <div className="layout">
        <aside className="sidebar">
          <div className="section-label">Built-In Presets</div>
          <div className="ws-list">
            {SQL_PRESETS.map((p, idx) => (
              <button
                key={p.slug}
                type="button"
                className={`ws-item ${idx === activeIdx ? "active" : ""}`}
                onClick={() => {
                  setActiveIdx(idx);
                  setDdl(p.ddl);
                  setOriginalSql(p.originalSql);
                  setRewriteSql(p.rewriteSql);
                }}
              >
                <div className="ws-item-title">{p.title}</div>
                <div className="ws-item-meta">{p.category}</div>
              </button>
            ))}
          </div>
        </aside>
        <main className="main">
          <section
            className={`verdict-banner ${
              analysis.status === "counterexample" ? "verdict-danger" : "verdict-ok"
            }`}
          >
            <div>
              <h2 className="verdict-heading">
                {analysis.status === "counterexample"
                  ? `Counterexample Found: ${analysis.witness?.violatedRule}`
                  : `Equivalent Across ${analysis.checkedInstances} Bounded Instances`}
              </h2>
              <p className="verdict-sub">{analysis.witness?.diffSummary ?? analysis.error}</p>
            </div>
            <span className="pill">{analysis.elapsedMs} ms</span>
          </section>
          <section className="editors-grid">
            <div className="card">
              <h3 className="card-title">Schema DDL</h3>
              <textarea className="textarea" rows={7} value={ddl} onChange={(e) => setDdl(e.target.value)} />
            </div>
            <div className="card">
              <h3 className="card-title">Original Query</h3>
              <textarea className="textarea" rows={7} value={originalSql} onChange={(e) => setOriginalSql(e.target.value)} />
            </div>
            <div className="card">
              <h3 className="card-title">Candidate Rewrite</h3>
              <textarea className="textarea" rows={7} value={rewriteSql} onChange={(e) => setRewriteSql(e.target.value)} />
            </div>
          </section>
          {repairs.length > 0 && (
            <section className="card">
              <h3 className="card-title">Verified Guarded Rewrites</h3>
              {repairs.map((r, i) => (
                <pre className="repair-code" key={i}>{r.rewrittenSql}</pre>
              ))}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App({ convexConfigured, sentryConfigured }: AppProps) {
  if (convexConfigured) {
    return <ConvexConnectedWorkbench sentryConfigured={sentryConfigured} />;
  }
  return <LocalFallbackWorkbench sentryConfigured={sentryConfigured} />;
}
