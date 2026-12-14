import { describe, expect, it } from "vitest";
import robots from "./robots";

describe("robots (S4-C09)", () => {
  it("cho phép /vehicles + query crawl (thấy noindex/canonical), chỉ chặn /search, khai sitemap (FIX-SEO-02)", () => {
    const result = robots();
    const rules = Array.isArray(result.rules) ? result.rules[0] : result.rules;
    expect(rules.allow).toContain("/vehicles");
    expect(rules.disallow).toContain("/search");
    expect(rules.disallow).not.toContain("/*?");
    expect(rules.allow).toContain("/");
    expect(result.sitemap).toMatch(/\/sitemap\.xml$/);
  });
});
