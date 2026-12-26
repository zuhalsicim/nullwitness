export interface SqlPreset {
  slug: string;
  title: string;
  category: string;
  summary: string;
  ddl: string;
  originalSql: string;
  rewriteSql: string;
}

export const SQL_PRESETS: SqlPreset[] = [
  {
    slug: "not-in-null-trap",
    title: "NOT IN vs NOT EXISTS NULL trap",
    category: "Anti-Join",
    summary: "A single NULL in blocked.id makes NOT IN drop every order instead of keeping unblocked ones.",
    ddl: `CREATE TABLE orders (
  id INT NOT NULL,
  customer_id INT NOT NULL
);
CREATE TABLE blocked (
  id INT
);`,
    originalSql: `SELECT o.id
FROM orders o
WHERE NOT EXISTS (
  SELECT 1 FROM blocked b WHERE b.id = o.customer_id
);`,
    rewriteSql: `SELECT o.id
FROM orders o
WHERE o.customer_id NOT IN (
  SELECT b.id FROM blocked b
);`,
  },
  {
    slug: "left-join-where-pushdown",
    title: "LEFT JOIN predicate pushed into WHERE",
    category: "Outer Join",
    summary: "Moving a right-table filter from ON to WHERE discards NULL-padded rows and turns LEFT JOIN into INNER JOIN.",
    ddl: `CREATE TABLE orders (
  id INT NOT NULL
);
CREATE TABLE payments (
  order_id INT NOT NULL,
  status INT
);`,
    originalSql: `SELECT o.id
FROM orders o
LEFT JOIN payments p
  ON o.id = p.order_id AND p.status = 1;`,
    rewriteSql: `SELECT o.id
FROM orders o
LEFT JOIN payments p
  ON o.id = p.order_id
WHERE p.status = 1;`,
  },
  {
    slug: "count-col-vs-count-star",
    title: "COUNT(col) vs COUNT(*) aggregation drift",
    category: "Aggregates",
    summary: "Replacing COUNT(*) with COUNT(bonus) silently undercounts every employee whose bonus is NULL.",
    ddl: `CREATE TABLE employees (
  dept INT NOT NULL,
  bonus INT
);`,
    originalSql: `SELECT dept, COUNT(*) AS n
FROM employees
GROUP BY dept;`,
    rewriteSql: `SELECT dept, COUNT(bonus) AS n
FROM employees
GROUP BY dept;`,
  },
  {
    slug: "not-equal-vs-distinct-from",
    title: "Inequality != vs IS DISTINCT FROM",
    category: "3VL Negation",
    summary: "Under Kleene 3-valued logic, NULL != 1 is UNKNOWN so WHERE drops NULL rows that IS DISTINCT FROM keeps.",
    ddl: `CREATE TABLE flags (
  id INT NOT NULL,
  state INT
);`,
    originalSql: `SELECT id
FROM flags
WHERE state IS DISTINCT FROM 1;`,
    rewriteSql: `SELECT id
FROM flags
WHERE state != 1;`,
  },
  {
    slug: "or-to-union-all-dup",
    title: "OR split into UNION ALL duplicate rows",
    category: "Disjunction",
    summary: "Splitting WHERE a = 1 OR b = 1 into UNION ALL duplicates rows where both conditions are true.",
    ddl: `CREATE TABLE items (
  id INT NOT NULL,
  a INT,
  b INT
);`,
    originalSql: `SELECT id
FROM items
WHERE a = 1 OR b = 1;`,
    rewriteSql: `SELECT id FROM items WHERE a = 1
UNION ALL
SELECT id FROM items WHERE b = 1;`,
  },
  {
    slug: "schema-guarded-not-null-proof",
    title: "Schema-guarded NOT NULL equivalence",
    category: "Constraint Sensitivity",
    summary: "When blocked.id has CHECK (id IS NOT NULL), NOT IN matches NOT EXISTS, and NullWitness flags that dropping NOT NULL breaks it.",
    ddl: `CREATE TABLE orders (
  id INT NOT NULL,
  customer_id INT NOT NULL
);
CREATE TABLE blocked (
  id INT CHECK (id IS NOT NULL)
);`,
    originalSql: `SELECT o.id
FROM orders o
WHERE NOT EXISTS (
  SELECT 1 FROM blocked b WHERE b.id = o.customer_id
);`,
    rewriteSql: `SELECT o.id
FROM orders o
WHERE o.customer_id NOT IN (
  SELECT b.id FROM blocked b
);`,
  },
];
