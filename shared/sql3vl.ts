export type Scalar = number | string | boolean | null;
export type TriBool = true | false | null; // null represents SQL UNKNOWN
export type Row = Record<string, Scalar>;
export type DatabaseInstance = Record<string, Row[]>;

export interface ColumnDef {
  name: string;
  type: string;
  notNull: boolean;
}

export interface TableSchema {
  name: string;
  columns: ColumnDef[];
}

export interface SchemaMap {
  tables: Record<string, TableSchema>;
}

export interface WitnessResult {
  tables: DatabaseInstance;
  originalRows: Row[];
  rewriteRows: Row[];
  originalCols: string[];
  rewriteCols: string[];
  diffSummary: string;
  violatedRule: string;
  threeValuedTrace: string[];
}

export interface ConstraintSensitivity {
  table: string;
  column: string;
  breaksIfNullable: boolean;
  exampleSummary: string;
}

export interface AnalysisResult {
  status: "counterexample" | "equivalent_bounded" | "parse_error";
  error?: string;
  checkedInstances: number;
  elapsedMs: number;
  inferredTables: TableSchema[];
  witness?: WitnessResult;
  sensitivities: ConstraintSensitivity[];
}

export interface RepairCandidate {
  title: string;
  strategy: string;
  rewrittenSql: string;
  guardAdded: string;
  explanation: string;
  verifiedEquivalent: boolean;
  checkedInstances: number;
}

// ============================================================================
// 1. Kleene 3-Valued Logic Primitives
// ============================================================================

export function tNot(v: TriBool): TriBool {
  if (v === null) return null;
  return !v;
}

export function tAnd(a: TriBool, b: TriBool): TriBool {
  if (a === false || b === false) return false;
  if (a === true && b === true) return true;
  return null;
}

export function tOr(a: TriBool, b: TriBool): TriBool {
  if (a === true || b === true) return true;
  if (a === false && b === false) return false;
  return null;
}

function cmpValues(op: string, a: Scalar, b: Scalar): TriBool {
  if (op === "IS DISTINCT FROM") return a !== b;
  if (op === "IS NOT DISTINCT FROM") return a === b;
  if (a === null || b === null) return null;
  switch (op) {
    case "=":
      return a === b;
    case "!=":
    case "<>":
      return a !== b;
    case "<":
      return a < b;
    case "<=":
      return a <= b;
    case ">":
      return a > b;
    case ">=":
      return a >= b;
    default:
      return null;
  }
}

// ============================================================================
// 2. DDL Schema Parser (CREATE TABLE + NOT NULL + CHECK (col IS NOT NULL))
// ============================================================================

