/**
 * The two readings of the round that the owner needs: the claims of the
 * roles against the calls of the runtime, and the requests of the roles as
 * the list the owner decides on.
 *
 * Both commands are read-only: they read the ledger of the round and the
 * database of the instance, and they change nothing.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { makeRoundFixture } from "../../maef-runner/tests/helpers.js";

const cli = resolve("packages/maef-cli/dist/cli.js");

/** The ledger of a round with one report, one request and one event. */
function writeLedger(f: ReturnType<typeof makeRoundFixture>): void {
  mkdirSync(dirname(f.paths.dbFile), { recursive: true });
  const db = new DatabaseSync(f.paths.dbFile);
  db.exec(`
    CREATE TABLE work_loop_runs (run_id TEXT, state TEXT, budget_total INTEGER, budget_consumed INTEGER, budget_reserved INTEGER);
    INSERT INTO work_loop_runs VALUES ('run-test-01', 'completed', 16, 5, 0);
    CREATE TABLE work_loop_dispatches (run_id TEXT, status TEXT);
    CREATE TABLE work_loop_reports (run_id TEXT, role TEXT, body TEXT);
    CREATE TABLE work_loop_intents (run_id TEXT);
    CREATE TABLE work_loop_events (run_id TEXT, seq INTEGER, kind TEXT, detail TEXT);
    CREATE TABLE work_loop_bindings (role TEXT, session_id TEXT);
    INSERT INTO work_loop_bindings VALUES ('builder', 'ses_builder');
    INSERT INTO work_loop_bindings VALUES ('guardian', 'ses_guardian');
  `);
  db.prepare("INSERT INTO work_loop_reports VALUES (?,?,?)").run(
    "run-test-01",
    "builder",
    JSON.stringify({
      outcome: "delivered",
      test_evidence: [{ command: "pnpm run typecheck", exit_code: 0 }],
    }),
  );
  db.prepare("INSERT INTO work_loop_events VALUES (?,?,?,?)").run(
    "run-test-01",
    1,
    "role.command_requested",
    JSON.stringify({
      role: "guardian",
      command: "cmd /c node probe.mjs digest",
      purpose: "the digest of the file under review",
      expected_outputs: ["docs/design.md"],
    }),
  );
  db.close();
}

/** The database of the instance: two calls of the builder, one refused. */
function writeInstance(f: ReturnType<typeof makeRoundFixture>): void {
  mkdirSync(f.paths.instanceDataDir, { recursive: true });
  const db = new DatabaseSync(join(f.paths.instanceDataDir, "opencode.db"));
  db.exec("CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT)");
  const message = (parts: unknown[]) =>
    JSON.stringify({ time: {}, content: parts });
  db.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?,?)").run(
    "m1",
    "ses_builder",
    "assistant",
    1,
    0,
    0,
    message([
      {
        type: "tool",
        id: "t1",
        name: "shell",
        executed: false,
        state: {
          status: "completed",
          input: { command: "pnpm run typecheck" },
          metadata: { exit: 0 },
        },
      },
    ]),
  );
  db.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?,?)").run(
    "m2",
    "ses_builder",
    "assistant",
    2,
    0,
    0,
    message([
      {
        type: "tool",
        id: "t2",
        name: "shell",
        executed: false,
        state: {
          status: "error",
          input: { command: "cmd /c findstr /n /c:needle docs/design.md" },
          error: { type: "permission.rejected", message: "Permission denied: shell" },
        },
      },
      {
        type: "tool",
        id: "t3",
        name: "write",
        executed: false,
        state: {
          status: "error",
          input: { path: join(f.writeDir, "x.txt") },
          error: { type: "permission.rejected", message: "Permission denied: edit" },
        },
      },
    ]),
  );
  db.close();
}

describe("the evidence of a round (the claims against the calls)", () => {
  it("confirms a claimed command and lists the refused commands and writes", () => {
    const f = makeRoundFixture();
    try {
      writeLedger(f);
      writeInstance(f);
      const out = execFileSync(
        process.execPath,
        [cli, "work-loop", "evidence", "--spec", f.specFile, "--format", "json"],
        { encoding: "utf8", timeout: 20_000 },
      );
      const evidence = JSON.parse(out);
      expect(evidence.ok).toBe(true);
      expect(evidence.round_id).toBe("run-test-01");
      expect(evidence.claim_summary.total).toBe(1);
      expect(evidence.claim_summary.confirmed).toBe(1);
      expect(evidence.claims[0].verdict).toBe("confirmed");
      expect(evidence.claims[0].measured_exit_codes).toEqual([0]);
      expect(evidence.gaps.map((gap: { command: string }) => gap.command)).toContain(
        "cmd /c findstr /n /c:needle docs/design.md",
      );
      expect(evidence.write_gaps.length).toBe(1);
      expect(evidence.call_summary.denied).toBe(2);
    } finally {
      f.cleanup();
    }
  });

  it("refuses a round whose instance database is absent, without inventing a reading", () => {
    const f = makeRoundFixture();
    try {
      writeLedger(f);
      const refused = spawnSync(
        process.execPath,
        [cli, "work-loop", "evidence", "--spec", f.specFile, "--format", "json"],
        { encoding: "utf8", timeout: 20_000 },
      );
      expect(refused.status).toBe(3);
      expect(JSON.parse(refused.stdout).problem).toBe("missing_instance_ledger");
    } finally {
      f.cleanup();
    }
  });
});

describe("the requests of a round (the list the owner decides on)", () => {
  it("names the request, the section of the standing grant and the outputs outside the write face", () => {
    const f = makeRoundFixture();
    try {
      writeLedger(f);
      const out = execFileSync(
        process.execPath,
        [cli, "work-loop", "requests", "--spec", f.specFile, "--format", "json"],
        { encoding: "utf8", timeout: 20_000 },
      );
      const requests = JSON.parse(out);
      expect(requests.ok).toBe(true);
      expect(requests.summary.total).toBe(1);
      expect(requests.summary.needs_owner_decision).toBe(1);
      const request = requests.requests[0];
      expect(request.role).toBe("guardian");
      expect(request.command).toBe("cmd /c node probe.mjs digest");
      expect(request.already_granted).toBe(false);
      expect(request.verdict).toBe("needs_owner_decision");
      expect(request.grant_section).toBe("roles.guardian.commands");
      // The declared output is the read face of the fixture, and the write
      // face of the fixture is a different directory: the request names an
      // output that the role may not write.
      expect(request.outputs_outside_write_face).toEqual(["docs/design.md"]);
      expect(requests.note).toContain("申请不是放行");
    } finally {
      f.cleanup();
    }
  });

  it("refuses a round without a ledger and prints a usage error for a bad format", () => {
    const f = makeRoundFixture();
    try {
      const refused = spawnSync(
        process.execPath,
        [cli, "work-loop", "requests", "--spec", f.specFile, "--format", "json"],
        { encoding: "utf8", timeout: 20_000 },
      );
      expect(refused.status).toBe(3);
      expect(JSON.parse(refused.stdout).problem).toBe("missing_ledger");
      const usage = spawnSync(
        process.execPath,
        [cli, "work-loop", "requests", "--spec", f.specFile, "--format", "invalid"],
        { encoding: "utf8", timeout: 20_000 },
      );
      expect(usage.status).toBe(2);
    } finally {
      f.cleanup();
    }
  });
});
