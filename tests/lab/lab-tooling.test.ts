import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  readdirSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The lab tooling is plain ESM; the tests drive it with stand-ins only.
import {
  auditChildEnv,
  AUTHORITATIVE_BUDGET_CEILING,
  buildChildEnv,
  BudgetError,
  budgetUsage,
  capBudgetLimit,
  collectEvidenceSessionIds,
  createBudget,
  isLabRootInside,
  LAB_EXIT,
  labExitCode,
  mayRemoveLabRoot,
  parseBudget,
  recordCreatedSessions,
  reserveBudget,
  resolveLabSettings,
  verifyLabRootOnDisk,
} from "../../scripts/lib/lab-support.mjs";

const REPO_ROOT = resolve(__dirname, "..", "..");
const LAB_SCRIPT = join(REPO_ROOT, "scripts", "b1-session-binding-lab.mjs");

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "maef-lab-tooling-"));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

const now = () => "2026-11-16T00:00:00.000Z";

interface PreflightSummary {
  result: string;
  refusal: string | null;
  nativeWrite: boolean;
  nativeSessionsCreated: number;
  budget: { limit: number; used: number; created: number; reserved: number; remaining: number } | null;
  labSettings: {
    budgetCeiling: number;
    limitCapped: boolean;
    overridesIgnored: string[];
  };
  isolation: { environmentProblems: string[] };
}

/** The preflight prints its notes first and its summary last. */
function parsePreflight(stdout: string): PreflightSummary {
  const start = stdout.indexOf("{");
  return JSON.parse(stdout.slice(start)) as PreflightSummary;
}

describe("native session budget", () => {
  it("keeps the budget across run ids and does not refund a failed run", () => {
    const ledger = createBudget({ limit: 4, now: now() });
    // Run A reserves two sessions and then fails before it can create them.
    reserveBudget({ ledger, runId: "run-a", purpose: "team", count: 2, now: now() });
    expect(budgetUsage(ledger).used).toBe(2);

    // Run B has its own run id, but it shares the same ledger.
    reserveBudget({ ledger, runId: "run-b", purpose: "team", count: 2, now: now() });
    expect(budgetUsage(ledger).used).toBe(4);
    expect(budgetUsage(ledger).remaining).toBe(0);

    // A third run cannot get a slot: the failed reservations were not
    // refunded.
    expect(() =>
      reserveBudget({ ledger, runId: "run-c", purpose: "simple", count: 1, now: now() }),
    ).toThrow(BudgetError);
    expect(budgetUsage(ledger).used).toBe(4);
  });

  it("counts the sessions that were really created", () => {
    const ledger = createBudget({ limit: 4, now: now() });
    reserveBudget({ ledger, runId: "run-a", purpose: "team", count: 3, now: now() });
    recordCreatedSessions({ ledger, runId: "run-a", ids: ["ses_a", "ses_b", "ses_c"], now: now() });
    const usage = budgetUsage(ledger);
    expect(usage.used).toBe(3);
    expect(usage.created).toBe(3);
    expect(usage.reserved).toBe(0);
  });

  it("refuses a corrupt ledger instead of starting a fresh count", () => {
    const file = join(workspace, "budget.json");
    writeFileSync(file, "{not json", "utf8");
    expect(() => parseBudget(readFileSync(file, "utf8"))).toThrow(BudgetError);
    writeFileSync(file, JSON.stringify({ schemaVersion: 1, limit: 4 }), "utf8");
    expect(() => parseBudget(readFileSync(file, "utf8"))).toThrow(BudgetError);
  });

  it("collects the session ids of a failed run from its evidence", () => {
    const failedRun = {
      checks: [
        {
          name: "team initialization persists one distinct id per role",
          observed: 'ids=["ses_aaa", "ses_bbb", "ses_ccc"]',
          passed: true,
        },
      ],
      nativeCalls: [],
    };
    const successfulRun = {
      nativeSessions: { boundIds: ["ses_ddd", "ses_eee", "ses_fff", "ses_ggg"] },
      nativeCalls: [
        {
          method: "POST",
          path: "/api/session",
          response: { data: { id: "ses_hhh" } },
        },
      ],
    };
    const ids = collectEvidenceSessionIds([
      { text: JSON.stringify(failedRun) },
      { text: JSON.stringify(successfulRun) },
    ]);
    expect(new Set(ids)).toEqual(
      new Set(["ses_aaa", "ses_bbb", "ses_ccc", "ses_ddd", "ses_eee", "ses_fff", "ses_ggg", "ses_hhh"]),
    );
  });
});

