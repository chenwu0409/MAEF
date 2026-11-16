import { CoreInstanceLock } from "../../packages/maef-core/src/runtime.js";

const lock = CoreInstanceLock.tryAcquire(process.argv[2]!);
if (!lock) process.exit(2);
process.stdout.write("locked\n");
setInterval(() => {}, 1_000);
