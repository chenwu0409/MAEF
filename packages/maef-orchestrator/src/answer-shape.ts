/**
 * The shape of the answer that a role has to give.
 *
 * The sentences that say the shape of an answer are written down **once**,
 * here, and they are used in two places: the note of a repair and the first
 * message of a role.
 *
 * The reason is a reading of a real round: a role that is told the shape of
 * its answer only when the answer was refused spends one of the repairs of
 * the round on something it was never told. The note of a repair already
 * carried the whole list of the fields; the first message carried none of
 * it. The generator is the same, so the two messages cannot disagree.
 *
 * The checklist of the scope lives here as well, for the same reason: the
 * role that asks for a command has to be told the **form of the request**
 * and not only the form of the grant.
 */

import {
  answerSchemaVersion,
  answerSchemaVersions,
  intentVersionRules,
  reportVersionRules,
} from "./contracts.js";
import { COMMAND_ARGUMENTS_MARKER, parseCommandRule, parseScriptWildcard } from "./policy.js";
import type { JsonSchema } from "./schema.js";
import type { TaskPolicy } from "./types.js";

/**
 * The one sentence that says the shape of every answer.
 *
 * It is the same sentence in the first message of a role and in the note of
 * a repair, and it stands at the head and at the tail of the note: a note
 * that is too long is cut in the middle, and the shape of the answer has to
 * survive the cut.
 */
export const ANSWER_SHAPE_REQUIREMENT =
  "请回答一个 JSON 对象，不要用 YAML，不要在对象之外加解释段落。";

/** What a role has to write in its answer. */
export interface AnswerShapeContext {
  /** The role that has to answer. */
  readonly role: "orchestrator" | "builder" | "guardian";
  /** The contract of the answer of that role. */
  readonly schema: JsonSchema;
  /** The run the answer belongs to. */
  readonly runId: string;
  /** The task the answer belongs to. */
  readonly taskRef?: string;
  /** The dispatch the answer belongs to; the reports answer with it. */
  readonly dispatchId?: string;
  /** The reports the Orchestrator has to cite; the control names them. */
  readonly requiredReports?: readonly string[];
}

/**
 * The list of the fields of the answer, as the contract of the role asks
 * for them.
 *
 * The list is written against the contract of the role and not against the
 * version of the contract alone: the versions that declare structured
 * artifacts ask for objects, and the versions that do not know the form of
 * a round without a delivery keep the list they always had.
 */