describe("child environment isolation", () => {
  it("drops the credential and configuration entry points of the parent environment", () => {
    const env = buildChildEnv(
      {
        PATH: "C:\\bin",
        TEMP: "C:\\tmp",
        OPENCODE_API_KEY: "secret",
        OPENCODE_SERVER_PASSWORD: "secret",
        OPENCODE_SESSION_ID: "ses_daily",
        OPENCODE_CONFIG: "C:\\users\\daily\\config.json",
        OPENCODE_CONFIG_CONTENT: "{}",
        ANTHROPIC_API_KEY: "secret",
        GITHUB_TOKEN: "secret",
      },
      { OPENCODE_PASSWORD: "lab-secret", OPENCODE_DB: "C:\\lab\\opencode.db" },
    );
    expect(env.PATH).toBe("C:\\bin");
    expect(env.TEMP).toBe("C:\\tmp");
    expect(env.OPENCODE_PASSWORD).toBe("lab-secret");
    expect(env.OPENCODE_DB).toBe("C:\\lab\\opencode.db");
    for (const key of [
      "OPENCODE_API_KEY",
      "OPENCODE_SERVER_PASSWORD",
      "OPENCODE_SESSION_ID",
      "OPENCODE_CONFIG",
      "OPENCODE_CONFIG_CONTENT",
      "ANTHROPIC_API_KEY",
      "GITHUB_TOKEN",
    ]) {
      expect(env[key]).toBeUndefined();
    }
    expect(auditChildEnv(env, ["OPENCODE_PASSWORD"])).toEqual([]);
  });

  it("reports a credential entry that was not allowed", () => {
    const problems = auditChildEnv({ OPENCODE_API_KEY: "secret" }, []);
    // The key is both credential shaped and a known native authentication
    // entry point: both are reported.
    expect(problems.length).toBe(2);
    expect(problems.some((problem) => problem.includes("OPENCODE_API_KEY"))).toBe(true);
  });
});

describe("cleanup boundary", () => {
  it("accepts only the resolved path of the current run", () => {
    const root = "F:\\projects\\MAEF";
    const runId = "2026-11-16T10-00-00-000Z-abc123";
    expect(
      isLabRootInside({
        root,
        labRoot: `${root}\\build\\b1-session-binding-lab\\${runId}`,
        runId,
      }),
    ).toBe(true);
    expect(
      isLabRootInside({
        root,
        labRoot: `${root}\\build\\b1-session-binding-lab\\other-run`,
        runId,
      }),
    ).toBe(false);
    expect(
      isLabRootInside({
        root,
        labRoot: "C:\\Users\\someone\\Documents",
        runId,
      }),
    ).toBe(false);
  });
});

describe("exit codes", () => {
  it("never reports a failed check or an unconfirmed cleanup as a success", () => {
    expect(labExitCode({ failedChecks: 0, unconfirmedProcesses: 0, labRootRemoved: true })).toBe(LAB_EXIT.ok);
    expect(labExitCode({ failedChecks: 2, unconfirmedProcesses: 0, labRootRemoved: true })).toBe(LAB_EXIT.checksFailed);
    expect(labExitCode({ failedChecks: 0, unconfirmedProcesses: 1, labRootRemoved: true })).toBe(LAB_EXIT.cleanupUnconfirmed);
    expect(labExitCode({ failedChecks: 0, unconfirmedProcesses: 0, labRootRemoved: false })).toBe(LAB_EXIT.cleanupUnconfirmed);
    expect(labExitCode({ refused: true })).toBe(LAB_EXIT.refused);
  });
});

