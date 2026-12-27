import type { DatabaseInstance, Row, Scalar, TableSchema } from "./sql3vl";

export interface DaytonaSqlPayload {
  ddl: string;
  inserts: string[];
  originalSql: string;
  rewriteSql: string;
}

export interface DaytonaParsedResult {
  ok: boolean;
  sqliteVersion: string;
  pythonVersion: string;
  originalCols: string[];
  originalRows: Row[];
  rewriteCols: string[];
  rewriteRows: Row[];
  diverged: boolean;
  error?: string;
}

export function quoteSqlIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

export function formatSqlLiteral(val: Scalar): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "NULL";
  if (typeof val === "boolean") return val ? "1" : "0";
  return `'${String(val).replace(/'/g, "''")}'`;
}

function buildFallbackTables(inferredTables: TableSchema[]): DatabaseInstance {
  const tables: DatabaseInstance = {};
  for (const t of inferredTables) {
    const row1: Row = {};
    const row2: Row = {};
    for (const c of t.columns) {
      row1[c.name] = 1;
      row2[c.name] = c.notNull ? 2 : null;
    }
    tables[t.name] = [row1, row2];
  }
  return tables;
}

export function buildSeedInserts(
  tables: DatabaseInstance | undefined,
  inferredTables: TableSchema[],
): string[] {
  const source = tables && Object.keys(tables).length > 0 ? tables : buildFallbackTables(inferredTables);
  const inserts: string[] = [];

  for (const [tableName, rows] of Object.entries(source)) {
    const schema = inferredTables.find((t) => t.name.toLowerCase() === tableName.toLowerCase());
    for (const row of rows) {
      const cols = schema ? schema.columns.map((c) => c.name) : Object.keys(row);
      if (cols.length === 0) continue;
      const colList = cols.map(quoteSqlIdent).join(", ");
      const valList = cols.map((c) => formatSqlLiteral(row[c] ?? null)).join(", ");
      inserts.push(`INSERT INTO ${quoteSqlIdent(tableName)} (${colList}) VALUES (${valList});`);
    }
  }
  return inserts;
}

export function buildFallbackDdl(inferredTables: TableSchema[]): string {
  return inferredTables
    .map((t) => {
      const cols = t.columns
        .map((c) => `  ${quoteSqlIdent(c.name)} ${c.type || "INT"}${c.notNull ? " NOT NULL" : ""}`)
        .join(",\n");
      return `CREATE TABLE ${quoteSqlIdent(t.name)} (\n${cols}\n);`;
    })
    .join("\n\n");
}

function toBase64Utf8(text: string): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(text, "utf8").toString("base64");
  }
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function buildDaytonaPythonScript(payload: DaytonaSqlPayload): string {
  const encoded = toBase64Utf8(JSON.stringify(payload));
  return [
    "import base64, json, platform, re, sqlite3",
    `PAYLOAD = json.loads(base64.b64decode(${JSON.stringify(encoded)}).decode("utf-8"))`,
    "def adapt_sqlite(sql):",
    "    if sqlite3.sqlite_version_info < (3, 39, 0):",
    '        sql = re.sub(r"\\bIS\\s+NOT\\s+DISTINCT\\s+FROM\\b", "IS", sql, flags=re.IGNORECASE)',
    '        sql = re.sub(r"\\bIS\\s+DISTINCT\\s+FROM\\b", "IS NOT", sql, flags=re.IGNORECASE)',
    "    return sql",
    "def run_query(conn, sql):",
    "    cur = conn.execute(adapt_sqlite(sql))",
    '    cols = [d[0] for d in (cur.description or [])]',
    "    raw_rows = cur.fetchall()",
    "    rows = [{cols[i]: row[i] for i in range(len(cols))} for row in raw_rows]",
    "    return cols, rows, raw_rows",
    "def multiset_key(rows):",
    "    return sorted(json.dumps(list(r), sort_keys=True) for r in rows)",
    "out = {",
    '    "ok": False,',
    '    "sqliteVersion": sqlite3.sqlite_version,',
    '    "pythonVersion": platform.python_version(),',
    '    "originalCols": [],',
    '    "originalRows": [],',
    '    "rewriteCols": [],',
    '    "rewriteRows": [],',
    '    "diverged": False,',
    "}",
    "try:",
    '    conn = sqlite3.connect(":memory:")',
    '    if PAYLOAD.get("ddl", "").strip():',
    '        conn.executescript(PAYLOAD["ddl"])',
    '    for stmt in PAYLOAD.get("inserts", []):',
    "        conn.execute(stmt)",
    '    o_cols, o_rows, o_raw = run_query(conn, PAYLOAD["originalSql"])',
    '    r_cols, r_rows, r_raw = run_query(conn, PAYLOAD["rewriteSql"])',
    '    out["ok"] = True',
    '    out["originalCols"] = o_cols',
    '    out["originalRows"] = o_rows',
    '    out["rewriteCols"] = r_cols',
    '    out["rewriteRows"] = r_rows',
    '    out["diverged"] = multiset_key(o_raw) != multiset_key(r_raw)',
    "except Exception as exc:",
    '    out["error"] = f"{type(exc).__name__}: {exc}"',
    'print("NULLWITNESS_JSON:" + json.dumps(out))',
  ].join("\n");
}

export function parseDaytonaSandboxOutput(stdout: string): DaytonaParsedResult {
  const lines = stdout.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const idx = lines[i].indexOf("NULLWITNESS_JSON:");
    if (idx !== -1) {
      const jsonPart = lines[i].slice(idx + "NULLWITNESS_JSON:".length).trim();
      const parsed = JSON.parse(jsonPart) as DaytonaParsedResult;
      return {
        ok: Boolean(parsed.ok),
        sqliteVersion: String(parsed.sqliteVersion ?? "unknown"),
        pythonVersion: String(parsed.pythonVersion ?? "unknown"),
        originalCols: Array.isArray(parsed.originalCols) ? parsed.originalCols : [],
        originalRows: Array.isArray(parsed.originalRows) ? parsed.originalRows : [],
        rewriteCols: Array.isArray(parsed.rewriteCols) ? parsed.rewriteCols : [],
        rewriteRows: Array.isArray(parsed.rewriteRows) ? parsed.rewriteRows : [],
        diverged: Boolean(parsed.diverged),
        error: parsed.error ? String(parsed.error) : undefined,
      };
    }
  }
  throw new Error(
    `Sandbox did not return structured SQL output. Raw output: ${stdout.trim().slice(0, 240) || "(empty)"}`,
  );
}