export function answerShapeTemplate(context: AnswerShapeContext): string {
  const schemaVersion = answerSchemaVersion(context.schema);
  const structured = answerSchemaVersions(context.schema).some(
    (version) => reportVersionRules(version)?.structuredArtifacts === true,
  );
  const structuredFindings = reportVersionRules(schemaVersion)?.structuredFindings === true;
  const declarationForm = reportVersionRules(schemaVersion)?.noDeliveryDeclaration === true;
  const planForGuardian =
    reportVersionRules(schemaVersion)?.verificationPlanForGuardian === true &&
    context.role === "guardian";
  const intentPlanRequired =
    context.role === "orchestrator" &&
    intentVersionRules(schemaVersion)?.planForDispatch === true;
  const required = context.requiredReports ?? [];
  if (context.role === "orchestrator") {
    return [
      `本次回答的字段（值照抄）："schema_version": "${schemaVersion}", "run_id": "${context.runId}", "task_ref": "${context.taskRef ?? ""}"；`,
      `允许的顶层字段只有：${Object.keys((context.schema.properties ?? {}) as Record<string, unknown>).join(", ")}；按decision填写，不要写清单以外的字段。`,
      `files仅申请写入；只读复核files=[]，待读源码可写read_files且须在既有读面内。instruction的长度上限见本条消息role_profile.output_contract.field_limits.instruction（该契约的instruction.maxLength），写在上限之内直接接收。`,
      `network只填原授权主机名，不是URL；不能通过删改字段含义来执行未批准的操作。`,
      required.length > 0
        ? `prior_reports 必须整段等于本条消息最外层的 required_reports，即 ["${required.join('", "')}"]。`
        : `prior_reports 写成 []。`,
      intentPlanRequired
        ? `decision="dispatch" 时必须写 "plan"：{"goal": "<目标理解>", "tasks": [{"role": "builder|guardian", "objective": "<任务>"}], "verification": [{"route": "<验证路径>", "command": "<命令>"}], "expected_artifacts": [{"kind": "file|dir|test|other", "path": "<预期产物路径>"}]}；plan 只写路线与拆分，细化设计由被派工的角色在自己的产物里交代。`
        : `不要写 "plan"：这一版契约的决定不携带方案。`,
      `不要写 dispatch_id、session_id、kind、role_profile 等任何其它顶层字段。`,
    ].join("\n");
  }
  if (structured) {
    return [
      `本次回答的字段（值照抄）："schema_version": "${schemaVersion}", "run_id": "${context.runId}", "dispatch_id": "${context.dispatchId ?? ""}", "role": "${context.role}"；`,
      `再加上 "outcome"、"summary"、"artifacts"、"findings"、"ac_refs"、"test_evidence"、"limitations"、"open_items"${planForGuardian ? `、"verification_plan"` : ""}。`,
      structuredFindings
        ? `summary 是一个字符串；findings 的每一项是一个对象：{"summary": "<发现>", "reviewed_version": "<被审版本>", "ac_refs": ["AC-..."], "severity": "blocker|major|minor|info", "evidence": {"reproduction": "<复现步骤>", "observed": "<观察到的结果>", "command": "<命令>"}, "recommended_action": "<建议动作>", "status": "open|accepted|fixed|rejected"}；findings 可以是空数组。`
        : `summary 是一个字符串；findings 的每一项都只是一个字符串。`,
      `artifacts 的每一项是一个对象：{"kind": "file|dir|test|other", "path": "<项目根相对路径>", "version": "<版本，建议 sha256:<摘要>>", "digest": "<64 位小写十六进制>"}；artifacts 至少写一项。`,
      ...(declarationForm
        ? [
            `本轮确实不需要交付时：outcome 写 "no_delivery_required"，artifacts 写 []，并写 "no_delivery"：{"reason": "<为什么本轮不需要交付>", "review_target": "<复核者该看什么>", "acceptance_basis": "<验收条目怎么判>"}。`,
          ]
        : []),
      `ac_refs 是字符串数组，每一项是 AC 编号或需求编号；ac_refs 至少写一项。`,
      `test_evidence 是数组，每一项是 {"command": "<整串命令>", "exit_code": <整数>, "covers": ["<被覆盖的改动或 AC>"]}。`,
      `limitations 与 open_items 都是字符串数组；test_evidence、limitations、open_items 可以是空数组，但三个字段本身都要写出来。`,
      planForGuardian
        ? `verification_plan 是一个对象：{"assumptions": ["<你要攻击的假设>"], "routes": [{"purpose": "<目的>", "route": "<路线>", "command": "<命令>"}]}；必须写出来。`
        : `不要写 session_id、task_ref、prior_reports、kind、role_profile；除了上面点名的字段以外，不要写其它顶层字段。`,
      ...(planForGuardian
        ? [`不要写 session_id、task_ref、prior_reports、kind、role_profile；除了上面点名的字段以外，不要写其它顶层字段。`]
        : []),
    ].join("\n");
  }
  return [
    `本次回答的字段（值照抄）："schema_version": "${schemaVersion}", "run_id": "${context.runId}", "dispatch_id": "${context.dispatchId ?? ""}", "role": "${context.role}"；`,
    `再加上 "outcome"、"summary"、"artifacts"、"findings"。`,
    `summary 是一个字符串；artifacts 与 findings 的每一项都只是一个字符串。`,
    `不要写 session_id、task_ref、prior_reports、kind、role_profile 等任何其它顶层字段。`,
  ].join("\n");
}

/**
 * The note that says the shape of the answer, at the head and at the tail.
 *
 * The note is cut in the middle when it is too long, so the sentence that
 * says the shape stands twice: a note that lost its middle still says what
 * the answer has to be.
 */
export function answerShapeNote(context: AnswerShapeContext): string {
  return [
    `【回答形状】${ANSWER_SHAPE_REQUIREMENT}`,
    answerShapeTemplate(context),
    `【回答形状】${ANSWER_SHAPE_REQUIREMENT}`,
  ].join("\n");
}