export function parseSchema(ddl: string): SchemaMap {
  const tables: Record<string, TableSchema> = {};
  const cleaned = ddl
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ");

  const createRe =
    /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:["`[\w]+\.)?["`[]?([a-zA-Z_][\w$]*)["`\]]?\s*\(/gi;

  let m: RegExpExecArray | null;
  while ((m = createRe.exec(cleaned)) !== null) {
    const tableName = m[1].toLowerCase();
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (i < cleaned.length && depth > 0) {
      const ch = cleaned[i];
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      i++;
    }
    const body = cleaned.slice(start, i - 1);
    const items = splitTopLevelCommas(body);
    const colMap = new Map<string, ColumnDef>();
    const checkNotNullCols = new Set<string>();

    for (const rawItem of items) {
      const item = rawItem.trim();
      if (!item) continue;

      if (/^(?:CONSTRAINT\s+\S+\s+)?CHECK\s*\(/i.test(item)) {
        const inner = extractOuterParens(item);
        for (const col of extractNotNullChecks(inner)) {
          checkNotNullCols.add(col);
        }
        continue;
      }

      if (/^(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\s*\(/i.test(item)) {
        const inner = extractOuterParens(item);
        for (const col of inner.split(",")) {
          const cname = stripIdent(col.trim()).toLowerCase();
          if (cname) checkNotNullCols.add(cname);
        }
        continue;
      }

      if (/^(?:CONSTRAINT|FOREIGN\s+KEY|UNIQUE|INDEX|KEY)\b/i.test(item)) {
        continue;
      }

      const colMatch = /^["`[]?([a-zA-Z_][\w$]*)["`\]]?\s+([a-zA-Z0-9_().,\s]+?)(?:\s+(?:NOT\s+NULL|NULL|PRIMARY\s+KEY|UNIQUE|DEFAULT|REFERENCES|CHECK)\b|$)/i.exec(
        item,
      );
      if (colMatch) {
        const colName = colMatch[1].toLowerCase();
        const colType = colMatch[2].trim().split(/\s+/)[0].toUpperCase();
        const hasNotNull = /\bNOT\s+NULL\b/i.test(item) || /\bPRIMARY\s+KEY\b/i.test(item);
        const inlineCheck = /\bCHECK\s*\(([\s\S]+)\)/i.exec(item);
        let checkForcesNotNull = false;
        if (inlineCheck) {
          if (extractNotNullChecks(inlineCheck[1]).includes(colName)) {
            checkForcesNotNull = true;
          }
        }
        colMap.set(colName, {
          name: colName,
          type: colType || "INT",
          notNull: hasNotNull || checkForcesNotNull,
        });
      }
    }

    for (const cname of checkNotNullCols) {
      const existing = colMap.get(cname);
      if (existing) existing.notNull = true;
    }

    tables[tableName] = {
      name: tableName,
      columns: Array.from(colMap.values()),
    };
  }

  return { tables };
}

function stripIdent(s: string): string {
  return s.replace(/^["`[]|["`\]]$/g, "").trim();
}

function splitTopLevelCommas(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inSingle = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && text[i - 1] !== "\\") inSingle = !inSingle;
    else if (!inSingle) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      else if (ch === "," && depth === 0) {
        parts.push(text.slice(start, i));
        start = i + 1;
      }
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function extractOuterParens(text: string): string {
  const first = text.indexOf("(");
  const last = text.lastIndexOf(")");
  if (first === -1 || last <= first) return "";
  return text.slice(first + 1, last);
}

function extractNotNullChecks(expr: string): string[] {
  // Only treat top-level conjunctive CHECKs (no top-level OR) as proving NOT NULL
  if (/\bOR\b/i.test(expr)) return [];
  const cols: string[] = [];
  const re = /["`[]?([a-zA-Z_][\w$]*)["`\]]?\s+IS\s+NOT\s+NULL\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(expr)) !== null) {
    cols.push(m[1].toLowerCase());
  }
  return cols;
}

// ============================================================================
// 3. SQL Lexer & Recursive-Descent Parser
// ============================================================================

type TokenType = "kw" | "ident" | "num" | "str" | "op" | "punct" | "eof";
interface Token {
  type: TokenType;
  value: string;
}

const KEYWORDS = new Set([
  "SELECT",
  "DISTINCT",
  "FROM",
  "AS",
  "JOIN",
  "INNER",
  "LEFT",
  "RIGHT",
  "OUTER",
  "CROSS",
  "ON",
  "WHERE",
  "GROUP",
  "BY",
  "HAVING",
  "AND",
  "OR",
  "NOT",
  "IS",
  "NULL",
  "TRUE",
  "FALSE",
  "IN",
  "EXISTS",
  "UNION",
  "ALL",
  "INTERSECT",
  "EXCEPT",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "COALESCE",
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "ORDER",
  "ASC",
  "DESC",
  "LIMIT",
]);

function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && sql[i + 1] === "*") {
      i += 2;
      while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === "'") {
      let s = "";
      i++;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          s += "'";
          i += 2;
        } else if (sql[i] === "'") {
          i++;
          break;
        } else {
          s += sql[i++];
        }
      }
      tokens.push({ type: "str", value: s });
      continue;
    }
    if (ch === '"' || ch === "`") {
      const q = ch;
      let s = "";
      i++;
      while (i < sql.length && sql[i] !== q) s += sql[i++];
      i++;
      tokens.push({ type: "ident", value: s.toLowerCase() });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let n = "";
      while (i < sql.length && /[0-9.]/.test(sql[i])) n += sql[i++];
      tokens.push({ type: "num", value: n });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let w = "";
      while (i < sql.length && /[a-zA-Z0-9_$]/.test(sql[i])) w += sql[i++];
      const up = w.toUpperCase();
      if (KEYWORDS.has(up)) tokens.push({ type: "kw", value: up });
      else tokens.push({ type: "ident", value: w.toLowerCase() });
      continue;
    }
    const two = sql.slice(i, i + 2);
    if (two === "!=" || two === "<>" || two === "<=" || two === ">=") {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }
    if ("=<>+-*/".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if ("(),.;".includes(ch)) {
      tokens.push({ type: "punct", value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character '${ch}' near '${sql.slice(i, i + 12)}'`);
  }
  tokens.push({ type: "eof", value: "" });
  return tokens;
}

export type Expr =
  | { kind: "lit"; value: Scalar }
  | { kind: "col"; table?: string; name: string }
  | { kind: "star"; table?: string }
  | { kind: "not"; expr: Expr }
  | { kind: "bin"; op: string; left: Expr; right: Expr }
  | { kind: "is_null"; expr: Expr; negated: boolean }
  | { kind: "in_list"; expr: Expr; negated: boolean; items: Expr[] }
  | { kind: "in_sub"; expr: Expr; negated: boolean; subquery: QueryNode }
  | { kind: "exists"; negated: boolean; subquery: QueryNode }
  | { kind: "agg"; fn: string; distinct: boolean; arg: Expr }
  | { kind: "coalesce"; args: Expr[] }
  | { kind: "case"; branches: { when: Expr; then: Expr }[]; elseExpr?: Expr }
  | { kind: "subquery"; subquery: QueryNode };

export interface SelectItem {
  expr: Expr;
  alias?: string;
}

export interface TableRef {
  table: string;
  alias: string;
}

export interface JoinClause {
  joinType: "INNER" | "LEFT" | "RIGHT" | "CROSS";
  ref: TableRef;
  on?: Expr;
}

export interface SelectQuery {
  kind: "select";
  distinct: boolean;
  items: SelectItem[];
  from?: TableRef;
  joins: JoinClause[];
  where?: Expr;
  groupBy: Expr[];
  having?: Expr;
}

export interface SetOpQuery {
  kind: "setop";
  op: "UNION" | "UNION ALL" | "INTERSECT" | "EXCEPT";
  left: QueryNode;
  right: QueryNode;
}

export type QueryNode = SelectQuery | SetOpQuery;

class Parser {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private next(): Token {
    return this.tokens[this.pos++];
  }

  private matchKw(kw: string): boolean {
    if (this.peek().type === "kw" && this.peek().value === kw) {
      this.next();
      return true;
    }
    return false;
  }

  private matchPunct(p: string): boolean {
    if (this.peek().type === "punct" && this.peek().value === p) {
      this.next();
      return true;
    }
    return false;
  }

  private expectPunct(p: string): void {
    const t = this.next();
    if (t.type !== "punct" || t.value !== p) {
      throw new Error(`Expected '${p}' but found '${t.value || "EOF"}'`);
    }
  }

  private expectIdent(): string {
    const t = this.next();
    if (t.type === "ident" || t.type === "kw") return t.value.toLowerCase();
    throw new Error(`Expected identifier but found '${t.value || "EOF"}'`);
  }

  parseQuery(): QueryNode {
    let left: QueryNode = this.parseSelect();
    while (true) {
      if (this.matchKw("UNION")) {
        const all = this.matchKw("ALL");
        const right = this.parseSelect();
        left = { kind: "setop", op: all ? "UNION ALL" : "UNION", left, right };
      } else if (this.matchKw("INTERSECT")) {
        const right = this.parseSelect();
        left = { kind: "setop", op: "INTERSECT", left, right };
      } else if (this.matchKw("EXCEPT")) {
        const right = this.parseSelect();
        left = { kind: "setop", op: "EXCEPT", left, right };
      } else {
        break;
      }
    }
    this.matchPunct(";");
    return left;
  }

  private parseSelect(): SelectQuery {
    if (this.matchPunct("(")) {
      const inner = this.parseQuery();
      this.expectPunct(")");
      if (inner.kind === "select") return inner;
      throw new Error("Parenthesized set operations are not supported as inner SELECT");
    }
    if (!this.matchKw("SELECT")) {
      throw new Error(`Expected SELECT, got '${this.peek().value}'`);
    }
    const distinct = this.matchKw("DISTINCT");
    const items: SelectItem[] = [];
    do {
      const expr = this.parseExpr();
      let alias: string | undefined;
      if (this.matchKw("AS")) {
        alias = this.expectIdent();
      } else if (
        this.peek().type === "ident" &&
        !["FROM", "WHERE", "GROUP", "HAVING", "UNION", "INTERSECT", "EXCEPT"].includes(
          this.peek().value.toUpperCase(),
        )
      ) {
        alias = this.next().value.toLowerCase();
      }
      items.push({ expr, alias });
    } while (this.matchPunct(","));

    let from: TableRef | undefined;
    const joins: JoinClause[] = [];

    if (this.matchKw("FROM")) {
      from = this.parseTableRef();
      while (true) {
        if (this.matchPunct(",")) {
          joins.push({ joinType: "CROSS", ref: this.parseTableRef() });
          continue;
        }
        let joinType: JoinClause["joinType"] | null = null;
        if (this.matchKw("INNER")) {
          if (!this.matchKw("JOIN")) throw new Error("Expected JOIN after INNER");
          joinType = "INNER";
        } else if (this.matchKw("LEFT")) {
          this.matchKw("OUTER");
          if (!this.matchKw("JOIN")) throw new Error("Expected JOIN after LEFT");
          joinType = "LEFT";
        } else if (this.matchKw("RIGHT")) {
          this.matchKw("OUTER");
          if (!this.matchKw("JOIN")) throw new Error("Expected JOIN after RIGHT");
          joinType = "RIGHT";
        } else if (this.matchKw("CROSS")) {
          if (!this.matchKw("JOIN")) throw new Error("Expected JOIN after CROSS");
          joinType = "CROSS";
        } else if (this.matchKw("JOIN")) {
          joinType = "INNER";
        }
        if (!joinType) break;
        const ref = this.parseTableRef();
        let on: Expr | undefined;
        if (this.matchKw("ON")) {
          on = this.parseExpr();
        }
        joins.push({ joinType, ref, on });
      }
    }

    let where: Expr | undefined;
    if (this.matchKw("WHERE")) {
      where = this.parseExpr();
    }

    const groupBy: Expr[] = [];
    if (this.matchKw("GROUP")) {
      if (!this.matchKw("BY")) throw new Error("Expected BY after GROUP");
      do {
        groupBy.push(this.parseExpr());
      } while (this.matchPunct(","));
    }

    let having: Expr | undefined;
    if (this.matchKw("HAVING")) {
      having = this.parseExpr();
    }

    // Consume optional ORDER BY / LIMIT gracefully
    if (this.matchKw("ORDER")) {
      this.matchKw("BY");
      do {
        this.parseExpr();
        this.matchKw("ASC") || this.matchKw("DESC");
      } while (this.matchPunct(","));
    }
    if (this.matchKw("LIMIT")) {
      this.next();
    }

    return { kind: "select", distinct, items, from, joins, where, groupBy, having };
  }

  private parseTableRef(): TableRef {
    const table = this.expectIdent();
    let alias = table;
    if (this.matchKw("AS")) {
      alias = this.expectIdent();
    } else if (this.peek().type === "ident") {
      alias = this.next().value.toLowerCase();
    }
    return { table, alias };
  }

  private parseExpr(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.matchKw("OR")) {
      left = { kind: "bin", op: "OR", left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseNot();
    while (this.matchKw("AND")) {
      left = { kind: "bin", op: "AND", left, right: this.parseNot() };
    }
    return left;
  }

  private parseNot(): Expr {
    if (this.matchKw("NOT")) {
      if (this.matchKw("EXISTS")) {
        this.expectPunct("(");
        const subquery = this.parseQuery();
        this.expectPunct(")");
        return { kind: "exists", negated: true, subquery };
      }
      return { kind: "not", expr: this.parseNot() };
    }
    if (this.matchKw("EXISTS")) {
      this.expectPunct("(");
      const subquery = this.parseQuery();
      this.expectPunct(")");
      return { kind: "exists", negated: false, subquery };
    }
    return this.parseComparison();
  }

  private parseComparison(): Expr {
    let left = this.parseAdd();
    const t = this.peek();

    if (t.type === "kw" && t.value === "IS") {
      this.next();
      const neg = this.matchKw("NOT");
      if (this.matchKw("NULL")) {
        return { kind: "is_null", expr: left, negated: neg };
      }
      if (this.matchKw("DISTINCT")) {
        if (!this.matchKw("FROM")) throw new Error("Expected FROM after DISTINCT");
        const right = this.parseAdd();
        return {
          kind: "bin",
          op: neg ? "IS NOT DISTINCT FROM" : "IS DISTINCT FROM",
          left,
          right,
        };
      }
      throw new Error(`Unsupported IS predicate near '${this.peek().value}'`);
    }

    const negIn =
      t.type === "kw" &&
      t.value === "NOT" &&
      this.peek(1).type === "kw" &&
      this.peek(1).value === "IN";
    if (negIn || (t.type === "kw" && t.value === "IN")) {
      if (negIn) this.next();
      this.next(); // consume IN
      this.expectPunct("(");
      if (this.peek().type === "kw" && this.peek().value === "SELECT") {
        const subquery = this.parseQuery();
        this.expectPunct(")");
        return { kind: "in_sub", expr: left, negated: negIn, subquery };
      }
      const items: Expr[] = [];
      do {
        items.push(this.parseExpr());
      } while (this.matchPunct(","));
      this.expectPunct(")");
      return { kind: "in_list", expr: left, negated: negIn, items };
    }

    if (t.type === "op" && ["=", "!=", "<>", "<", "<=", ">", ">="].includes(t.value)) {
      const op = this.next().value;
      const right = this.parseAdd();
      left = { kind: "bin", op, left, right };
    }

    return left;
  }

  private parseAdd(): Expr {
    let left = this.parseMul();
    while (this.peek().type === "op" && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.next().value;
      left = { kind: "bin", op, left, right: this.parseMul() };
    }
    return left;
  }

  private parseMul(): Expr {
    let left = this.parsePrimary();
    while (this.peek().type === "op" && (this.peek().value === "*" || this.peek().value === "/")) {
      const op = this.next().value;
      left = { kind: "bin", op, left, right: this.parsePrimary() };
    }
    return left;
  }

  private parsePrimary(): Expr {
    const t = this.peek();

    if (t.type === "op" && t.value === "*") {
      this.next();
      return { kind: "star" };
    }
    if (t.type === "num") {
      this.next();
      return { kind: "lit", value: Number(t.value) };
    }
    if (t.type === "str") {
      this.next();
      return { kind: "lit", value: t.value };
    }
    if (t.type === "kw" && t.value === "NULL") {
      this.next();
      return { kind: "lit", value: null };
    }
    if (t.type === "kw" && t.value === "TRUE") {
      this.next();
      return { kind: "lit", value: true };
    }
    if (t.type === "kw" && t.value === "FALSE") {
      this.next();
      return { kind: "lit", value: false };
    }
    if (t.type === "kw" && t.value === "COALESCE") {
      this.next();
      this.expectPunct("(");
      const args: Expr[] = [];
      do {
        args.push(this.parseExpr());
      } while (this.matchPunct(","));
      this.expectPunct(")");
      return { kind: "coalesce", args };
    }
    if (t.type === "kw" && ["COUNT", "SUM", "AVG", "MIN", "MAX"].includes(t.value)) {
      const fn = this.next().value;
      this.expectPunct("(");
      const distinct = this.matchKw("DISTINCT");
      const arg = this.parseExpr();
      this.expectPunct(")");
      return { kind: "agg", fn, distinct, arg };
    }
    if (t.type === "kw" && t.value === "CASE") {
      this.next();
      const branches: { when: Expr; then: Expr }[] = [];
      while (this.matchKw("WHEN")) {
        const when = this.parseExpr();
        if (!this.matchKw("THEN")) throw new Error("Expected THEN in CASE");
        const then = this.parseExpr();
        branches.push({ when, then });
      }
      let elseExpr: Expr | undefined;
      if (this.matchKw("ELSE")) elseExpr = this.parseExpr();
      if (!this.matchKw("END")) throw new Error("Expected END for CASE");
      return { kind: "case", branches, elseExpr };
    }
    if (this.matchPunct("(")) {
      if (this.peek().type === "kw" && this.peek().value === "SELECT") {
        const subquery = this.parseQuery();
        this.expectPunct(")");
        return { kind: "subquery", subquery };
      }
      const expr = this.parseExpr();
      this.expectPunct(")");
      return expr;
    }
    if (t.type === "op" && t.value === "-") {
      this.next();
      const inner = this.parsePrimary();
      if (inner.kind === "lit" && typeof inner.value === "number") {
        return { kind: "lit", value: -inner.value };
      }
      return { kind: "bin", op: "-", left: { kind: "lit", value: 0 }, right: inner };
    }
    if (t.type === "ident") {
      const first = this.next().value;
      if (this.matchPunct(".")) {
        if (this.peek().type === "op" && this.peek().value === "*") {
          this.next();
          return { kind: "star", table: first };
        }
        const col = this.expectIdent();
        return { kind: "col", table: first, name: col };
      }
      return { kind: "col", name: first };
    }
    throw new Error(`Unexpected token '${t.value || "EOF"}' while parsing expression`);
  }
}

export function parseQuery(sql: string): QueryNode {
  const tokens = tokenize(sql.trim());
  const parser = new Parser(tokens);
  return parser.parseQuery();
}

// ============================================================================
// 4. Exact 3-Valued Logic Query Evaluator
// ============================================================================

interface EvalScope {
  tables: Record<string, Row>; // alias -> row
  outer?: EvalScope;
}

function lookupCol(scope: EvalScope, table: string | undefined, name: string): Scalar {
  if (table) {
    if (scope.tables[table] && name in scope.tables[table]) {
      return scope.tables[table][name];
    }
    if (scope.outer) return lookupCol(scope.outer, table, name);
    return null;
  }
  for (const row of Object.values(scope.tables)) {
    if (name in row) return row[name];
  }
  if (scope.outer) return lookupCol(scope.outer, undefined, name);
  return null;
}

function hasAgg(expr: Expr): boolean {
  switch (expr.kind) {
    case "agg":
      return true;
    case "not":
    case "is_null":
      return hasAgg(expr.expr);
    case "bin":
      return hasAgg(expr.left) || hasAgg(expr.right);
    case "coalesce":
      return expr.args.some(hasAgg);
    case "case":
      return (
        expr.branches.some((b) => hasAgg(b.when) || hasAgg(b.then)) ||
        (expr.elseExpr ? hasAgg(expr.elseExpr) : false)
      );
    default:
      return false;
  }
}

function evalExpr(expr: Expr, scope: EvalScope, db: DatabaseInstance, group?: EvalScope[]): Scalar {
  switch (expr.kind) {
    case "lit":
      return expr.value;
    case "col":
      return lookupCol(scope, expr.table, expr.name);
    case "star":
      return 1;
    case "not":
      return tNot(toTriBool(evalExpr(expr.expr, scope, db, group)));
    case "is_null": {
      const val = evalExpr(expr.expr, scope, db, group);
      return expr.negated ? val !== null : val === null;
    }
    case "bin": {
      if (expr.op === "AND") {
        const l = toTriBool(evalExpr(expr.left, scope, db, group));
        const r = toTriBool(evalExpr(expr.right, scope, db, group));
        return tAnd(l, r);
      }
      if (expr.op === "OR") {
        const l = toTriBool(evalExpr(expr.left, scope, db, group));
        const r = toTriBool(evalExpr(expr.right, scope, db, group));
        return tOr(l, r);
      }
      const l = evalExpr(expr.left, scope, db, group);
      const r = evalExpr(expr.right, scope, db, group);
      if (["+", "-", "*", "/"].includes(expr.op)) {
        if (typeof l !== "number" || typeof r !== "number") return null;
        if (expr.op === "+") return l + r;
        if (expr.op === "-") return l - r;
        if (expr.op === "*") return l * r;
        return r === 0 ? null : l / r;
      }
      return cmpValues(expr.op, l, r);
    }
    case "in_list": {
      const lv = evalExpr(expr.expr, scope, db, group);
      let acc: TriBool = false;
      for (const item of expr.items) {
        const rv = evalExpr(item, scope, db, group);
        acc = tOr(acc, cmpValues("=", lv, rv));
      }
      return expr.negated ? tNot(acc) : acc;
    }
    case "in_sub": {
      const lv = evalExpr(expr.expr, scope, db, group);
      const sub = evalQuery(expr.subquery, db, scope);
      let acc: TriBool = false;
      const col = sub.cols[0];
      for (const row of sub.rows) {
        const rv = col !== undefined ? row[col] : null;
        acc = tOr(acc, cmpValues("=", lv, rv));
      }
      return expr.negated ? tNot(acc) : acc;
    }
    case "exists": {
      const sub = evalQuery(expr.subquery, db, scope);
      const found = sub.rows.length > 0;
      return expr.negated ? !found : found;
    }
    case "coalesce": {
      for (const a of expr.args) {
        const v = evalExpr(a, scope, db, group);
        if (v !== null) return v;
      }
      return null;
    }
    case "case": {
      for (const b of expr.branches) {
        if (evalExpr(b.when, scope, db, group) === true) {
          return evalExpr(b.then, scope, db, group);
        }
      }
      return expr.elseExpr ? evalExpr(expr.elseExpr, scope, db, group) : null;
    }
    case "subquery": {
      const sub = evalQuery(expr.subquery, db, scope);
      if (sub.rows.length === 0 || sub.cols.length === 0) return null;
      return sub.rows[0][sub.cols[0]];
    }
    case "agg": {
      const rows = group ?? [scope];
      if (expr.fn === "COUNT" && expr.arg.kind === "star") {
        return rows.length;
      }
      let vals = rows
        .map((s) => evalExpr(expr.arg, s, db))
        .filter((v): v is Exclude<Scalar, null> => v !== null);
      if (expr.distinct) {
        vals = Array.from(new Set(vals));
      }
      if (expr.fn === "COUNT") return vals.length;
      if (vals.length === 0) return null;
      const nums = vals.filter((v): v is number => typeof v === "number");
      if (expr.fn === "SUM") return nums.reduce((a, b) => a + b, 0);
      if (expr.fn === "AVG") return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
      if (expr.fn === "MIN") return vals.reduce((a, b) => (a < b ? a : b));
      if (expr.fn === "MAX") return vals.reduce((a, b) => (a > b ? a : b));
      return null;
    }
  }
}

function toTriBool(v: Scalar): TriBool {
  if (v === true) return true;
  if (v === false) return false;
  if (v === null) return null;
  return Boolean(v);
}

function nullRowFor(tableName: string, db: DatabaseInstance, colsHint?: string[]): Row {
  const sample = db[tableName]?.[0];
  const r: Row = {};
  if (sample) {
    for (const k of Object.keys(sample)) r[k] = null;
  } else if (colsHint) {
    for (const k of colsHint) r[k] = null;
  }
  return r;
}

export function evalQuery(
  node: QueryNode,
  db: DatabaseInstance,
  outer?: EvalScope,
): { cols: string[]; rows: Row[] } {
  if (node.kind === "setop") {
    const l = evalQuery(node.left, db, outer);
    const r = evalQuery(node.right, db, outer);
    const cols = l.cols;
    const normR = r.rows.map((row) => {
      const mapped: Row = {};
      cols.forEach((c, idx) => {
        mapped[c] = row[r.cols[idx]] ?? null;
      });
      return mapped;
    });
    if (node.op === "UNION ALL") {
      return { cols, rows: [...l.rows, ...normR] };
    }
    const keyOf = (row: Row) => JSON.stringify(cols.map((c) => row[c] ?? null));
    if (node.op === "UNION") {
      const seen = new Set<string>();
      const out: Row[] = [];
      for (const row of [...l.rows, ...normR]) {
        const k = keyOf(row);
        if (!seen.has(k)) {
          seen.add(k);
          out.push(row);
        }
      }
      return { cols, rows: out };
    }
    const rSet = new Set(normR.map(keyOf));
    const seen = new Set<string>();
    const out: Row[] = [];
    for (const row of l.rows) {
      const k = keyOf(row);
      const keep = node.op === "INTERSECT" ? rSet.has(k) : !rSet.has(k);
      if (keep && !seen.has(k)) {
        seen.add(k);
        out.push(row);
      }
    }
    return { cols, rows: out };
  }

  // Build FROM + JOINs
  let scopes: EvalScope[] = [];
  if (!node.from) {
    scopes = [{ tables: {}, outer }];
  } else {
    const baseRows = db[node.from.table] ?? [];
    scopes = baseRows.map((row) => ({
      tables: { [node.from!.alias]: row },
      outer,
    }));

    for (const j of node.joins) {
      const rightRows = db[j.ref.table] ?? [];
      const nextScopes: EvalScope[] = [];
      if (j.joinType === "CROSS") {
        for (const ls of scopes) {
          for (const rr of rightRows) {
            nextScopes.push({ tables: { ...ls.tables, [j.ref.alias]: rr }, outer });
          }
        }
      } else if (j.joinType === "INNER") {
        for (const ls of scopes) {
          for (const rr of rightRows) {
            const combined: EvalScope = { tables: { ...ls.tables, [j.ref.alias]: rr }, outer };
            if (!j.on || evalExpr(j.on, combined, db) === true) {
              nextScopes.push(combined);
            }
          }
        }
      } else if (j.joinType === "LEFT") {
        for (const ls of scopes) {
          let matched = false;
          for (const rr of rightRows) {
            const combined: EvalScope = { tables: { ...ls.tables, [j.ref.alias]: rr }, outer };
            if (!j.on || evalExpr(j.on, combined, db) === true) {
              nextScopes.push(combined);
              matched = true;
            }
          }
          if (!matched) {
            nextScopes.push({
              tables: { ...ls.tables, [j.ref.alias]: nullRowFor(j.ref.table, db) },
              outer,
            });
          }
        }
      } else if (j.joinType === "RIGHT") {
        for (const rr of rightRows) {
          let matched = false;
          for (const ls of scopes) {
            const combined: EvalScope = { tables: { ...ls.tables, [j.ref.alias]: rr }, outer };
            if (!j.on || evalExpr(j.on, combined, db) === true) {
              nextScopes.push(combined);
              matched = true;
            }
          }
          if (!matched) {
            const leftNulls: Record<string, Row> = {};
            if (node.from) leftNulls[node.from.alias] = nullRowFor(node.from.table, db);
            nextScopes.push({ tables: { ...leftNulls, [j.ref.alias]: rr }, outer });
          }
        }
      }
      scopes = nextScopes;
    }
  }

  // WHERE (strict 3VL: only TRUE survives, FALSE and UNKNOWN are dropped)
  if (node.where) {
    scopes = scopes.filter((s) => evalExpr(node.where!, s, db) === true);
  }

  // GROUP BY & Aggregates
  const isAggQuery =
    node.groupBy.length > 0 || node.items.some((it) => hasAgg(it.expr)) || Boolean(node.having);

  const outputCols: string[] = [];
  const rawRows: Row[] = [];

  const projectRow = (repScope: EvalScope, grp?: EvalScope[]): Row => {
    const out: Row = {};
    let idx = 0;
    for (const item of node.items) {
      if (item.expr.kind === "star") {
        const sources = item.expr.table
          ? [repScope.tables[item.expr.table] ?? {}]
          : Object.values(repScope.tables);
        for (const src of sources) {
          for (const [k, v] of Object.entries(src)) {
            const colName = k in out ? `${k}_${idx++}` : k;
            out[colName] = v;
            if (rawRows.length === 0) outputCols.push(colName);
          }
        }
      } else {
        const defaultName =
          item.alias ??
          (item.expr.kind === "col"
            ? item.expr.name
            : item.expr.kind === "agg"
              ? `${item.expr.fn.toLowerCase()}_${idx}`
              : `col_${idx}`);
        out[defaultName] = evalExpr(item.expr, repScope, db, grp);
        if (rawRows.length === 0) outputCols.push(defaultName);
        idx++;
      }
    }
    return out;
  };

  if (isAggQuery) {
    const groups = new Map<string, EvalScope[]>();
    if (node.groupBy.length === 0) {
      groups.set("__all__", scopes);
    } else {
      for (const s of scopes) {
        const key = JSON.stringify(node.groupBy.map((g) => evalExpr(g, s, db)));
        const bucket = groups.get(key);
        if (bucket) bucket.push(s);
        else groups.set(key, [s]);
      }
    }
    for (const grp of groups.values()) {
      const rep: EvalScope = grp[0] ?? { tables: {}, outer };
      if (node.having && evalExpr(node.having, rep, db, grp) !== true) continue;
      rawRows.push(projectRow(rep, grp));
    }
  } else {
    for (const s of scopes) {
      rawRows.push(projectRow(s));
    }
  }

  // Ensure outputCols is populated even when 0 rows returned
  if (outputCols.length === 0) {
    node.items.forEach((item, idx) => {
      if (item.expr.kind === "col") outputCols.push(item.alias ?? item.expr.name);
      else if (item.expr.kind === "agg") outputCols.push(item.alias ?? `${item.expr.fn.toLowerCase()}_${idx}`);
      else if (item.expr.kind === "star" && node.from && db[node.from.table]?.[0]) {
        outputCols.push(...Object.keys(db[node.from.table][0]));
      } else {
        outputCols.push(item.alias ?? `col_${idx}`);
      }
    });
  }

  if (node.distinct) {
    const seen = new Set<string>();
    const deduped: Row[] = [];
    for (const r of rawRows) {
      const k = JSON.stringify(outputCols.map((c) => r[c] ?? null));
      if (!seen.has(k)) {
        seen.add(k);
        deduped.push(r);
      }
    }
    return { cols: outputCols, rows: deduped };
  }

  return { cols: outputCols, rows: rawRows };
}

// ============================================================================
// 5. Schema Inference + Bounded Finite Witness Search
// ============================================================================

function collectRefs(
  node: QueryNode,
  tablesCols: Map<string, Set<string>>,
  literals: Set<Scalar>,
  outerAliases?: Map<string, string>,
): void {
  if (node.kind === "setop") {
    collectRefs(node.left, tablesCols, literals, outerAliases);
    collectRefs(node.right, tablesCols, literals, outerAliases);
    return;
  }
  const aliasToTable = new Map<string, string>(outerAliases ?? []);
  const localTables: string[] = [];
  if (node.from) {
    aliasToTable.set(node.from.alias, node.from.table);
    localTables.push(node.from.table);
    if (!tablesCols.has(node.from.table)) tablesCols.set(node.from.table, new Set());
  }
  for (const j of node.joins) {
    aliasToTable.set(j.ref.alias, j.ref.table);
    localTables.push(j.ref.table);
    if (!tablesCols.has(j.ref.table)) tablesCols.set(j.ref.table, new Set());
  }

  const visitExpr = (e?: Expr): void => {
    if (!e) return;
    switch (e.kind) {
      case "lit":
        if (e.value !== null && typeof e.value !== "boolean") literals.add(e.value);
        break;
      case "col": {
        const tbl = e.table ? aliasToTable.get(e.table) ?? e.table : localTables[0];
        if (tbl) {
          if (!tablesCols.has(tbl)) tablesCols.set(tbl, new Set());
          tablesCols.get(tbl)!.add(e.name);
        }
        break;
      }
      case "not":
      case "is_null":
        visitExpr(e.expr);
        break;
      case "bin":
        visitExpr(e.left);
        visitExpr(e.right);
        break;
      case "in_list":
        visitExpr(e.expr);
        e.items.forEach(visitExpr);
        break;
      case "in_sub":
        visitExpr(e.expr);
        collectRefs(e.subquery, tablesCols, literals, aliasToTable);
        break;
      case "exists":
      case "subquery":
        collectRefs(e.subquery, tablesCols, literals, aliasToTable);
        break;
      case "agg":
        visitExpr(e.arg);
        break;
      case "coalesce":
        e.args.forEach(visitExpr);
        break;
      case "case":
        e.branches.forEach((b) => {
          visitExpr(b.when);
          visitExpr(b.then);
        });
        visitExpr(e.elseExpr);
        break;
    }
  };

  node.items.forEach((it) => visitExpr(it.expr));
  node.joins.forEach((j) => visitExpr(j.on));
  visitExpr(node.where);
  node.groupBy.forEach(visitExpr);
  visitExpr(node.having);
}

function buildEffectiveSchemas(ddl: string, q1: QueryNode, q2: QueryNode): {
  schemas: TableSchema[];
  domainVals: Scalar[];
} {
  const parsed = parseSchema(ddl);
  const refs = new Map<string, Set<string>>();
  const literals = new Set<Scalar>();
  collectRefs(q1, refs, literals);
  collectRefs(q2, refs, literals);

  const schemas: TableSchema[] = [];
  const allTableNames = new Set([...Object.keys(parsed.tables), ...refs.keys()]);

  for (const tname of allTableNames) {
    const ddlTable = parsed.tables[tname];
    const refCols = refs.get(tname) ?? new Set<string>();
    const cols: ColumnDef[] = [];
    const seen = new Set<string>();

    if (ddlTable) {
      for (const c of ddlTable.columns) {
        if (refCols.size === 0 || refCols.has(c.name) || ddlTable.columns.length <= 4) {
          cols.push({ ...c });
          seen.add(c.name);
        }
      }
    }
    for (const rc of refCols) {
      if (!seen.has(rc)) {
        cols.push({ name: rc, type: "INT", notNull: false });
        seen.add(rc);
      }
    }
    if (cols.length === 0) {
      cols.push({ name: "id", type: "INT", notNull: false });
    }
    schemas.push({ name: tname, columns: cols });
  }

  // Keep finite domain tight and expressive (constants from queries + 1, 2)
  const domainVals: Scalar[] = [];
  for (const lit of literals) {
    if (domainVals.length < 2) domainVals.push(lit);
  }
  if (!domainVals.includes(1)) domainVals.push(1);
  if (domainVals.length < 2 && !domainVals.includes(2)) domainVals.push(2);
  return { schemas, domainVals: domainVals.slice(0, 2) };
}

function canonicalResultBag(res: { cols: string[]; rows: Row[] }): string[] {
  return res.rows
    .map((r) => JSON.stringify(res.cols.map((c) => r[c] ?? null)))
    .sort();
}

function resultsEqual(
  a: { cols: string[]; rows: Row[] },
  b: { cols: string[]; rows: Row[] },
): boolean {
  const ba = canonicalResultBag(a);
  const bb = canonicalResultBag(b);
  if (ba.length !== bb.length) return false;
  for (let i = 0; i < ba.length; i++) {
    if (ba[i] !== bb[i]) return false;
  }
  return true;
}

function generateCandidateRows(table: TableSchema, domainVals: Scalar[]): Row[] {
  const cols = table.columns;
  const perColDomains: Scalar[][] = cols.map((c) => {
    const nonNull =
      /TEXT|CHAR|VARCHAR|STR/i.test(c.type) && !domainVals.some((v) => typeof v === "string")
        ? ["a", "b"]
        : domainVals;
    return c.notNull ? nonNull : [null, ...nonNull];
  });

  const rows: Row[] = [];
  const cap = 16;

  // Prioritize rows containing NULL and canonical non-null rows first
  const build = (idx: number, cur: Row) => {
    if (rows.length >= cap) return;
    if (idx === cols.length) {
      rows.push({ ...cur });
      return;
    }
    for (const v of perColDomains[idx]) {
      cur[cols[idx].name] = v;
      build(idx + 1, cur);
    }
  };
  build(0, {});

  // Sort rows so cleanest human-readable witnesses (non-null + single NULL) come first
  rows.sort((r1, r2) => {
    const n1 = Object.values(r1).filter((v) => v === null).length;
    const n2 = Object.values(r2).filter((v) => v === null).length;
    if (n1 !== n2) return n1 - n2;
    return JSON.stringify(r1).localeCompare(JSON.stringify(r2));
  });

  return rows.slice(0, 12);
}

function diagnoseViolation(originalSql: string, rewriteSql: string, witnessDb: DatabaseInstance): {
  violatedRule: string;
  trace: string[];
} {
  const comb = `${originalSql}\n${rewriteSql}`.toUpperCase();
  const hasNullInWitness = Object.values(witnessDb).some((rows) =>
    rows.some((r) => Object.values(r).some((v) => v === null)),
  );
  const trace: string[] = [];

  if (/\bNOT\s+IN\b/.test(comb) && hasNullInWitness) {
    trace.push("SQL evaluates `x NOT IN (S)` as `AND` over `x != v` for every `v` in `S`.");
    trace.push("When the subquery returns even one `NULL`, `x != NULL` yields `UNKNOWN`, so the whole predicate becomes `UNKNOWN`.");
    trace.push("`WHERE` discards both `FALSE` and `UNKNOWN`, causing `NOT IN` to drop rows that `NOT EXISTS` keeps.");
    return { violatedRule: "NOT IN with nullable subquery (3VL UNKNOWN absorption)", trace };
  }
  if (/\bLEFT\s+(?:OUTER\s+)?JOIN\b/.test(comb) && /\bWHERE\b/.test(comb)) {
    trace.push("`LEFT JOIN` emits unmatched left rows with `NULL` values for all right-side columns.");
    trace.push("A `WHERE` filter on a right-side column evaluates to `UNKNOWN` on those `NULL`-padded rows and drops them, silently turning the `LEFT JOIN` into an `INNER JOIN`.");
    return { violatedRule: "LEFT JOIN predicate pushed into WHERE (NULL-padded rows dropped)", trace };
  }
  if (/\bCOUNT\s*\(\s*\*\s*\)/.test(comb) && /\bCOUNT\s*\(\s*(?!\*)/.test(comb)) {
    trace.push("`COUNT(*)` counts every row in the group regardless of column contents.");
    trace.push("`COUNT(column)` skips rows where `column IS NULL`, lowering the aggregate whenever a nullable column contains `NULL`.");
    return { violatedRule: "COUNT(col) skips NULLs while COUNT(*) counts all rows", trace };
  }
  if (/\bUNION\s+ALL\b/.test(comb) && /\bOR\b/.test(comb)) {
    trace.push("A single `WHERE A OR B` scans each row once even when both `A` and `B` hold.");
    trace.push("Rewriting to `UNION ALL` emits rows satisfying both branches twice, changing bag multiplicity.");
    return { violatedRule: "OR to UNION ALL duplicates overlapping rows", trace };
  }
  if (/\bDISTINCT\s+FROM\b/.test(comb) || (/\bNOT\b/.test(comb) && hasNullInWitness)) {
    trace.push("In Kleene three-valued logic, `NULL = v` and `NULL != v` both evaluate to `UNKNOWN`, and `NOT UNKNOWN` remains `UNKNOWN`.");
    trace.push("`IS DISTINCT FROM` treats `NULL` as a comparable value (`TRUE`/`FALSE`), diverging from `!=` or `NOT (...)` when columns are nullable.");
    return { violatedRule: "Negation / equality under 3VL UNKNOWN vs IS DISTINCT FROM", trace };
  }
  if (hasNullInWitness) {
    trace.push("At least one column in the witness database holds `NULL`, producing `UNKNOWN` in a comparison or aggregate.");
    trace.push("The two queries treat `UNKNOWN` / `NULL` rows differently, yielding divergent output multisets.");
    return { violatedRule: "Three-valued logic divergence on NULL rows", trace };
  }
  trace.push("The two queries already diverge on non-NULL concrete rows (semantic / multiplicity mismatch).");
  return { violatedRule: "Relational / multiset equivalence violation", trace };
}

function searchBounded(
  schemas: TableSchema[],
  domainVals: Scalar[],
  q1: QueryNode,
  q2: QueryNode,
): { witness?: WitnessResult; checked: number } {
  const candidatesByTable = schemas.map((s) => ({
    name: s.name,
    rows: generateCandidateRows(s, domainVals),
  }));

  let checked = 0;
  const maxChecks = 480;

  // Build small subsets of rows per table: 0, 1, or 2 rows
  const tablePools: Row[][][] = candidatesByTable.map(({ rows }) => {
    const pools: Row[][] = [[]];
    // 1-row tables
    for (const r of rows.slice(0, 6)) pools.push([r]);
    // 2-row tables: pair first non-null rows with NULL-containing rows
    const nonNulls = rows.filter((r) => !Object.values(r).includes(null)).slice(0, 3);
    const withNulls = rows.filter((r) => Object.values(r).includes(null)).slice(0, 4);
    for (const a of nonNulls) {
      for (const b of withNulls) pools.push([a, b]);
    }
    for (let i = 0; i < Math.min(3, rows.length); i++) {
      for (let j = i + 1; j < Math.min(4, rows.length); j++) {
        pools.push([rows[i], rows[j]]);
      }
    }
    // Sort by total rows ascending so smallest witness is always found first
    return pools.sort((a, b) => a.length - b.length).slice(0, 18);
  });

  // Iterative deepening on total rows across all tables (0 -> 1 -> 2 -> 3 -> 4)
  for (let targetTotal = 0; targetTotal <= 4 && checked < maxChecks; targetTotal++) {
    const currentDb: DatabaseInstance = {};
    let found: WitnessResult | undefined;

    const dfs = (tIdx: number, remainingRows: number) => {
      if (found || checked >= maxChecks) return;
      if (tIdx === schemas.length) {
        if (remainingRows !== 0) return;
        checked++;
        const r1 = evalQuery(q1, currentDb);
        const r2 = evalQuery(q2, currentDb);
        if (!resultsEqual(r1, r2)) {
          const snapshot: DatabaseInstance = {};
          for (const [k, v] of Object.entries(currentDb)) {
            snapshot[k] = v.map((row) => ({ ...row }));
          }
          const diag = diagnoseViolation("", "", snapshot);
          found = {
            tables: snapshot,
            originalRows: r1.rows,
            rewriteRows: r2.rows,
            originalCols: r1.cols,
            rewriteCols: r2.cols,
            diffSummary: `Original returns ${r1.rows.length} row(s); rewrite returns ${r2.rows.length} row(s).`,
            violatedRule: diag.violatedRule,
            threeValuedTrace: diag.trace,
          };
        }
        return;
      }

      const tName = schemas[tIdx].name;
      for (const pool of tablePools[tIdx]) {
        if (pool.length <= remainingRows) {
          currentDb[tName] = pool;
          dfs(tIdx + 1, remainingRows - pool.length);
          if (found || checked >= maxChecks) return;
        }
      }
    };

    dfs(0, targetTotal);
    if (found) return { witness: found, checked };
  }

  return { checked };
}

export function analyzeRewrite(
  ddl: string,
  originalSql: string,
  rewriteSql: string,
): AnalysisResult {
  const t0 = performance.now();
  let q1: QueryNode;
  let q2: QueryNode;
  try {
    q1 = parseQuery(originalSql);
  } catch (err) {
    return {
      status: "parse_error",
      error: `Original SQL parse error: ${err instanceof Error ? err.message : String(err)}`,
      checkedInstances: 0,
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      inferredTables: [],
      sensitivities: [],
    };
  }
  try {
    q2 = parseQuery(rewriteSql);
  } catch (err) {
    return {
      status: "parse_error",
      error: `Rewrite SQL parse error: ${err instanceof Error ? err.message : String(err)}`,
      checkedInstances: 0,
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      inferredTables: [],
      sensitivities: [],
    };
  }

  const { schemas, domainVals } = buildEffectiveSchemas(ddl, q1, q2);
  const { witness, checked } = searchBounded(schemas, domainVals, q1, q2);

  if (witness) {
    const diag = diagnoseViolation(originalSql, rewriteSql, witness.tables);
    witness.violatedRule = diag.violatedRule;
    witness.threeValuedTrace = diag.trace;
    return {
      status: "counterexample",
      checkedInstances: checked,
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      inferredTables: schemas,
      witness,
      sensitivities: [],
    };
  }

  // Check NOT NULL constraint sensitivity when equivalent!
  const sensitivities: ConstraintSensitivity[] = [];
  for (const t of schemas) {
    for (const c of t.columns) {
      if (!c.notNull) continue;
      const relaxed = schemas.map((st) => ({
        name: st.name,
        columns: st.columns.map((sc) =>
          st.name === t.name && sc.name === c.name ? { ...sc, notNull: false } : { ...sc },
        ),
      }));
      const probe = searchBounded(relaxed, domainVals, q1, q2);
      if (probe.witness) {
        const totalRows = Object.values(probe.witness.tables).reduce((s, r) => s + r.length, 0);
        sensitivities.push({
          table: t.name,
          column: c.name,
          breaksIfNullable: true,
          exampleSummary: `Dropping NOT NULL on ${t.name}.${c.name} breaks equivalence in a ${totalRows}-row counterexample (${probe.witness.diffSummary}).`,
        });
      }
    }
  }

  return {
    status: "equivalent_bounded",
    checkedInstances: checked,
    elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
    inferredTables: schemas,
    sensitivities,
  };
}

// ============================================================================
// 6. Guarded Rewrite Synthesizer (Verified Against the Witness Engine)
// ============================================================================

export function proposeGuardedRewrites(
  ddl: string,
  originalSql: string,
  rewriteSql: string,
): RepairCandidate[] {
  const proposals: Array<{
    title: string;
    strategy: string;
    rewrittenSql: string;
    guardAdded: string;
    explanation: string;
  }> = [];

  // Strategy 1: Guard NOT IN subquery with IS NOT NULL
  const notInMatch =
    /([\s\S]*?)(\b[a-zA-Z_][\w$.]*)\s+NOT\s+IN\s*\(\s*SELECT\s+([a-zA-Z_][\w$.]*)\s+FROM\s+([a-zA-Z_][\w$]*(?:\s+(?:AS\s+)?[a-zA-Z_][\w$]*)?)([\s\S]*?)\)/i.exec(
      rewriteSql,
    );
  if (notInMatch) {
    const [, prefix, lhs, subCol, subFrom, subRest] = notInMatch;
    const suffix = rewriteSql.slice(notInMatch.index + notInMatch[0].length);
    const hasWhere = /\bWHERE\b/i.test(subRest);
    const guardedSub = hasWhere
      ? `${prefix}${lhs} NOT IN (SELECT ${subCol} FROM ${subFrom}${subRest} AND ${subCol} IS NOT NULL)${suffix}`
      : `${prefix}${lhs} NOT IN (SELECT ${subCol} FROM ${subFrom} WHERE ${subCol} IS NOT NULL${subRest})${suffix}`;
    proposals.push({
      title: "Filter NULLs inside NOT IN subquery",
      strategy: "subquery_not_null_guard",
      rewrittenSql: guardedSub.replace(/\s+/g, " ").trim(),
      guardAdded: `${subCol} IS NOT NULL`,
      explanation:
        "Excludes NULL rows from the subquery result so NOT IN never collapses to UNKNOWN for non-null outer keys.",
    });

    const subAlias = subFrom.trim().split(/\s+/).pop()!;
    const notExists = `${prefix}NOT EXISTS (SELECT 1 FROM ${subFrom} WHERE ${subCol} = ${lhs}${
      hasWhere ? ` AND (${subRest.replace(/^\s*WHERE\s+/i, "")})` : ""
    })${suffix}`;
    proposals.push({
      title: "Rewrite NOT IN as correlated NOT EXISTS",
      strategy: "not_exists_anti_join",
      rewrittenSql: notExists.replace(/\s+/g, " ").trim(),
      guardAdded: `NOT EXISTS (... WHERE ${subCol} = ${lhs})`,
      explanation: `Anti-join via NOT EXISTS on ${subAlias} returns TRUE even when the inner table contains NULLs.`,
    });
  }

  // Strategy 2: Fix COUNT(col) -> COUNT(*)
  if (/\bCOUNT\s*\(\s*(?!\*)([a-zA-Z_][\w$.]*)\s*\)/i.test(rewriteSql) && /\bCOUNT\s*\(\s*\*\s*\)/i.test(originalSql)) {
    proposals.push({
      title: "Use COUNT(*) to preserve NULL rows",
      strategy: "count_star_restore",
      rewrittenSql: rewriteSql.replace(/\bCOUNT\s*\(\s*[a-zA-Z_][\w$.]*\s*\)/gi, "COUNT(*)"),
      guardAdded: "COUNT(*)",
      explanation: "COUNT(*) counts every row in the group rather than dropping rows where the argument column is NULL.",
    });
  }

  // Strategy 3: Rewrite != / <> into IS DISTINCT FROM when original uses IS DISTINCT FROM or OR IS NULL
  if (/(?:!=|<>)/.test(rewriteSql)) {
    proposals.push({
      title: "Use null-safe IS DISTINCT FROM",
      strategy: "is_distinct_from",
      rewrittenSql: rewriteSql.replace(/(!=|<>)/g, "IS DISTINCT FROM"),
      guardAdded: "IS DISTINCT FROM",
      explanation: "IS DISTINCT FROM evaluates to TRUE rather than UNKNOWN when one side is NULL.",
    });
  }

  // Strategy 4: Replace UNION ALL with UNION to eliminate overlapping branch duplicates
  if (/\bUNION\s+ALL\b/i.test(rewriteSql)) {
    proposals.push({
      title: "Deduplicate overlapping branches with UNION",
      strategy: "union_dedup",
      rewrittenSql: rewriteSql.replace(/\bUNION\s+ALL\b/gi, "UNION"),
      guardAdded: "UNION",
      explanation: "UNION removes duplicate rows emitted when both disjuncts of an OR predicate hold simultaneously.",
    });
  }

  // Strategy 5: Move LEFT JOIN right-table WHERE predicate back into ON
  if (/\bLEFT\s+(?:OUTER\s+)?JOIN\b/i.test(rewriteSql) && /\bWHERE\b/i.test(rewriteSql)) {
    const m = /^([\s\S]*?\bLEFT\s+(?:OUTER\s+)?JOIN\s+[\s\S]*?\bON\s+)([\s\S]*?)\s+\bWHERE\s+([\s\S]+)$/i.exec(
      rewriteSql.trim().replace(/;$/, ""),
    );
    if (m) {
      proposals.push({
        title: "Keep right-table predicate inside LEFT JOIN ON",
        strategy: "left_join_on_predicate",
        rewrittenSql: `${m[1]}(${m[2].trim()}) AND (${m[3].trim()})`,
        guardAdded: "Moved right-side filter from WHERE to ON",
        explanation: "Filters right rows before null-padding unmatched left rows, preserving outer-join semantics.",
      });
    }
  }

  // Always include the original query as a verified baseline reference if no rule matched
  if (proposals.length === 0) {
    proposals.push({
      title: "Preserve verified original semantics",
      strategy: "keep_original",
      rewrittenSql: originalSql.trim(),
      guardAdded: "Exact semantic preservation",
      explanation: "No safe mechanical rewrite rule eliminated the counterexample; revert to the verified original query.",
    });
  }

  return proposals.map((p) => {
    const check = analyzeRewrite(ddl, originalSql, p.rewrittenSql);
    return {
      ...p,
      verifiedEquivalent: check.status === "equivalent_bounded",
      checkedInstances: check.checkedInstances,
    };
  });
}