describe("the lab script refuses to write natively when the budget is spent", () => {
  it("exits non-zero and creates no native session when the budget is exhausted", () => {
    const evidenceDir = join(workspace, "evidence");
    const budgetFile = join(evidenceDir, "budget.json");
    mkdirSync(evidenceDir, { recursive: true });
    const ledger = createBudget({ limit: 4, now: now() });
    for (let index = 0; index < 4; index += 1) {
      ledger.entries.push({
        kind: "created",
        id: `ses_spent${index}`,
        runId: "earlier-run",
        purpose: "earlier run",
        at: now(),
      });
    }
    writeFileSync(budgetFile, JSON.stringify(ledger, null, 2), "utf8");

    const result = spawnSync(process.execPath, [LAB_SCRIPT, "--preflight"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        MAEF_LAB_EVIDENCE_DIR: evidenceDir,
        MAEF_LAB_BUDGET_FILE: budgetFile,
      },
    });
    expect(result.status).toBe(LAB_EXIT.refused);
    const preflight = readdirSync(evidenceDir).filter((name) => name.endsWith(".preflight.json"));
    expect(preflight.length).toBe(1);
    const parsed = JSON.parse(readFileSync(join(evidenceDir, preflight[0]!), "utf8"));
    expect(parsed.result).toBe("preflight-refused");
    expect(parsed.nativeSessionsCreated).toBe(0);
    expect(parsed.nativeWrite).toBe(false);
    expect(parsed.refusal).toContain("budget");
  });

  it("exits non-zero when the budget ledger is corrupt", () => {
    const evidenceDir = join(workspace, "evidence");
    const budgetFile = join(evidenceDir, "budget.json");
    mkdirSync(evidenceDir, { recursive: true });
    writeFileSync(budgetFile, "{not json", "utf8");
    const result = spawnSync(process.execPath, [LAB_SCRIPT, "--preflight"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        MAEF_LAB_EVIDENCE_DIR: evidenceDir,
        MAEF_LAB_BUDGET_FILE: budgetFile,
      },
    });
    expect(result.status).toBe(LAB_EXIT.refused);
    const preflight = JSON.parse(result.stdout);
    expect(preflight.result).toBe("preflight-refused");
    expect(preflight.refusal).toContain("budget");
    expect(preflight.nativeSessionsCreated).toBe(0);
  });

  it("allows a preflight when the budget is untouched and writes no native session", () => {
    const evidenceDir = join(workspace, "evidence");
    const budgetFile = join(evidenceDir, "budget.json");
    mkdirSync(evidenceDir, { recursive: true });
    // An existing, readable ledger is used as it is: a preflight never
    // rewrites a budget that already exists.
    writeFileSync(
      budgetFile,
      JSON.stringify(createBudget({ limit: 4, now: now() }), null, 2),
      "utf8",
    );
    const result = spawnSync(process.execPath, [LAB_SCRIPT, "--preflight"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        MAEF_LAB_EVIDENCE_DIR: evidenceDir,
        MAEF_LAB_BUDGET_FILE: budgetFile,
      },
    });
    expect(result.status).toBe(LAB_EXIT.ok);
    const parsed = JSON.parse(readFileSync(budgetFile, "utf8"));
    expect(parsed.entries).toEqual([]);
    const preflight = JSON.parse(
      readFileSync(join(evidenceDir, readdirSync(evidenceDir).find((name) => name.endsWith(".preflight.json"))!), "utf8"),
    );
    expect(preflight.result).toBe("preflight-ok");
    expect(preflight.nativeWrite).toBe(false);
    expect(preflight.nativeSessionsCreated).toBe(0);
    expect(preflight.isolation.environmentProblems).toEqual([]);
  });
});

