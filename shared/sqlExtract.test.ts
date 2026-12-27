import { describe, expect, it } from "vitest";
import { extractSqlFromDocument } from "./sqlExtract";

describe("extractSqlFromDocument", () => {
  it("extracts DDL and SELECT pairs from Markdown SQL code fences", () => {
    const md = [
      "# Migration note",
      "```sql",
      "CREATE TABLE orders (id INT NOT NULL, customer_id INT);",
      "CREATE TABLE blocked (id INT);",
      "SELECT id FROM orders WHERE NOT EXISTS (SELECT 1 FROM blocked b WHERE b.id = orders.customer_id);",
      "SELECT id FROM orders WHERE customer_id NOT IN (SELECT id FROM blocked);",
      "```",
    ].join("\n");

    const out = extractSqlFromDocument(md);
    expect(out.format).toBe("markdown");
    expect(out.ddl).toContain("CREATE TABLE orders");
    expect(out.ddl).toContain("CREATE TABLE blocked");
    expect(out.selects).toHaveLength(2);
    expect(out.selects[1]).toContain("NOT IN");
  });

  it("extracts SQL from rendered HTML <pre><code> blocks with decoded entities", () => {
    const html = `<!doctype html><html><body><article>
      <pre><code class="language-sql">CREATE TABLE items (id INT NOT NULL, status INT);
SELECT id FROM items WHERE status IS DISTINCT FROM 1;
SELECT id FROM items WHERE status &lt;&gt; 1;</code></pre>
    </article></body></html>`;

    const out = extractSqlFromDocument(html);
    expect(out.format).toBe("html");
    expect(out.ddl).toContain("CREATE TABLE items");
    expect(out.selects).toHaveLength(2);
    expect(out.selects[1]).toContain("status <> 1");
  });

  it("returns empty sets cleanly when no SQL exists on a page", () => {
    const out = extractSqlFromDocument("<html><body><h1>Docs Index</h1><p>No queries here.</p></body></html>");
    expect(out.format).toBe("html");
    expect(out.ddl).toBe("");
    expect(out.selects).toHaveLength(0);
  });
});
