import { join } from "node:path";
import { startCore } from "../../packages/maef-core/src/index.js";
import { FakeAdapter } from "../../packages/maef-core/tests/fake-adapter.js";

const root = process.argv[2]!;
const host = await startCore({ storeFile: join(root, "store.db"), runDir: process.argv[3] ?? join(root, "run"), allowedRoot: root, adapter: new FakeAdapter() });
process.stdout.write(`${JSON.stringify({ ready: true })}\n`);
process.on("SIGTERM", () => { void host.stop(); });