describe("the cleanup boundary is checked on disk, not only in the string", () => {
  const runId = "2026-11-16T10-00-00-000Z-abc123";

  function labPath(root: string): string {
    return join(root, "build", "b1-session-binding-lab", runId);
  }

  it("verifies a real lab directory inside the project", () => {
    const root = join(workspace, "project");
    mkdirSync(labPath(root), { recursive: true });
    const verification = verifyLabRootOnDisk({ root, labRoot: labPath(root), runId });
    expect(verification.ok).toBe(true);
    expect(verification.reason).toBeNull();
    expect(verification.realPath).toBeTruthy();
  });

  it("refuses to delete when the lab directory is a link to another place", () => {
    const root = join(workspace, "project");
    const outside = join(workspace, "outside");
    mkdirSync(outside, { recursive: true });
    mkdirSync(join(root, "build", "b1-session-binding-lab"), { recursive: true });
    // A junction resolves to another directory: the string comparison still
    // passes, the on-disk check must not.
    symlinkSync(outside, labPath(root), "junction");
    const verification = verifyLabRootOnDisk({ root, labRoot: labPath(root), runId });
    expect(verification.ok).toBe(false);
    expect(verification.reason).toContain("link");
  });

  it("refuses to delete when the lab parent is a link", () => {
    const root = join(workspace, "project");
    const outside = join(workspace, "outside");
    mkdirSync(outside, { recursive: true });
    mkdirSync(join(root, "build"), { recursive: true });
    symlinkSync(outside, join(root, "build", "b1-session-binding-lab"), "junction");
    const verification = verifyLabRootOnDisk({ root, labRoot: labPath(root), runId });
    expect(verification.ok).toBe(false);
    expect(verification.reason).toContain("link");
  });

  it("refuses to delete a path that is not the directory of this run", () => {
    const root = join(workspace, "project");
    mkdirSync(labPath(root), { recursive: true });
    const verification = verifyLabRootOnDisk({
      root,
      labRoot: labPath(root),
      runId: "another-run",
    });
    expect(verification.ok).toBe(false);
  });

  it("keeps the data when a self-started process did not confirm its exit", () => {
    expect(
      mayRemoveLabRoot({ pathVerified: true, unconfirmedProcesses: [] }).allowed,
    ).toBe(true);
    const refused = mayRemoveLabRoot({
      pathVerified: true,
      unconfirmedProcesses: [{ label: "native runtime A", stopped: false }],
    });
    expect(refused.allowed).toBe(false);
    expect(refused.reason).toContain("native runtime A");
    const unverified = mayRemoveLabRoot({ pathVerified: false, unconfirmedProcesses: [] });
    expect(unverified.allowed).toBe(false);
    expect(unverified.reason).toContain("not verified");
  });
});

