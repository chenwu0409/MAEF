import { describe, expect, it } from "vitest";
import { escapeHtml, formatDuration, formatStamp } from "../../tools/maef-web/web-format.mjs";

/**
 * How the panel writes a value and a moment.
 *
 * The two places that write HTML — the server side and the page — had
 * two different rules before this module existed: one of them left the
 * quote character unescaped and used it inside an HTML attribute. The
 * rule is written once now, and these are the cases that hold it.
 */

describe("the writing rules of the panel", () => {
  it("escapes every character that must not reach a page as markup", () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;",
    );
    expect(escapeHtml("a & b")).toBe("a &amp; b");
    expect(escapeHtml("it's")).toBe("it&#39;s");
    expect(escapeHtml(null)).toBe("");
    expect(escapeHtml(undefined)).toBe("");
  });

  it("writes a moment with its date, so that a round that ran across midnight can be read", () => {
    const stamp = formatStamp(new Date(2026, 11, 4, 9, 5, 48).getTime());
    expect(stamp).toBe("12/04 09:05:48");
    expect(formatStamp(new Date(2026, 0, 2, 23, 59, 9).getTime())).toBe("01/02 23:59:09");
    expect(formatStamp(null)).toBe("--");
    expect(formatStamp(0)).toBe("--");
  });

  it("writes a duration as hours, minutes and seconds, and keeps zero as a fact", () => {
    expect(formatDuration(0)).toBe("00:00:00");
    expect(formatDuration(971_000)).toBe("00:16:11");
    expect(formatDuration(3 * 3600_000 + 25 * 60_000)).toBe("03:25:00");
    expect(formatDuration(null)).toBe("--:--:--");
    expect(formatDuration(-1)).toBe("--:--:--");
  });
});
