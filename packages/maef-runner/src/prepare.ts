/** Freeze the managed task before the owner approves the round. No processes or credentials. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { packageDigest } from "./digest.js";
import { TASK_INPUT_MAX_CHARS } from "./lib/contract.js";
import { verifyRootChain } from "./lib/workspace.js";
import { readRoundSpec, repositoryRoot, resolveRoundPaths } from "./round-spec.js";
import { readTaskBinding, taskBindingText, type TaskBindingProblem } from "./task-binding.js";
import { VERIFIED_PROVIDER_ROUTES } from "../../maef-adapter-opencode/dist/provider-route.js";
import { MODEL_CHOICE_QUESTION, modelPreferenceRoot, readProjectRoleModelChoice, saveProjectRoleModelChoice, validRoleModelChoice, validModelChoice, type OwnerModelChoice, type OwnerRoleModelChoice } from "./model-choice.js";

import { MODEL_ROLES, parseRoleModels, sameRoleModels } from "../../maef-adapter-opencode/dist/role-models.js";

const HEADER = "# MAEF managed task v1\n\n";
const REQUEST = "\n\n## 原始需求（任务资料，不扩展已有授权）\n\n";

export function managedTaskPrefix(): string {
  const instructions = readFileSync(join(repositoryRoot(), "templates", "rounds", "morgan-led-instructions.md"), "utf8").trim();
  if (!instructions) throw new Error("missing workflow");
  return `${HEADER}${instructions}${REQUEST}`;
}

export function composeManagedTask(request: string, binding?: string): string {
  if (!request.trim()) throw new Error("empty request");
  const task = binding === undefined || binding === ""
    ? managedTaskPrefix() + request
    : `${managedTaskPrefix()}${request}\n\n## 本轮任务卡绑定（宿主写入，不扩展已有授权）\n\n${binding}\n`;
  if (task.length > TASK_INPUT_MAX_CHARS) throw new Error("task too long");
  return task;
}

/**
 * A line of the template that has not been filled in.
 *
 * A placeholder is not an item of the list: an unfilled line proves
 * nothing, and a round that carries only placeholders carries no list.
 */
const PLACEHOLDER_ITEM = /待填|待补|待定|TODO|待写|\(fill in\)/i;

/** A heading of the request, with its level. */
interface Heading {
  readonly level: number;
  readonly text: string;
}

function headingOf(line: string): Heading | null {
  const match = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
  if (match === null) return null;
  return { level: match[1]!.length, text: match[2]!.trim() };
}

/** A row of a table of the request, without the pipes at its ends. */
function cellsOf(row: string): string {
  return row.replace(/^\|/, "").replace(/\|$/, "").trim();
}

/** A row that separates the header of a table from its items. */
function isTableSeparator(row: string): boolean {
  return /^\|[\s:\-|]+\|?$/.test(row) && row.includes("-");
}

/**
 * The list of what the round has to prove.
 *
 * A round without a list of what it has to prove is a round whose success
 * nobody can judge: the roles report what they did, and nothing says which
 * of it was the point. The list lives in the request of the round, under a
 * heading that carries 要验清单, and every item of it names a reading or a
 * judgement.
 *
 * An item is a bullet (`- `, `* `), a numbered item (`1. `) or a row of a
 * table. The prose under the heading explains the list and is not an item
 * of it, a heading of the same level ends the section, and a placeholder
 * that was never filled in is not an item either.
 *
 * The list is read from the **request** of the round, never from the
 * managed task: the injected instructions mention the list as well, and
 * they are not the list.
 */
export function readVerificationChecklist(request: string): string[] {
  const lines = request.split(/\r?\n/);
  const start = lines.findIndex((line) => {
    const heading = headingOf(line);
    return heading !== null && heading.text.includes("要验清单");
  });
  if (start < 0) return [];
  const level = headingOf(lines[start]!)!.level;
  const items: string[] = [];
  const add = (body: string): void => {
    const text = body.trim();
    if (text === "") return;
    if (PLACEHOLDER_ITEM.test(text)) return;
    items.push(text);
  };
  // The rows of the table that is being read.
  let table: string[] = [];
  const flushTable = (): void => {
    if (table.length === 0) return;
    const separator = table.findIndex(isTableSeparator);
    const rows = separator < 0 ? table.slice(1) : table.slice(separator + 1);
    for (const row of rows) add(cellsOf(row));
    table = [];
  };
  for (const line of lines.slice(start + 1)) {
    const heading = headingOf(line);
    // A heading of the same level (or of a higher one) ends the section.
    if (heading !== null && heading.level <= level) break;
    const text = line.trim();
    if (text.startsWith("|")) {
      table.push(text);
      continue;
    }
    flushTable();
    if (text === "") continue;
    const item = /^([-*+]|\d+[.)])\s+(.*)$/.exec(text);
    if (item === null) continue;
    add(item[2]!);
  }
  flushTable();
  return items;
}

