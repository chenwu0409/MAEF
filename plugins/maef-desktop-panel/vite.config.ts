import { defineConfig } from "vite";
import { gui } from "@opencode/plugin/gui/vite";

/**
 * The panel is a read-only view of the MAEF Core.
 *
 * The bundle contains no Core and no state: it reads the same payloads the
 * CLI reads and renders them with the same renderer.
 */
export default defineConfig({
  plugins: [gui({ entry: "src/gui.tsx", outFile: "dist/gui-experimental.cjs" })],
});