describe("a normal run cannot swap the ledger or raise the limit", () => {
  it("ignores the environment overrides outside the non-native mode", () => {
    const settings = resolveLabSettings({
      env: {
        MAEF_LAB_EVIDENCE_DIR: join(workspace, "elsewhere"),
        MAEF_LAB_BUDGET_FILE: join(workspace, "elsewhere", "budget.json"),
        MAEF_LAB_BUDGET_LIMIT: "99",
      },
      root: join(workspace, "project"),
      preflight: false,
    });
    expect(settings.evidenceDir).toBe(
      join(workspace, "project", ".sop", "evidence", "b1-session-binding"),
    );
    expect(settings.budgetFile).toBe(
      join(workspace, "project", ".sop", "evidence", "b1-session-binding", "budget.json"),
    );
    expect(settings.limit).toBe(AUTHORITATIVE_BUDGET_CEILING);
    expect(settings.overridesIgnored).toEqual([
      "MAEF_LAB_EVIDENCE_DIR",
      "MAEF_LAB_BUDGET_FILE",
      "MAEF_LAB_BUDGET_LIMIT",
    ]);
  });

  it("caps a configured limit to the authoritative ceiling", () => {
    const capped = capBudgetLimit({ requested: 99 });
    expect(capped.limit).toBe(AUTHORITATIVE_BUDGET_CEILING);
    expect(capped.capped).toBe(true);
    const smaller = capBudgetLimit({ requested: 2 });
    expect(smaller.limit).toBe(2);
    expect(smaller.capped).toBe(false);
  });

  it("caps the limit of a ledger that claims more than the ceiling", () => {
    const evidenceDir = join(workspace, "evidence");
    const budgetFile = join(evidenceDir, "budget.json");
    mkdirSync(evidenceDir, { recursive: true });
    const ledger = createBudget({ limit: 99, now: now() });
    writeFileSync(budgetFile, JSON.stringify(ledger, null, 2), "utf8");
    const result = spawnSync(process.execPath, [LAB_SCRIPT, "--preflight"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        MAEF_LAB_EVIDENCE_DIR: evidenceDir,
        MAEF_LAB_BUDGET_FILE: budgetFile,
        MAEF_LAB_BUDGET_LIMIT: "99",
      },
    });
    expect(result.status).toBe(LAB_EXIT.ok);
    const preflight = parsePreflight(result.stdout);
    expect(preflight.budget.limit).toBe(AUTHORITATIVE_BUDGET_CEILING);
    expect(preflight.labSettings.limitCapped).toBe(true);
  });

  it("writes the refusal of a normal run to the authoritative directory, not to the configured one", () => {
    // The script is copied into a temporary project root: its authoritative
    // evidence directory is the copy, so the real project is not touched.
    const copiedRoot = join(workspace, "copied-project");
    const copiedScripts = join(copiedRoot, "scripts");
    mkdirSync(join(copiedScripts, "lib"), { recursive: true });
    copyFileSync(LAB_SCRIPT, join(copiedScripts, "b1-session-binding-lab.mjs"));
    copyFileSync(
      join(REPO_ROOT, "scripts", "lib", "lab-support.mjs"),
      join(copiedScripts, "lib", "lab-support.mjs"),
    );
    const authoritative = join(copiedRoot, ".sop", "evidence", "b1-session-binding");
    mkdirSync(authoritative, { recursive: true });
    const spent = createBudget({ limit: AUTHORITATIVE_BUDGET_CEILING, now: now() });
    for (let index = 0; index < AUTHORITATIVE_BUDGET_CEILING; index += 1) {
      spent.entries.push({
        kind: "created",
        id: `ses_spent${index}`,
        runId: "earlier-run",
        purpose: "earlier run",
        at: now(),
      });
    }
    writeFileSync(join(authoritative, "budget.json"), JSON.stringify(spent, null, 2), "utf8");
    const ignoredEvidence = join(workspace, "ignored-evidence");

    const result = spawnSync(process.execPath, [join(copiedScripts, "b1-session-binding-lab.mjs")], {
      cwd: copiedRoot,
      encoding: "utf8",
      env: {
        ...process.env,
        MAEF_LAB_EVIDENCE_DIR: ignoredEvidence,
        MAEF_LAB_BUDGET_FILE: join(ignoredEvidence, "budget.json"),
        MAEF_LAB_BUDGET_LIMIT: "99",
      },
    });
    expect(result.status).toBe(LAB_EXIT.refused);
    // The configured directory was not used at all.
    expect(existsSync(ignoredEvidence)).toBe(false);
    // The refusal was recorded in the authoritative directory of the project.
    const failures = readdirSync(authoritative).filter((name) => name.endsWith(".failed.json"));
    expect(failures.length).toBe(1);
    const failure = JSON.parse(readFileSync(join(authoritative, failures[0]!), "utf8"));
    expect(failure.result).toBe("refused");
    expect(failure.labSettings.overridesIgnored).toContain("MAEF_LAB_EVIDENCE_DIR");
    expect(failure.labSettings.budgetCeiling).toBe(AUTHORITATIVE_BUDGET_CEILING);
  });
});