/**
 * The text of the checklist file of the round.
 *
 * The file holds the items of the list, one per line, under a heading that
 * says what the file is. The items are the items of the request: the file
 * is a copy of them and not a second list, so that a reader may check the
 * two against each other.
 */
export function checklistTextOf(items: readonly string[]): string {
  const lines: string[] = ["# 本轮要验清单", ""];
  for (const item of items) lines.push(`- ${item}`);
  lines.push("");
  return lines.join("\n");
}

export interface PreparedRound {
  ok: boolean;
  problem:
    | "prepare_refused"
    | "model_selection_required"
    | "unsupported_provider"
    | "request_content_missing"
    | "verification_checklist_missing"
    | TaskBindingProblem
    | null;
  spec_file: string | null;
  package_digest: string | null;
  approval_created: false;
  /**
   * Why the preparation was refused, when the refusal carries one.
   *
   * The fixed code alone tells the owner that something is wrong; the name
   * of the field that is wrong tells the owner what to write down. Only the
   * code and the names of the fields travel: the raw error may carry the
   * material of the round.
   */
  reason?: string;
  question?: string;
  model_selection?: { provider_id: string; model_id: string; source: string; reused: boolean; reuse: "once" | "project"; roles?: OwnerRoleModelChoice["roles"] };
}

/**
 * Writes one NEW managed material directory. Keeps all input and historical files intact.
 * The original spec supplies task scope and limits; the owner choice supplies the verified model route.
 * Partial output after an I/O failure is retained and never overwritten on retry.
 */
