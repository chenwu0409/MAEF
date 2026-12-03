/**
 * The self-check of the machine: what is missing before a round starts.
 *
 * The host used to find out what the machine lacks by starting a round
 * and reading the refusal. The refusal is a good answer and a slow one:
 * the round had already written some of its materials, and the host had
 * to read the failure to learn that a path was wrong.
 *
 * This module answers the same question without starting anything. It
 * reads the installation, the data root, the installation of the runtime
 * and the names of the environment variables — and **only the names** of
 * the variables. The value of a credential is never read, never copied
 * and never printed: a name is not a secret, and a doctor that prints a
 * secret is a doctor that leaks it into a log.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { defaultRuntimeRoot, repositoryRoot } from "../../maef-runner/dist/index.js";
import { QUOTA_ROUTES } from "./quota-endpoints.js";
import { FACT_MANIFEST_PATH, readKnowledgePreFlight } from "./knowledge-preflight.js";
import { findNativeBinary } from "./round-identity.js";

/** One check of the machine. */
export interface DoctorCheck {
  readonly id: string;
  readonly title: string;
  readonly ok: boolean;
  readonly detail: string;
}

/** The whole self-check. */
export interface DoctorReading {
  readonly ok: boolean;
  readonly checks: readonly DoctorCheck[];
  /** The checks that did not pass. */
  readonly problems: readonly string[];
  /** The names of the environment variables of the credentials. */
  readonly credential_env_names: readonly string[];
}

function checkFile(root: string, relative: string): boolean {
  try {
    return statSync(join(root, relative)).isFile();
  } catch {
    return false;
  }
}

/**
 * Read the self-check of the machine.
 *
 * Nothing is written and nothing is started. The only thing that is read
 * besides the files is the **presence** of the environment variables that
 * hold the credentials: the doctor says which variables the round needs
 * and which of them the machine has. Their values never leave the
 * process that holds them.
 */
export function readDoctor(options?: {
  readonly projectDir?: string | undefined;
  readonly runtimeRoot?: string | undefined;
  readonly installRoot?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}): DoctorReading {
  const env = options?.env ?? process.env;
  const installRoot = options?.installRoot ?? repositoryRoot();
  const runtimeRoot = options?.runtimeRoot ?? defaultRuntimeRoot();
  const checks: DoctorCheck[] = [];

  checks.push({
    id: "node",
    title: "the program that runs the command",
    ok: typeof process.version === "string" && process.version !== "",
    detail: `node ${process.version}`,
  });

  const installParts: [string, string][] = [
    ["templates/rounds/morgan-led-instructions.md", "the instructions that are injected into the roles"],
    ["templates/rounds/morgan-led-task.md", "the task book of a round"],
    ["policies/coding-team.json", "the one editable asset of the three roles"],
    ["schemas/work-loop-intent.schema.json", "the contract of the root protocol"],
  ];
  for (const [relative, why] of installParts) {
    const ok = checkFile(installRoot, relative);
    checks.push({
      id: `install:${relative}`,
      title: `the installation holds ${relative}`,
      ok,
      detail: ok ? `${installRoot} (${why})` : `missing: ${join(installRoot, relative)} (${why})`,
    });
  }

  const nativeBinary = findNativeBinary({ installRoot, env });
  checks.push({
    id: "native_binary",
    title: "the installation of the runtime",
    ok: nativeBinary !== null,
    detail:
      nativeBinary === null
        ? "not found: name it with MAEF_OPENCODE_BINARY or install the @opencode/cli package"
        : nativeBinary,
  });

  checks.push({
    id: "runtime_root",
    title: "the data root of the machine",
    ok: true,
    detail: existsSync(runtimeRoot)
      ? runtimeRoot
      : `${runtimeRoot} (it does not exist yet; the first round creates it)`,
  });

  // The names of the variables that hold the credentials. The values are
  // never read: the doctor only says whether the machine has the variable.
  const credentialNames = QUOTA_ROUTES.map((route) => route.credentialEnv);
  for (const route of QUOTA_ROUTES) {
    const present = typeof env[route.credentialEnv] === "string" && env[route.credentialEnv] !== "";
    checks.push({
      id: `credential:${route.credentialEnv}`,
      title: `the variable that holds the credential of ${route.providerId}`,
      ok: present,
      detail: present
        ? `${route.credentialEnv} is set (the value is not read and not printed)`
        : `${route.credentialEnv} is not set`,
    });
  }

  if (options?.projectDir !== undefined && options.projectDir !== "") {
    const projectDir = options.projectDir;
    checks.push({
      id: "project_dir",
      title: "the directory of the business",
      ok: existsSync(projectDir),
      detail: existsSync(projectDir) ? projectDir : `missing: ${projectDir}`,
    });
    const ledger = join(projectDir, ".sop", "tasks.json");
    checks.push({
      id: "task_ledger",
      title: "the ledger of the cards of the project",
      ok: existsSync(ledger),
      detail: existsSync(ledger) ? ledger : `missing: ${ledger}`,
    });
    const grants = join(projectDir, "maef", "standing-grants.json");
    const grantsThere = existsSync(grants);
    checks.push({
      id: "standing_grant",
      title: "the standing grant of the owner",
      ok: grantsThere,
      detail: grantsThere
        ? grants
        : `missing: ${grants} (name the grant with --profile when the round starts)`,
    });
    // The knowledge of the project: the manifest of the facts and the
    // sources it names. A fact whose source changed under the same
    // version is not the fact that was approved, and the round that
    // found it out in the middle of the round had already spent its
    // budget.
    const knowledge = readKnowledgePreFlight(projectDir);
    checks.push({
      id: "knowledge",
      title: "the knowledge of the project holds what its manifest declares",
      ok: knowledge.manifest_present ? knowledge.ok : true,
      detail: knowledge.manifest_present
        ? knowledge.ok
          ? `${knowledge.facts} facts checked against ${FACT_MANIFEST_PATH}`
          : knowledge.problems.map((entry) => entry.detail).join("; ")
        : `the project holds no manifest of facts (${FACT_MANIFEST_PATH}); the round runs without declared facts`,
    });
  }

  const problems = checks.filter((check) => !check.ok).map((check) => `${check.title}: ${check.detail}`);
  return {
    ok: problems.length === 0,
    checks,
    problems,
    credential_env_names: credentialNames,
  };
}

/** A short human reading of the self-check. */
export function renderDoctor(reading: DoctorReading): string {
  const lines: string[] = [];
  lines.push(reading.ok ? "机器自检：没有缺项。" : `机器自检：缺 ${reading.problems.length} 项。`);
  for (const check of reading.checks) {
    lines.push(`  [${check.ok ? "齐" : "缺"}] ${check.title}：${check.detail}`);
  }
  lines.push("凭据只报变量名，不读值；本命令不启动任何东西，也不改任何文件。");
  lines.push("开轮的入口：maef work-loop round-start（顺序与理由见 maef harness contract）。");
  return `${lines.join("\n")}\n`;
}

/** The configuration of the owner, read to see which providers it names. */
export function readOwnerProviderNames(env: NodeJS.ProcessEnv): readonly string[] {
  const home = env["USERPROFILE"] ?? env["HOME"];
  if (home === undefined || home === "") return [];
  const file = join(home, ".config", "opencode", "opencode.json");
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return [];
    const providers = (parsed as Record<string, unknown>)["providers"];
    if (typeof providers !== "object" || providers === null) return [];
    return Object.keys(providers as Record<string, unknown>).sort();
  } catch {
    return [];
  }
}