/**
 * The base of every command that a role may run.
 *
 * A grant that carries the marker of the arguments is a **pattern**: it
 * says "this command with its arguments". The host cannot know the
 * arguments, so it does not invent them: it gives the base of the command
 * and the rule of the request, and the role writes the whole string.
 *
 * A **script wildcard** is not a base: it names the scripts of a
 * directory, and the request is one script of it with its own name. It is
 * left out of the list of the bases, because a role that copies a wildcard
 * into a request asks for a family of commands instead of one script, and
 * that is the mistake the rule of the request is written against.
 */
export function commandBaselinesOf(commands: readonly string[]): readonly string[] {
  const baselines: string[] = [];
  for (const command of commands) {
    if (parseScriptWildcard(command) !== null) continue;
    const parsed = parseCommandRule(command);
    baselines.push(parsed === null ? command.trim() : parsed.base);
  }
  return baselines;
}

/**
 * The script wildcards of a face, in the form a request may take.
 *
 * The form is the grant with the wildcard of the name replaced by a
 * placeholder: the role writes the name of its own script in place of the
 * placeholder, and the request is a whole string that the runtime can
 * match.
 */
export function scriptWildcardFormsOf(commands: readonly string[]): readonly string[] {
  const forms: string[] = [];
  for (const command of commands) {
    const parsed = parseScriptWildcard(command);
    if (parsed === null) continue;
    forms.push(
      `${parsed.interpreter} ${parsed.directory}/${parsed.name.replaceAll("*", "<文件名>")}${parsed.extension}`,
    );
  }
  return forms;
}

/**
 * The checklist that a role may copy.
 *
 * The role that asks for a scope has to see the scope in the form of a
 * **request**: the read face of the role that is dispatched, the write face
 * of that role and the commands of that role, each one of them in the form
 * a request may take. The checklist is the answer to the mistake that cost
 * a repair of a real round: a role copied the wildcard of a grant into a
 * request, and a request is not a grant.
 */
export function scopeChecklist(policy: TaskPolicy, role: "builder" | "guardian"): string {
  const read = policy.read?.[role] ?? [];
  const write = policy.roleWrites?.[role] ?? policy.files;
  const commands = policy.roleCommands?.[role] ?? policy.commands;
  const baselines = commandBaselinesOf(commands);
  const scripts = scriptWildcardFormsOf(commands);
  return [
    `可抄清单：下面是 ${role} 本轮的授权面，申请时逐条照抄，不要写 \`*\`。`,
    `读面（read_files 的每一条都要落在里面）：${listOf(read)}`,
    `写面（files 的每一条都要落在里面）：${listOf(write)}`,
    `命令（写成具体整串：基线 + 自己的参数，不要带 \`*\`）：${listOf(baselines.map((base) => `${base} <参数>`))}`,
    ...(scripts.length === 0
      ? []
      : [
          `命令通配位（自己写具体文件名，把 \`<文件名>\` 换成你自己的文件名，不要带 \`*\`）：${listOf(scripts)}`,
        ]),
  ].join("\n");
}

/** The list of the entries of a face, in one line. */
function listOf(values: readonly string[]): string {
  if (values.length === 0) return "（空）";
  return values.join("、");
}

/**
 * The rule of a request of a command.
 *
 * The rule says the form of the request, not the form of the grant: the
 * grant of a command may carry the marker of the arguments, and the request
 * of the same command may not.
 */
export const COMMAND_REQUEST_FORM_RULE =
  "申请命令时写具体整串（基线 + 自己的参数），不要写 `*`；授权档里的 `*` 是授权的形态，不是申请的形态。";

/**
 * The rule of a read reference.
 *
 * A read reference names a file that the **dispatched** role has to read,
 * so it has to lie inside the read face of that role. The face of the
 * Orchestrator is not the face of the role it dispatches.
 */
export const READ_REFERENCE_FORM_RULE =
  "read_files 的每一条读引用都要落在被派角色自己的读面清单里；编排者自己能读，不等于被派角色能读。";

/** The marker of the arguments, re-read for the checklist. */
export const ARGUMENTS_MARKER = COMMAND_ARGUMENTS_MARKER;