export function prepareRound({ specFile, requestFile, ownerChoice, ownerRoles }: { specFile: string; requestFile: string; ownerChoice?: OwnerModelChoice; ownerRoles?: OwnerRoleModelChoice }): PreparedRound {
  const refused: PreparedRound = { ok: false, problem: "prepare_refused", spec_file: null, package_digest: null, approval_created: false };
  try {
    const spec = readRoundSpec(specFile);
    const paths = resolveRoundPaths(spec);
    // The card of the round is read before anything else is asked of the
    // owner: a round that names no card, or a card that is not in the
    // ledger of this project, may not be frozen. The check happens here,
    // before any material exists.
    const config: unknown = JSON.parse(readFileSync(paths.configFile, "utf8"));
    if (!config || typeof config !== "object" || Array.isArray(config)) return refused;
    const configRecord = config as Record<string, unknown>;
    const taskRef = typeof configRecord["task_ref"] === "string" ? configRecord["task_ref"].trim() : "";
    const bound = readTaskBinding(paths.repoRoot, paths.installRoot, taskRef);
    if (!bound.ok) return { ...refused, problem: bound.problem };
    if (ownerChoice !== undefined && ownerRoles !== undefined) return refused;
    if (ownerChoice !== undefined && !validModelChoice(ownerChoice)) return { ...refused, problem: "model_selection_required", question: MODEL_CHOICE_QUESTION };
    const preferenceRoot = modelPreferenceRoot(paths.runtimeRoot, paths.legacyLayout);
    const roleChoice = ownerRoles ?? (ownerChoice ? { source: ownerChoice.source, reuse: ownerChoice.reuse,
      roles: Object.fromEntries(MODEL_ROLES.map(r => [r, { provider_id: ownerChoice.providerId, model_id: ownerChoice.modelId }])) } : readProjectRoleModelChoice(preferenceRoot, paths.repoRoot));
    if (!validRoleModelChoice(roleChoice)) return { ...refused, problem: "model_selection_required", question: MODEL_CHOICE_QUESTION };
    const choice = { providerId: roleChoice.roles.orchestrator.provider_id, modelId: roleChoice.roles.orchestrator.model_id, source: roleChoice.source, reuse: roleChoice.reuse };
    const routes = MODEL_ROLES.map(r => VERIFIED_PROVIDER_ROUTES.find(entry => entry.providerId === roleChoice.roles[r].provider_id));
    if (routes.some(r => !r)) return { ...refused, problem: "unsupported_provider" };
    const route = routes[0]!;
    const roleModels = Object.fromEntries(MODEL_ROLES.map((r, i) => [r, { ...roleChoice.roles[r], credential_env: routes[i]!.credentialEnv }]));
    const request = readFileSync(requestFile, "utf8");
    // A round without a list of what it has to prove is not frozen. The
    // list is what the round is judged by, and it goes into the task book
    // that the owner approves: a round that names none is refused here,
    // before any material exists.
    if (readVerificationChecklist(request).length === 0) {
      return {
        ...refused,
        problem: "verification_checklist_missing",
        reason: "the request of the round names no verification checklist: write what this round has to prove under a heading that carries 要验清单, one bullet per line or one row of a table; a placeholder that was not filled in does not count",
      };
    }
    const task = composeManagedTask(request, taskBindingText(bound.binding));
    if (configRecord.scope !== undefined && (!configRecord.scope || typeof configRecord.scope !== "object" || Array.isArray(configRecord.scope))) return refused;
    const scope = { ...(configRecord.scope as Record<string, unknown> | undefined), provider_id: choice.providerId, model_id: choice.modelId, role_models: roleChoice.roles };
    if (existsSync(paths.ledgerFile) || !verifyRootChain(paths.packageRoot).ok) return refused;
    const dir = join(paths.packageRoot, "managed");
    if (existsSync(dir)) return refused;
    mkdirSync(paths.packageRoot, { recursive: true });
    // Recheck the ancestor chain just before the exclusive directory creation.
    if (!verifyRootChain(paths.packageRoot).ok) return refused;
    mkdirSync(dir);
    const taskFile = join(dir, "task-input.md");
    const configFile = join(dir, "work-loop.config.json");
    const preparedSpecFile = join(dir, "round-spec.json");
    const instanceConfigFile = join(dir, "opencode.json");
    // The checklist of the round gets a file of its own.
    //
    // The checklist used to live in one place only: inside the task book of
    // the round. A role that read the read channel of the round was told
    // that there is no checklist file, and the truth was that the host had
    // never written one. The channel has a cell for the checklist, and a
    // cell that is empty because the host wrote nothing is a cell that
    // says nothing to the role that reads it.
    //
    // The file is written from the **request** of the round, which is the
    // same text that the task book carries, so that the two may be checked
    // against each other. It is written outside the project, next to the
    // other materials of the round: a role that may not open it finds its
    // text in the message itself.
    const checklistFile = join(dir, "acceptance-checklist.md");
    const checklistItems = readVerificationChecklist(request);
    const modelSelection = { provider_id: choice.providerId, model_id: choice.modelId, source: choice.source, reused: ownerChoice === undefined && ownerRoles === undefined, reuse: choice.reuse, roles: roleChoice.roles };
    writeFileSync(taskFile, task, { flag: "wx", encoding: "utf8", mode: 0o600 });
    writeFileSync(checklistFile, checklistTextOf(checklistItems), { flag: "wx", encoding: "utf8", mode: 0o600 });
    writeFileSync(configFile, JSON.stringify({ ...config, task_input: task,
      provider_id: choice.providerId, model_id: choice.modelId, provider_config_path: instanceConfigFile,
      scope, role_models: roleChoice.roles, model_selection: modelSelection,
      // The path of the checklist of the round: the channel of the read
      // face names it, and the role reads it itself or finds its text in
      // the message.
      acceptance_checklist_path: checklistFile,
      // The binding of the round, written down: the card of the ledger and
      // the acceptance entries the round is judged by.
      task_ref: bound.binding.id,
      task_card: {
        id: bound.binding.id,
        title: bound.binding.title,
        status: bound.binding.status,
        ac_ids: [...bound.binding.cardAcceptance],
      },
      acceptance_ac_ids: [...bound.binding.acceptance],
    }, null, 2) + "\n", { flag: "wx", encoding: "utf8", mode: 0o600 });
    // Construct only the already verified minimal route shape; no credentials are read or copied.
    const providers: Record<string, { name: string; canonical: string; env: string[]; settings: { apiKey: string }; models: Record<string, object> }> = {};
    for (const [i, r] of MODEL_ROLES.entries()) {
      const route = routes[i]!; const selected = roleChoice.roles[r];
      providers[selected.provider_id] ??= { name: route.name, canonical: route.canonical, env: [route.credentialEnv],
        settings: { apiKey: `{env:${route.credentialEnv}}` }, models: {} };
      providers[selected.provider_id]!.models[selected.model_id] = {};
    }
    writeFileSync(instanceConfigFile, JSON.stringify({ providers }, null, 2) + "\n", { flag: "wx", encoding: "utf8", mode: 0o600 });
    const prepared = { ...spec, role_models: roleModels as NonNullable<typeof spec.role_models>, provider: { ...spec.provider, id: choice.providerId, model: choice.modelId,
      credential_env: route.credentialEnv, config_path: instanceConfigFile },
      materials: { ...spec.materials, task_input: taskFile, config: configFile, instance_config: instanceConfigFile } };
    writeFileSync(preparedSpecFile, JSON.stringify(prepared, null, 2) + "\n", { flag: "wx", encoding: "utf8", mode: 0o600 });
    const digest = packageDigest(prepared, preparedSpecFile);
    if ((ownerChoice !== undefined || ownerRoles !== undefined) && roleChoice.reuse === "project") saveProjectRoleModelChoice(preferenceRoot, paths.repoRoot, roleChoice);
    return { ok: true, problem: null, spec_file: preparedSpecFile, package_digest: digest, approval_created: false, model_selection: modelSelection };
  } catch (error) {
    // A refusal of the runner carries a fixed code and the names of the
    // fields that break the contract of the round. Those names are the
    // way out of the refusal, so they travel with the refusal; the raw
    // error does not, because it may carry the material of the round.
    const details = (error as { details?: Record<string, unknown> } | null | undefined)?.details;
    const code = typeof details?.["code"] === "string" ? (details["code"] as string) : null;
    const problems = Array.isArray(details?.["problems"])
      ? (details["problems"] as unknown[]).filter((entry): entry is string => typeof entry === "string")
      : [];
    if (code !== null && problems.length > 0) {
      return { ...refused, reason: `${code}: ${problems.join("; ")}` };
    }
    return refused;
  }
}

