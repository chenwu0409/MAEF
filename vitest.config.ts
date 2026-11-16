import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const coreSrc = fileURLToPath(new URL("./packages/maef-core/src/index.ts", import.meta.url));
const adapterSrc = fileURLToPath(
  new URL("./packages/maef-adapter-opencode/src/index.ts", import.meta.url),
);
const guiSrc = fileURLToPath(new URL("./packages/maef-gui/src/index.ts", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@maef/core": coreSrc,
      "@maef/adapter-opencode": adapterSrc,
      "@maef/gui": guiSrc,
    },
  },
  test: {
    include: ["packages/**/tests/**/*.test.ts", "tests/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", "build/**"],
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: ["default"],
  },
});
