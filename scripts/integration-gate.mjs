import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";

const integrationDir = "tests/integration";
let hasTests = false;
try {
  hasTests = readdirSync(integrationDir).some((name) => name.endsWith(".test.ts"));
} catch {
  hasTests = false;
}

if (!hasTests) {
  console.log("integration gate: no integration tests present yet (reported, not faked)");
  process.exit(0);
}

try {
  execFileSync("pnpm", ["exec", "vitest", "run", "--dir", integrationDir], {
    stdio: "inherit",
  });
} catch (error) {
  console.error("integration gate failed");
  process.exitCode = 1;
}