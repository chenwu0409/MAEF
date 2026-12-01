import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const coreSrc = fileURLToPath(new URL("./packages/maef-core/src/index.ts", import.meta.url));
const adapterSrc = fileURLToPath(
  new URL("./packages/maef-adapter-opencode/src/index.ts", import.meta.url),
);
const guiSrc = fileURLToPath(new URL("./packages/maef-gui/src/index.ts", import.meta.url));
const orchestratorSrc = fileURLToPath(
  new URL("./packages/maef-orchestrator/src/index.ts", import.meta.url),
);
const cliSrc = fileURLToPath(new URL("./packages/maef-cli/src/index.ts", import.meta.url));
const runnerSrc = fileURLToPath(
  new URL("./packages/maef-runner/src/index.ts", import.meta.url),
);

export default defineConfig({
  resolve: {
    alias: {
      "@maef/core": coreSrc,
      "@maef/adapter-opencode": adapterSrc,
      "@maef/gui": guiSrc,
      "@maef/orchestrator": orchestratorSrc,
      "@maef/cli": cliSrc,
      // The CLI reads the runner through the relative path of its build
      // output. A test needs the source of the runner instead, so that it
      // does not have to build the package first.
      "../../maef-runner/dist/index.js": runnerSrc,
      "../../maef-adapter-opencode/dist/role-models.js": fileURLToPath(new URL("./packages/maef-adapter-opencode/src/role-models.ts", import.meta.url)),
      "../../maef-adapter-opencode/dist/provider-route.js": fileURLToPath(
        new URL("./packages/maef-adapter-opencode/src/provider-route.ts", import.meta.url),
      ),
    },
  },
  test: {
    include: [
      "packages/**/tests/**/*.test.ts",
      "tests/**/*.test.ts",
      "plugins/**/tests/**/*.test.ts",
    ],
    exclude: ["**/node_modules/**", "**/dist/**", "build/**"],
    environment: "node",
    globalSetup: ["./tests/helpers/temp-cleanup.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: ["default"],
  },
});
