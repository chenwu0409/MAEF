import { mkdtempSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { efficiencyStats } from "../src/efficiency-stats.js";

interface Event { seq: number; kind: string; detail: string; created_at: string }

function event(seq: number, kind: string, created_at: string, detail: Record<string, unknown> = {}): Event {
  return { seq, kind, created_at, detail: JSON.stringify(detail) };
}

function evidenceDir(events: Event[]): string {
  const dir = mkdtempSync(join(tmpdir(), "maef-efficiency-"));
  writeFileSync(join(dir, "dump-events.json"), JSON.stringify(events), "utf8");
  return dir;
}

const at = (seconds: number): string => new Date(Date.parse("2026-01-01T00:00:00Z") + seconds * 1000).toISOString();

function ledger(): Event[] {
  return [
    event(1, "run.started", at(0), { run_id: "run_fixture" }),
    event(2, "dispatch.prepared", at(1), { dispatch_id: "d1" }),
    event(3, "dispatch.sent", at(2), { dispatch_id: "d1" }),
    event(4, "dispatch.updated", at(12), { dispatch_id: "d1", status: "rejected" }),
    event(5, "answer.repair_requested", at(12), { dispatch_id: "d1" }),
    event(6, "dispatch.prepared", at(13), { dispatch_id: "d2" }),
    event(7, "dispatch.sent", at(14), { dispatch_id: "d2" }),
    event(8, "dispatch.updated", at(44), { dispatch_id: "d2", status: "completed" }),
    event(9, "report.accepted", at(44), { dispatch_id: "d2" }),
    event(10, "run.completed", at(50), { run_id: "run_fixture" }),
  ];
}

describe("the efficiency statistics of a round", () => {
  it("reads the phases out of the event ledger and names their source", () => {
    const stats = efficiencyStats({ evidenceDir: evidenceDir(ledger()) });
    expect(stats.ok).toBe(true);
    expect(stats.run_id).toBe("run_fixture");
    expect(stats.wall_clock_ms).toBe(50_000);
    const phase = (name: string) => stats.phases.find((entry) => entry.phase === name);
    expect(phase("team_execution")?.ms).toBe(30_000);
    expect(phase("waiting")?.ms).toBe(12_000);
    expect(phase("correction")?.ms).toBe(2_000);
    expect(phase("wrap_up")?.ms).toBe(6_000);
    expect(phase("material_write_span_before_run")?.known).toBe(false);
    expect(phase("material_write_span_during_run")?.known).toBe(false);
    expect(phase("recovery")?.known).toBe(false);
  });

  it("counts the dispatches as dispatches and never as tokens", () => {
    const stats = efficiencyStats({ evidenceDir: evidenceDir(ledger()) });
    expect(stats.dispatch_counts.sent).toBe(2);
    expect(stats.dispatch_counts.completed).toBe(1);
    expect(stats.dispatch_counts.rejected).toBe(1);
    expect(stats.answer_counts.repair_requested).toBe(1);
    expect(stats.answer_counts.report_accepted).toBe(1);
    expect(stats.counts_note).toContain("not a number of tokens");
  });

  it("marks a phase without evidence as unknown instead of zero", () => {
    const stats = efficiencyStats({ evidenceDir: evidenceDir(ledger()) });
    const recovery = stats.phases.find((entry) => entry.phase === "recovery");
    expect(recovery?.known).toBe(false);
    expect(recovery?.ms).toBeNull();
    expect(recovery?.note).toContain("no pause event");
  });

  it("measures the recovery between a pause and the resume that follows it", () => {
    const events = [
      event(1, "run.started", at(0), { run_id: "run_fixture" }),
      event(2, "run.paused", at(10)),
      event(3, "run.resumed", at(110)),
      event(4, "run.completed", at(120), { run_id: "run_fixture" }),
    ];
    const stats = efficiencyStats({ evidenceDir: evidenceDir(events) });
    const recovery = stats.phases.find((entry) => entry.phase === "recovery");
    expect(recovery?.known).toBe(true);
    expect(recovery?.ms).toBe(100_000);
    expect(recovery?.from).toContain("run.paused");
    expect(recovery?.to).toContain("run.resumed");
  });

  it("says that the span of a recovery is unknown when the resume is missing", () => {
    const events = [
      event(1, "run.started", at(0), { run_id: "run_fixture" }),
      event(2, "run.paused", at(10)),
    ];
    const stats = efficiencyStats({ evidenceDir: evidenceDir(events) });
    const recovery = stats.phases.find((entry) => entry.phase === "recovery");
    expect(recovery?.known).toBe(false);
    expect(recovery?.ms).toBeNull();
    expect(recovery?.note).toContain("unknown");
  });

  it("calls a write span a write span and not the time that anybody worked", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-efficiency-pkg-"));
    mkdirSync(join(dir, "spec"), { recursive: true });
    mkdirSync(join(dir, "config"), { recursive: true });
    const spec = join(dir, "spec", "round-spec.json");
    const config = join(dir, "config", "work-loop.config.json");
    writeFileSync(spec, "{}", "utf8");
    writeFileSync(config, "{}", "utf8");
    // The materials were written before the round started.
    const before = new Date(Date.parse("2025-12-31T23:00:00Z"));
    utimesSync(spec, before, before);
    utimesSync(config, before, before);
    const stats = efficiencyStats({ evidenceDir: evidenceDir(ledger()), packageRoot: dir });
    const preparation = stats.phases.find((entry) => entry.phase === "material_write_span_before_run");
    expect(preparation?.known).toBe(true);
    expect(preparation?.count).toBe(2);
    expect(preparation?.note).toContain("WRITE SPAN");
    expect(preparation?.note).not.toContain("the time the host spent");
    const activity = stats.phases.find((entry) => entry.phase === "material_write_span_during_run");
    expect(activity?.known).toBe(false);
    expect(activity?.count).toBe(0);
  });

  it("says that the phases overlap and that they are not added up", () => {
    const stats = efficiencyStats({ evidenceDir: evidenceDir(ledger()) });
    expect(stats.phases_note).toContain("not a partition");
    const correction = stats.phases.find((entry) => entry.phase === "correction");
    expect(correction?.from).toContain("answer.repair_requested");
    expect(correction?.to).toContain("dispatch.sent");
    expect(correction?.overlaps).toContain("waiting");
    expect(correction?.note).toContain("NOT the duration of the repair");
  });

  it("refuses a round whose ledger cannot be read", () => {
    const dir = mkdtempSync(join(tmpdir(), "maef-efficiency-empty-"));
    const stats = efficiencyStats({ evidenceDir: dir });
    expect(stats.ok).toBe(false);
    expect(stats.phases).toEqual([]);
  });
});
