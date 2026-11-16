import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
let exitCode = 0;

// 1. Dependency audit. Report findings; fail only on high/critical.
try {
  const output = execFileSync("pnpm", ["audit", "--audit-level=high"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  console.log(output.trim().slice(0, 500));
  console.log("pnpm audit (high+): no high/critical findings");
} catch (error) {
  const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  console.log(output.slice(0, 1500));
  // pnpm audit exits non-zero for any vulnerability; inspect severity.
  if (/high|critical/i.test(output) && !/0 high|0 critical/i.test(output)) {
    console.error("pnpm audit: high/critical finding present");
    exitCode = 1;
  } else {
    console.log("pnpm audit: only moderate/low findings (recorded, not blocking)");
  }
}

// 2. Secret scan over source (excluding ignored dirs).
const forbidden = [
  /password\s*[:=]\s*\S+/i,
  /api[_-]?key\s*[:=]\s*\S+/i,
  /secret\s*[:=]\s*\S+/i,
  /token\s*[:=]\s*\S+/i,
];
const skipDirs = new Set(["node_modules", ".git", "dist", "build", ".maef"]);
let findings = 0;
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      walk(join(dir, entry.name));
    } else if (entry.isFile()) {
      const full = join(dir, entry.name);
      let text;
      try {
        text = readFileSync(full, "utf8");
      } catch {
        return;
      }
      for (const pattern of forbidden) {
        if (pattern.test(text)) {
          if (/example|placeholder|REDACTED|\.\.\./i.test(text)) continue;
          console.error(`potential secret pattern in ${relative(root, full)}: ${pattern}`);
          findings += 1;
        }
      }
    }
  }
}
walk(root);
if (findings > 0) {
  console.error(`security gate: ${findings} potential secret finding(s)`);
  exitCode = 1;
} else {
  console.log("security gate: no obvious secret findings");
}

process.exitCode = exitCode;