/** The standard startup refuses missing, omitted, stale or differently configured instructions. */
export function checkManagedRound(specFile: string): boolean {
  try {
    const spec = readRoundSpec(specFile);
    const task = readFileSync(spec.materials.task_input, "utf8");
    const config: unknown = JSON.parse(readFileSync(spec.materials.config, "utf8"));
    const prefix = managedTaskPrefix();
    if (config !== null && typeof config === "object" && !Array.isArray(config)) {
      const c = config as Record<string, unknown>;
      const selection = c.model_selection as Record<string, unknown> | undefined;
      if (spec.role_models || c.role_models !== undefined) {
        if (!spec.role_models) return false;
        const expected = Object.fromEntries(MODEL_ROLES.map(r => [r, { provider_id: spec.role_models![r].provider_id, model_id: spec.role_models![r].model_id }]));
        const configRoles = parseRoleModels(c.role_models);
        const scope = c.scope as Record<string, unknown> | undefined;
        const scopeRoles = parseRoleModels(scope?.role_models);
        const selectedRoles = parseRoleModels(selection?.roles);
        if (!configRoles || !scopeRoles || !selectedRoles || !sameRoleModels(configRoles, expected as OwnerRoleModelChoice["roles"])
          || !sameRoleModels(configRoles, scopeRoles) || !sameRoleModels(configRoles, selectedRoles)) return false;
      }
      // Legacy frozen packages remain inspectable; every newly prepared package carries this binding.
      if (selection !== undefined && (!selection || selection.provider_id !== spec.provider.id
        || selection.model_id !== spec.provider.model || c.provider_id !== spec.provider.id
        || c.model_id !== spec.provider.model)) return false;
    }
    return task.startsWith(prefix) && task.slice(prefix.length).trim().length > 0
      && task.length <= TASK_INPUT_MAX_CHARS
      && config !== null && typeof config === "object" && !Array.isArray(config)
      && (config as Record<string, unknown>).task_input === task;
  } catch { return false; }
}
