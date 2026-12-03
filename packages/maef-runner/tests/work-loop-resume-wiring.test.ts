/**
 * 方案 A: the round that resumes a run.
 *
 * The resume of a run is a long-term ability of the product: a run that
 * waits for a human has to be continued by the same run, with the same
 * sessions and with the words of the owner. The runner is the host that
 * starts the work loop, so the wiring between the two lives here.
 *
 * These tests watch two things:
 *
 * - a round that starts a run still starts one: the command of the work
 *   loop is `work-loop start`;
 * - a round that resumes a run continues the run of the ledger: the
 *   command of the work loop is `work-loop resume-run`, it names the run
 *   that waits for a human, and the words of the owner travel in the
 *   environment of the child and not in its arguments.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extendedDeadlineOf, readOwnerGrant, workLoopCommandOf } from "../src/run.js";

const CONFIG = "F:/round/config/work-loop.config.json";

describe("方案 A the command of the work loop of a round", () => {
  it("starts a run in a round that runs", () => {
    const command = workLoopCommandOf(
      { mode: "run", note: "", waitingRunId: null },
      CONFIG,
    );
    expect(command.args).toEqual(["work-loop", "start", "--config", CONFIG]);
    // A round that runs carries no words of a resume. It does say who the
    // caller is: the work loop of a round is a low-level entry, and it
    // refuses a caller that reaches for it from the outside.
    expect(command.env).toEqual({ MAEF_FRAMEWORK_INTERNAL: "1" });
  });

  it("continues the run of the ledger in a round that resumes", () => {
    const command = workLoopCommandOf(
      {
        mode: "resume",
        note: "负责人决定：这一轮继续做。",
        waitingRunId: "run_abc123",
      },
      CONFIG,
    );
    expect(command.args).toEqual([
      "work-loop",
      "resume-run",
      "--config",
      CONFIG,
      "--run-id",
      "run_abc123",
    ]);
    // The words of the owner travel in the environment: they do not stand
    // in the list of the processes of the machine.
    expect(command.env).toEqual({
      MAEF_RESUME_NOTE: "负责人决定：这一轮继续做。",
      MAEF_FRAMEWORK_INTERNAL: "1",
    });
    expect(command.args.join(" ")).not.toContain("负责人决定");
  });

  it("names no run when the ledger of the round holds none that waits", () => {
    const command = workLoopCommandOf(
      { mode: "resume", note: "负责人决定：继续。", waitingRunId: null },
      CONFIG,
    );
    expect(command.args).toEqual(["work-loop", "resume-run", "--config", CONFIG]);
    expect(command.args).not.toContain("--run-id");
  });

  it("hands the grant of the owner and the release it decides to the work loop", () => {
    // The grant of the owner travels outside the frozen materials of the
    // round: the digest of the materials is bound to the ledger of the
    // attempt, so a material may not carry the grant.
    const command = workLoopCommandOf(
      { mode: "resume", note: "负责人决定：继续。", waitingRunId: "run_abc123" },
      CONFIG,
      "F:/round/grants/owner-grant.json",
      "dsp_94cbb32a50be40b5b1a4dbe322346ae6",
    );
    expect(command.args).toEqual([
      "work-loop",
      "resume-run",
      "--config",
      CONFIG,
      "--run-id",
      "run_abc123",
      "--budget-grant",
      "F:/round/grants/owner-grant.json",
      "--release",
      "dsp_94cbb32a50be40b5b1a4dbe322346ae6",
    ]);
  });

  it("names no grant and no release when the owner decided neither", () => {
    const command = workLoopCommandOf(
      { mode: "resume", note: "负责人决定：继续。", waitingRunId: "run_abc123" },
      CONFIG,
    );
    expect(command.args).not.toContain("--budget-grant");
    expect(command.args).not.toContain("--release");
  });
});

describe("the grant of the owner and the wall clock of a round", () => {
  it("reads a grant that names this run and these limits", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-grant-"));
    try {
      const file = join(dir, "grant.json");
      writeFileSync(
        file,
        `${JSON.stringify({
          schema_version: "0.1.0",
          id: "grant_test_1",
          run_id: "run_abc123",
          approved_by: "the owner",
          source: "the words of the owner",
          note: "the run may go on",
          expires_at: new Date(Date.now() + 60_000).toISOString(),
          expected_total: 16,
          expected_deadline: "2026-11-24T14:27:49.828Z",
          additional_dispatches: 2,
          extend_ms: 7_200_000,
        })}\n`,
        "utf8",
      );
      const grant = readOwnerGrant(file);
      expect(grant?.run_id).toBe("run_abc123");
      expect(grant?.expected_total).toBe(16);
      expect(grant?.extend_ms).toBe(7_200_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("gives the round the time that the grant names", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-grant-"));
    try {
      const file = join(dir, "grant.json");
      writeFileSync(
        file,
        `${JSON.stringify({
          schema_version: "0.1.0",
          id: "grant_test_2",
          run_id: "run_abc123",
          approved_by: "the owner",
          source: "the words of the owner",
          note: "the run may go on",
          expires_at: new Date(Date.now() + 60_000).toISOString(),
          expected_total: 16,
          expected_deadline: "2026-11-24T14:27:49.828Z",
          additional_dispatches: 2,
          extend_ms: 7_200_000,
        })}\n`,
        "utf8",
      );
      const deadline = Date.parse("2026-11-24T14:27:49.828Z");
      const now = deadline + 1_000;
      const run = {
        run_id: "run_abc123",
        deadline_at: "2026-11-24T14:27:49.828Z",
        budget_total: 16,
      };
      expect(extendedDeadlineOf(file, run, deadline, now)).toBe(deadline + 7_200_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("gives nothing when the grant names another run, another limit or another deadline", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-grant-"));
    try {
      const write = (id: string, patch: Record<string, unknown>): string => {
        const file = join(dir, `${id}.json`);
        writeFileSync(
          file,
          `${JSON.stringify({
            schema_version: "0.1.0",
            id,
            run_id: "run_abc123",
            approved_by: "the owner",
            source: "the words of the owner",
            note: "the run may go on",
            expires_at: new Date(Date.now() + 60_000).toISOString(),
            expected_total: 16,
            expected_deadline: "2026-11-24T14:27:49.828Z",
            additional_dispatches: 2,
            extend_ms: 7_200_000,
            ...patch,
          })}\n`,
          "utf8",
        );
        return file;
      };
      const deadline = Date.parse("2026-11-24T14:27:49.828Z");
      const now = deadline + 1_000;
      const run = {
        run_id: "run_abc123",
        deadline_at: "2026-11-24T14:27:49.828Z",
        budget_total: 16,
      };
      // Another run.
      expect(extendedDeadlineOf(write("g_other_run", { run_id: "run_other" }), run, deadline, now)).toBeNull();
      // Another budget.
      expect(extendedDeadlineOf(write("g_other_total", { expected_total: 32 }), run, deadline, now)).toBeNull();
      // Another deadline.
      expect(
        extendedDeadlineOf(write("g_other_deadline", { expected_deadline: "2026-11-24T15:00:00.000Z" }), run, deadline, now),
      ).toBeNull();
      // An expired grant.
      expect(
        extendedDeadlineOf(write("g_expired", { expires_at: new Date(now - 1_000).toISOString() }), run, deadline, now),
      ).toBeNull();
      // A grant that gives no time.
      expect(extendedDeadlineOf(write("g_no_time", { extend_ms: 0 }), run, deadline, now)).toBeNull();
      // A file that is not a grant at all.
      const broken = join(dir, "broken.json");
      writeFileSync(broken, "{not json", "utf8");
      expect(extendedDeadlineOf(broken, run, deadline, now)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
