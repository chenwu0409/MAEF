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
  console.error("integration gate: required integration tests are missing");
  process.exit(1);
}

try {
  execFileSync("pnpm", ["exec", "vitest", "run", "tests/integration"], {
    stdio: "inherit",
    shell: true,
  });
} catch (error) {
  console.error("integration gate failed");
  process.exitCode = 1;
}
