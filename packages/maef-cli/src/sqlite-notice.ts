/**
 * The notice of the SQLite driver of Node.
 *
 * The driver that Node offers for SQLite is still experimental, and Node
 * says so on every load of it. The MAEF CLI reads the store of the
 * runtime with that driver, and the notice is not a fact about the round
 * that the owner reads: it only makes the output of the command harder
 * to read.
 *
 * This module silences **this** notice and nothing else: every other
 * warning of the process is still let through to the listener that had
 * it before. The filter is installed when this module is loaded, so that
 * it is in place before the driver is loaded for the first time.
 */

let installed = false;

/** Installs the filter. It is safe to call it more than once. */
export function installSqliteNoticeFilter(): void {
  if (installed) return;
  installed = true;
  const previous = process.listeners("warning");
  process.removeAllListeners("warning");
  process.on("warning", (warning: Error) => {
    if (isSqliteNotice(warning)) return;
    for (const listener of previous) listener(warning);
  });
}

/** Whether a warning of the process is the notice about the SQLite driver. */
function isSqliteNotice(warning: unknown): boolean {
  if (warning === null || typeof warning !== "object") return false;
  const record = warning as { name?: unknown; message?: unknown };
  return (
    record.name === "ExperimentalWarning" &&
    typeof record.message === "string" &&
    /SQLite/i.test(record.message)
  );
}

installSqliteNoticeFilter();
