#!/usr/bin/env node
// The filter of the notice of the SQLite driver of Node is installed before
// anything else, because the packages of the CLI load that driver.
import "./sqlite-notice.js";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { checkRoleOutput } from "@maef/orchestrator";
import { MaefError } from "@maef/core";
import { commands, type CommandContext } from "./commands.js";
import {
  dataDirFor,
  runDirFor,
  startCoreCommand,
  stopCoreCommand,
} from "./core-commands.js";
import {
  resumeWorkLoopCommand,
  startWorkLoopCommand,
  statusWorkLoopCommand,
  statusWorkLoopText,
  workLoopExitCodeOf,
} from "./work-loop-commands.js";
import {
  checkRoundCommandLine,
  optionValueOf,
  planRoundCommand,
  readRoundCommandLine,
  resumeRoundCommand,
  ROUND_COMMAND_USAGE,
  runRoundCommand,
} from "./round-commands.js";
import { prepareRound, readRoundReport, renderRoundReport, readProjectRoleModelChoice, saveProjectModelChoice, modelPreferenceRoot, defaultRuntimeRoot, repositoryRoot, MODEL_CHOICE_QUESTION } from "../../maef-runner/dist/index.js";
import { approvalRecord, compareSpecWithGrant, packageRound, recomputeRound } from "./round-materials.js";
import { readRoundEvidence, renderRoundEvidence } from "./round-evidence.js";
import { readRoundRequests, renderRoundRequests } from "./round-requests.js";
import { readCommandScope, renderCommandScope } from "./command-scope.js";
import { probeQuota, renderQuotaReading } from "./quota-probe.js";
import { readBatch, readBatchAdvance, readNextTask, renderBatch, renderBatchAdvance, renderNextTask } from "./batch-commands.js";
import { renderBatchStart, startNextBatchRound } from "./batch-start.js";
import { createRealBuildControl, decisionDraft, trustedApprovalsDir } from "./build-control-adapters.js";
import { efficiencyStats, renderEfficiencyStats } from "./efficiency-stats.js";
import { modelUsageStats, renderModelUsage } from "./model-usage.js";
import { readBuildGate } from "./build-gate.js";
import { readBuildContext } from "./build-context.js";
import { buildHandoff, renderBuildHandoff } from "./build-handoff.js";
import { readReportDigest, renderReportDigest } from "./report-digest.js";
import {
  readContextPayload,
  renderContextPayload,
  summarizePayload,
  writeContextPayload,
} from "./context-payload.js";
import { readDoctor, renderDoctor } from "./doctor.js";
import { readRoundCloseout, renderRoundCloseout } from "./closeout.js";
import { startRound } from "./round-start.js";
import { harnessContract, renderHarnessContract } from "./harness-contract.js";
import { refuseLowLevelEntry } from "./low-level-entry.js";
import { quotaRouteOf, quotaRouteOfCredentialEnv } from "./quota-endpoints.js";
import { probeQuotaBeforeRound, renderPreRunQuota } from "./pre-run-quota.js";

const USAGE = `maef - MAEF local control CLI

Usage:
  maef harness contract [--format text|json]
      (the contract of the request-side entry: the one entry to start a
       round, the order of the steps, the refusals of each step and the four
       things only the owner can give; the rules live in the program, and the
       documents and the prompts only name this command)
  maef doctor [--project <dir>] [--format text|json]
      (what the machine lacks before a round starts; the names of the
       credential variables are reported and their values are never read)
  maef work-loop round-start --project <dir> --card <card>
      [--request <file>] [--plan <file>] [--profile <standing-grant.json>]
      [--runtime-root <path>] [--project-ref <id>] [--provider <id> --model <id>]
      [--budget <n>] [--accepted-risks <id,id>] [--accepted-dependency-exception <id>]
      (one command prepares a round: the name of the round, the two ports,
       the installation of the runtime, the data root of the machine and the
       model route of the three roles are derived; the request and the
       execution plan are written as skeletons and the round stops until they
       carry the words of the owner; the approval of the frozen digest is
       never written by the program)
  maef work-loop closeout --spec <file> [--run-id <id>] [--format text|json]
      (the closeout of a round: every reading of the round read once, item by
       item; a reading that the round did not produce is written as
       not_verified with the reason; the acceptance of the owner is never
       written by the program)
  maef core start [--data-dir <path>] [--run-dir <path>] [--allowed-root <path>] [--port <n>]
  maef core stop [--run-dir <path>]
  maef info
  maef register --root <absolute-path> [--name <name>]
  maef init --project <projectId> --mode simple|team --request-id <id>
  maef status --project <projectId> [--operation <operationId>] [--format json|text]
  maef reconcile --project <projectId>
  maef resume --project <projectId> --operation <operationId>
  maef work-loop start --config <file> [--run-dir <path>] [--schema-dir <path>]
      (a low-level entry: a caller from the outside is refused with the code 3;
       the request side starts a round with maef work-loop round-start;
       the contract is maef harness contract)
  maef work-loop resume-run --config <file> [--run-id <id>] [--note "<the words of the owner>"]
      (a low-level entry: a caller from the outside is refused with the code 3; see maef harness contract)
  maef work-loop check-output --role orchestrator|builder|guardian --file <draft.json>
  maef work-loop budget-status --run-id <id> [--run-dir <path>]
  maef work-loop status --run-id <id> [--run-dir <path>] [--format json|text]
  maef work-loop plan --spec <file> --approval <file>
  maef work-loop prepare --spec <draft-file> --request <raw-request-file>
      [--role-models <file> --choice-source <owner-reply-reference> [--remember-model]]
      (or explicitly use --provider <id> --model <id> for all three roles)
      (a low-level entry: a caller from the outside is refused with the code 3; see maef harness contract)
  maef work-loop package --profile <standing-grant.json> --run-id <id>
      --project-dir <path> --instance-port <n> --core-port <n>
      --provider <id> --model <id> --native-binary <path> --instruction-file <path>
      [--budget <n>] [--runtime-root <path>] [--install-root <path>] [--exclude-command <command>]... [--task-ref <id>] [--project-ref <id>]
      (a low-level entry: a caller from the outside is refused with the code 3; see maef harness contract)
  maef work-loop round-start --project <dir> --card <card>
      [--request <file>] [--plan <file>] [--profile <standing-grant.json>]
      [--runtime-root <path>] [--project-ref <id>] [--provider <id> --model <id>]
      [--budget <n>] [--accepted-risks <id,id>] [--accepted-dependency-exception <id>]
      (one command prepares a round: the name of the round, the two ports,
       the installation of the runtime, the data root of the machine and the
       model route of the three roles are derived; the request and the
       execution plan are written as skeletons and the round stops until they
       carry the words of the owner; the approval of the frozen digest is
       never written by the program)
  maef work-loop approval --spec <frozen-spec-file> --owner-words <file>
      --answer-source <text> --out <file> [--owner-decision <text>]
  maef work-loop recompute --spec <file> --baseline <file> --project-dir <path> --out <file>
      [--evidence <file>]
      (exit 0: the reading was complete and nothing changed outside the write face;
       exit 3: something changed outside the write face, or the reading was not complete)
  maef work-loop grant-check --spec <file> --profile <standing-grant.json> [--facts <file>]
  maef model status|forget --project-root <path> [--runtime-root <path>] [--framework-root <path>]
      (the preferences live in the runtime data root; --framework-root reaches the
       preferences of the rounds of the older releases)
  maef work-loop run --spec <file> --approval <file>
  maef work-loop resume --spec <file> --approval <file> --note "<the words of the owner>"
  maef work-loop report --spec <file> [--run-id <id>] [--format text|json]
  maef work-loop evidence --spec <file> [--format text|json]
      (the claims of the roles against the calls the runtime recorded)
  maef work-loop requests --spec <file> [--format text|json]
      (the command requests of the roles, as the list the owner decides on)
  maef work-loop command-scope --spec <file> --command "<the whole command>"
      [--role orchestrator|builder|guardian] [--format text|json]
      (whether one command is inside the command surface of the round, and
       which line of the grant covers it)
  maef work-loop batch validate|show|next|advance|start-next --plan <file> [--state <file>]
      [--approval <file>] [--out <file>] [--format text|json]
      (the plan of a batch: whether it hangs together, where the batch
       stands, which task comes next under the approval of the owner, the
       advance of the batch itself — the next task, or the countable
       stop condition that stops the batch — and start-next: the next task
       of an approved batch opened as a real round of its own, under the
       approval of the batch, without a new approval of its own)
  maef work-loop report-digest --spec <file> [--run-id <id>] [--out-dir <dir>]
      [--summary-cap <n>] [--format text|json]
      (the digest of the role reports: the conclusion of every report and a
       pointer to the full text; the full text stays in the ledger, or in the
       files of the directory when one is named)
  maef work-loop closeout --spec <file> [--run-id <id>] [--format text|json]
      (the closeout of a round: every reading of the round read once, item by
       item; a reading that the round did not produce is written as
       not_verified with the reason; the acceptance of the owner is never
       written by the program)
  maef build-control report --spec <prepared-spec> [--previous-fingerprint <hex>]
  maef build-control resume --spec <prepared-spec> --decision <id>
      [--approval <file>]
  maef build-control decision-draft --spec <prepared-spec> --out <file>
  maef build-gate --project <dir> [--run-id <id>] [--full]
      (the thin reading of a gate run: conclusion, failing gates, integrity
       flags and the paths of the evidence; the full report stays in its file)
  maef build-context --project <dir> (--task <id> | --ac <id>) [--session <id>]
      (the ledger read by task: the card, its acceptance entries, its risks,
       the stage of the project; every fact names its source and version)
  maef build-handoff --project <dir> [--task <id>] [--spec <file>] [--out <file>]
      [--session <id>]
      (the continuation package of a Build session, written from the records)
  maef context-payload [--project <dir>] [--session <id>] [--instance-data-dir <dir>]
      [--store <file>] [--full] [--json] [--out <file>]
      (the payload of a session: the occupancy of the window, the bytes that
       the tools returned, the repeated reads and the water level; the
       reading is of the store of the runtime, in a copy)
  maef efficiency --evidence <dir> [--package-root <dir>] [--approval <file>]
      [--instance-data-dir <dir>] [--json] [--out <file>]
      (the phases of the round and the model usage of the three roles;
       the table by default, the structured reading with --json)
  maef quota probe --provider <id> --model <id> --endpoint <https-url>
      --credential-env <NAME> [--ledger <file>] [--format text|json]
      (the upstream quota of a provider, read by one fixed probe: whether
       the plan had room at this moment; the amount that is left is not
       read, because no trusted source of it is read)

The CLI talks to the running MAEF Core over the loopback control API.
The work-loop command is the entry point of a run of three roles: it
makes the team, starts the run and drives it. It never needs the owner
to create a session or to carry a message between two roles.

The request side has **one** entry: \`maef work-loop round-start\`. The
entries marked as low-level are the steps underneath it: they stay for the
rounds of the older releases and for the framework itself, and a host that
reaches for one is pointed back to the entry. The whole contract is served
by \`maef harness contract\`.

The three commands of a round read the spec of the round and the approval
record of the owner. plan checks them without any side effect, run runs
one attempt of the round and resume hands the words of the owner back to
the same run. Their exit codes are the codes of the runner: 0 is a
finished round, 1 is a round that did not finish and 3 is a refusal.
`;

interface ParsedArgs {
  command: string;
  flags: Record<string, string>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const [command = "help", ...rest] = argv;
  const flags: Record<string, string> = {};
  const positional: string[] = [];
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]!;
    if (!token.startsWith("--")) {
      positional.push(token);
      continue;
    }
    const key = token.slice(2);
    const next = rest[index + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[key] = "true";
    } else {
      flags[key] = next;
      index += 1;
    }
  }
  if (positional.length > 0) flags.__sub = positional[0]!;
  // The second word of the command, for the commands that carry two:
  // `maef work-loop batch validate` is a batch and a validate.
  if (positional.length > 1) flags.__sub2 = positional[1]!;
  return { command, flags };
}

/**
 * The refusal of the low-level entries.
 *
 * The low-level entries stay where they are — the framework itself and
 * the rounds of the older releases use them — but a host that reaches
 * for one from the outside is **refused**, not pointed at: the exit
 * code is the code of a refusal (3) and the answer names the entry of
 * the request side and the command that serves the whole contract.
 *
 * The rule lives in `low-level-entry.ts`; this is only the call of it.
 */

function required(flags: Record<string, string>, name: string): string {  const value = flags[name];
  if (!value) {
    throw new MaefError("INVALID_INPUT", `--${name} is required`);
  }
  return value;
}

async function main(): Promise<number> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (command === "help" || command === "--help" || command === "-h") {
    process.stdout.write(USAGE);
    return 0;
  }
  const context: CommandContext = { runDir: flags["run-dir"] };
  switch (command) {
    case "harness": {
      const sub = flags.__sub;
      if (sub !== "contract") {
        process.stderr.write("maef harness contract [--format text|json]\n");
        return 2;
      }
      const format = optionValueOf(process.argv.slice(2), "format") ?? "text";
      const contract = harnessContract();
      process.stdout.write(
        format === "json"
          ? `${JSON.stringify(contract, null, 2)}\n`
          : renderHarnessContract(contract),
      );
      // 0: the contract was served. It is a reading of the program itself,
      // so it never fails: a contract that cannot be read is a program
      // that cannot run.
      return 0;
    }
    case "doctor": {
      const projectDir = optionValueOf(process.argv.slice(2), "project");
      const format = optionValueOf(process.argv.slice(2), "format") ?? "text";
      const reading = readDoctor({
        ...(projectDir === null ? {} : { projectDir }),
      });
      process.stdout.write(
        format === "json" ? `${JSON.stringify(reading, null, 2)}\n` : renderDoctor(reading),
      );
      // 0: nothing is missing. 3: something is missing, and the reading
      // says what.
      return reading.ok ? 0 : 3;
    }
    case "quota": {
      const sub = flags.__sub;
      if (sub !== "probe") {
        process.stderr.write("maef quota probe --provider <id> --model <id> [--endpoint <https-url>] [--credential-env <NAME>] [--ledger <file>] [--json]\n");
        return 2;
      }
      const provider = optionValueOf(process.argv.slice(2), "provider");
      const model = optionValueOf(process.argv.slice(2), "model");
      const credentialEnvGiven = optionValueOf(process.argv.slice(2), "credential-env");
      const endpointGiven = optionValueOf(process.argv.slice(2), "endpoint");
      // The address of the provider and the name of the variable that
      // holds the credential are mechanical: the routes that this
      // repository has verified carry both. A provider that is not on the
      // list is unknown, and the probe says so instead of guessing.
      const route = provider === null
        ? (credentialEnvGiven === null ? null : quotaRouteOfCredentialEnv(credentialEnvGiven))
        : quotaRouteOf(provider);
      const endpoint =
        endpointGiven ?? process.env["MAEF_QUOTA_ENDPOINT"] ?? route?.endpoint ?? null;
      const credentialEnv = credentialEnvGiven ?? route?.credentialEnv ?? null;
      const ledger = optionValueOf(process.argv.slice(2), "ledger") ?? process.env["MAEF_QUOTA_LEDGER"] ?? null;
      // The copy of the reading that the round carries. The ledger stays
      // where it is: the snapshot is a copy, and a round that carries no
      // reading of its own cannot be reconciled with the ledger.
      const snapshot = optionValueOf(process.argv.slice(2), "snapshot");
      const format = optionValueOf(process.argv.slice(2), "format") ?? "text";
      if (!provider || !model || !endpoint || !credentialEnv || !ledger || !["text", "json"].includes(format)) {
        process.stderr.write("maef quota probe --provider <id> --model <id> [--endpoint <https-url>] [--credential-env <NAME>] [--ledger <file>] [--snapshot <file>] [--format text|json]\n");
        return 2;
      }
      const reading = await probeQuota({
        provider,
        model,
        endpoint,
        credentialEnv,
        ledger,
        ...(snapshot === null ? {} : { snapshot }),
      });
      process.stdout.write(format === "json" ? `${JSON.stringify(reading, null, 2)}\n` : renderQuotaReading(reading));
      // 0: the plan had room. 4: the provider says the quota is exhausted.
      // 3: no trusted reading. 5: the ledger could not be read or written.
      // 6: the reading was taken, but the copy of it could not be written
      // into the round: the round would carry no reading of its own.
      if (reading.snapshot_problem) return 6;
      if (reading.state === "available") return 0;
      if (reading.state === "exhausted") return 4;
      if (reading.ledger_problem) return 5;
      return 3;
    }
    case "model": {
      const projectRoot = optionValueOf(process.argv.slice(2), "project-root");
      if (!projectRoot || !["status", "forget"].includes(flags.__sub ?? "")) {
        process.stderr.write("maef model status|forget --project-root <path> [--runtime-root <path>] [--framework-root <path>]\n");
        return 2;
      }
      // The preferences of the model are the state of the machine: they
      // live in the runtime data root, and not in the project of the
      // business and not in the installation.
      const runtimeRoot = optionValueOf(process.argv.slice(2), "runtime-root") ?? defaultRuntimeRoot();
      const preferenceRoot = modelPreferenceRoot(runtimeRoot, false);
      // The rounds of the older releases kept their preferences under the
      // framework root. A host that names that root may still read and
      // revoke them: the rounds that already went on keep the behaviour
      // they had.
      const frameworkRoot = optionValueOf(process.argv.slice(2), "framework-root") ?? undefined;
      const legacyRoot = frameworkRoot === undefined ? undefined : modelPreferenceRoot(frameworkRoot, true);
      const roots = legacyRoot === undefined ? [preferenceRoot] : [preferenceRoot, legacyRoot];
      try {
        if (flags.__sub === "forget") {
          for (const root of roots) saveProjectModelChoice(root, projectRoot, null);
        }
        const choice = roots.map((root) => readProjectRoleModelChoice(root, projectRoot)).find((entry) => entry !== null) ?? null;
        process.stdout.write(`${JSON.stringify({ requires_confirmation: choice === null,
          roles: choice?.roles ?? null,
          question: choice === null ? MODEL_CHOICE_QUESTION : null,
        }, null, 2)}\n`);
        return 0;
      } catch {
        process.stderr.write("model_preference_unavailable\n");
        return 3;
      }
    }
    case "core": {
      const sub = flags.__sub;
      if (sub === "start") {
        const result = await startCoreCommand({
          dataDir: dataDirFor(flags["data-dir"]),
          runDir: runDirFor(flags["run-dir"]),
          ...(flags["allowed-root"] ? { allowedRoot: flags["allowed-root"] } : {}),
          ...(flags.port ? { port: Number(flags.port) } : {}),
        });
        process.stdout.write(
          `${JSON.stringify(
            {
              store_id: result.storeId,
              execution_epoch: result.executionEpoch,
              port: result.port,
            },
            null,
            2,
          )}\n`,
        );
        // The Core keeps running until it is explicitly stopped.
        await new Promise<void>(() => {});
        return 0;
      }
      if (sub === "stop") {
        const result = await stopCoreCommand({ runDir: runDirFor(flags["run-dir"]) });
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        return result.stopped ? 0 : 1;
      }
      process.stderr.write(USAGE);
      return 2;
    }
    case "build-control": {
      const argv = process.argv.slice(2);
      const sub = flags.__sub;
      const specFile = optionValueOf(argv, "spec");
      if (!specFile) {
        process.stderr.write("maef build-control report|resume|decision-draft --spec <file> [...]\n");
        return 2;
      }
      const approvalsDir = trustedApprovalsDir();
      // The approval source of the owner is the trusted one of the host.
      // A request may name a decision, never the place where decisions are
      // read from: the flag is refused instead of ignored, so that a
      // caller never believes that it chose the source.
      if (argv.includes("--approvals-dir")) {
        process.stderr.write("the approval source of the owner cannot be chosen by the request\n");
        return 2;
      }
      if (sub === "decision-draft") {
        const outFile = optionValueOf(argv, "out");
        if (!outFile) {
          process.stderr.write("maef build-control decision-draft --spec <file> --out <file>\n");
          return 2;
        }
        // A draft never overwrites what is already there: an approval of
        // the owner is not a file that a command may rewrite.
        if (existsSync(outFile)) {
          process.stdout.write(`${JSON.stringify({ ok: false, problem: "the file of the draft already exists; it is never overwritten" }, null, 2)}\n`);
          return 3;
        }
        try {
          const draft = decisionDraft(specFile);
          mkdirSync(dirname(outFile), { recursive: true });
          writeFileSync(outFile, `${JSON.stringify(draft, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
          process.stdout.write(`${JSON.stringify({ ok: true, out_file: outFile, draft }, null, 2)}\n`);
          return 0;
        } catch {
          process.stdout.write(`${JSON.stringify({ ok: false, problem: "the draft of the decision cannot be written" }, null, 2)}\n`);
          return 3;
        }
      }
      try {
        const control = createRealBuildControl({
          specFile,
          approvalsDir,
          env: process.env,
          ...(optionValueOf(argv, "approval") ? { approvalFile: optionValueOf(argv, "approval")! } : {}),
        });
        if (sub === "report") {
          const previous = optionValueOf(argv, "previous-fingerprint");
          const answer = await control.handle({
            operation: "report",
            ...(previous ? { previous_fingerprint: previous } : {}),
          });
          process.stdout.write(`${JSON.stringify(answer, null, 2)}\n`);
          return answer.ok ? 0 : 3;
        }
        if (sub === "resume") {
          const decisionId = optionValueOf(argv, "decision");
          if (!decisionId) {
            process.stderr.write("maef build-control resume --spec <file> --decision <id>\n");
            return 2;
          }
          const answer = await control.handle({ operation: "resume", decision_id: decisionId });
          process.stdout.write(`${JSON.stringify(answer, null, 2)}\n`);
          return answer.ok ? 0 : 3;
        }
        process.stderr.write("maef build-control report|resume|decision-draft --spec <file> [...]\n");
        return 2;
      } catch {
        process.stdout.write(`${JSON.stringify({ ok: false, code: "CONTROL_UNAVAILABLE", next: "escalate" }, null, 2)}\n`);
        return 3;
      }
    }
    case "build-gate": {
      const argv = process.argv.slice(2);
      const projectDir = optionValueOf(argv, "project") ?? process.cwd();
      const runId = optionValueOf(argv, "run-id");
      const gate = readBuildGate({
        projectDir,
        ...(runId === null ? {} : { runId }),
        full: argv.includes("--full"),
      });
      process.stdout.write(`${JSON.stringify(gate, null, 2)}\n`);
      // A missing or unreadable report is not a passing gate: the exit code
      // says that nothing was read, and never that the run is fine.
      return gate.ok ? (gate.conclusion === "pass" ? 0 : 3) : 3;
    }
    case "build-context": {
      const argv = process.argv.slice(2);
      const projectDir = optionValueOf(argv, "project") ?? process.cwd();
      const taskId = optionValueOf(argv, "task");
      const acId = optionValueOf(argv, "ac");
      if (taskId === null && acId === null) {
        process.stderr.write("maef build-context --project <dir> (--task <id> | --ac <id>) [--session <id>]\n");
        return 2;
      }
      const sessionId = optionValueOf(argv, "session");
      const payload = sessionId === null
        ? null
        : await readContextPayload({ projectDir, sessionId });
      const context = readBuildContext({
        projectDir,
        ...(taskId === null ? {} : { taskId }),
        ...(acId === null ? {} : { acId }),
        payload: payload === null || !payload.ok ? null : summarizePayload(payload),
      });
      process.stdout.write(`${JSON.stringify(context, null, 2)}\n`);
      return context.ok ? 0 : 3;
    }
    case "build-handoff": {
      const argv = process.argv.slice(2);
      const projectDir = optionValueOf(argv, "project") ?? process.cwd();
      const taskId = optionValueOf(argv, "task");
      const specFile = optionValueOf(argv, "spec");
      const outFile = optionValueOf(argv, "out");
      const sessionId = optionValueOf(argv, "session");
      const payload = sessionId === null
        ? null
        : await readContextPayload({ projectDir, sessionId });
      const handoff = buildHandoff({
        projectDir,
        ...(taskId === null ? {} : { taskId }),
        ...(specFile === null ? {} : { specFile }),
        payload: payload === null || !payload.ok ? null : summarizePayload(payload),
      });
      if (outFile !== null) {
        try {
          mkdirSync(dirname(outFile), { recursive: true });
          writeFileSync(outFile, renderBuildHandoff(handoff), "utf8");
        } catch {
          process.stderr.write("the handoff package cannot be written\n");
          return 3;
        }
      }
      process.stdout.write(
        outFile === null
          ? renderBuildHandoff(handoff)
          : `${JSON.stringify({ ok: handoff.ok, out_file: outFile, generated_at: handoff.generated_at }, null, 2)}\n`,
      );
      return handoff.ok ? 0 : 3;
    }
    case "context-payload": {
      const argv = process.argv.slice(2);
      const projectDir = optionValueOf(argv, "project") ?? process.cwd();
      const sessionId = optionValueOf(argv, "session");
      const instanceDataDir = optionValueOf(argv, "instance-data-dir");
      const storeFile = optionValueOf(argv, "store");
      const payload = await readContextPayload({
        projectDir,
        ...(sessionId === null ? {} : { sessionId }),
        ...(instanceDataDir === null ? {} : { instanceDataDir }),
        ...(storeFile === null ? {} : { storeFile }),
        full: argv.includes("--full"),
      });
      const outFile = optionValueOf(argv, "out");
      if (outFile !== null && !writeContextPayload(outFile, payload)) {
        process.stderr.write("the payload reading cannot be written\n");
        return 3;
      }
      process.stdout.write(
        flags.json === "true"
          ? `${JSON.stringify(payload, null, 2)}\n`
          : renderContextPayload(payload),
      );
      // A payload that was not read is not a session with no load: the exit
      // code says that nothing was read.
      return payload.ok ? 0 : 3;
    }
    case "efficiency": {
      const argv = process.argv.slice(2);
      const evidenceDir = optionValueOf(argv, "evidence");
      if (!evidenceDir) {
        process.stderr.write("maef efficiency --evidence <dir> [--package-root <dir>] [--approval <file>] [--instance-data-dir <dir>] [--json] [--out <file>]\n");
        return 2;
      }
      const packageRoot = optionValueOf(argv, "package-root");
      const stats = efficiencyStats({
        evidenceDir,
        ...(packageRoot ? { packageRoot } : {}),
        ...(optionValueOf(argv, "approval") ? { approvalFile: optionValueOf(argv, "approval")! } : {}),
      });
      const usage = await modelUsageStats({
        evidenceDir,
        ...(packageRoot ? { packageRoot } : {}),
        ...(optionValueOf(argv, "instance-data-dir") ? { instanceDataDir: optionValueOf(argv, "instance-data-dir")! } : {}),
      });
      const structured = { ...stats, model_usage: usage };
      const outFile = optionValueOf(argv, "out");
      if (outFile) {
        try {
          mkdirSync(dirname(outFile), { recursive: true });
          writeFileSync(outFile, `${JSON.stringify(structured, null, 2)}\n`, "utf8");
        } catch {
          process.stderr.write("the statistics cannot be written\n");
          return 3;
        }
      }
      process.stdout.write(
        flags.json === "true"
          ? `${JSON.stringify(structured, null, 2)}\n`
          : `${renderEfficiencyStats(stats)}${renderModelUsage(usage)}`,
      );
      return stats.ok ? 0 : 3;
    }
    case "info":
      await commands.info(context);
      return 0;
    case "register":
      await commands.register(context, {
        root: required(flags, "root"),
        name: flags.name,
      });
      return 0;
    case "init":
      await commands.initialize(context, {
        projectId: required(flags, "project"),
        mode: required(flags, "mode") as "simple" | "team",
        clientRequestId: required(flags, "request-id"),
      });
      return 0;
    case "status":
      await commands.status(context, {
        projectId: required(flags, "project"),
        operationId: flags.operation,
        format: flags.format === "text" ? "text" : "json",
      });
      return 0;
    case "reconcile":
      await commands.reconcile(context, { projectId: required(flags, "project") });
      return 0;
    case "resume":
      await commands.resume(context, {
        projectId: required(flags, "project"),
        operationId: required(flags, "operation"),
      });
      return 0;
    case "work-loop": {
      const sub = flags.__sub;
      if (sub === "prepare") {
        // The low-level entry refuses a host that reaches for it: the
        // exit code is the code of a refusal, and the answer names the
        // entry of the request side.
        if (refuseLowLevelEntry("maef work-loop prepare")) return 3;
        const specFile = optionValueOf(process.argv.slice(2), "spec");
        const requestFile = optionValueOf(process.argv.slice(2), "request");
        if (!specFile || !requestFile) {
          process.stderr.write("maef work-loop prepare --spec <draft-file> --request <raw-request-file>\n");
          return 2;
        }
        const argv = process.argv.slice(2);
        const providerId = optionValueOf(argv, "provider");
        const modelId = optionValueOf(argv, "model");
        const source = optionValueOf(argv, "choice-source");
        const supplied = ["provider", "model", "choice-source", "remember-model"].some((key) => key in flags);
        const roleFile = optionValueOf(argv, "role-models");
        let roleInput: unknown;
        try { roleInput = roleFile ? JSON.parse(readFileSync(roleFile, "utf8")) : undefined; }
        catch { process.stdout.write('{"ok":false,"problem":"model_selection_required"}\n'); return 3; }
        if ("role-models" in flags && (!roleFile || "provider" in flags || "model" in flags)) return 3;
        const result = prepareRound({ specFile, requestFile,
          ...(roleFile ? { ownerRoles: { roles: roleInput as import("../../maef-adapter-opencode/dist/role-models.js").RoleModels,
            source: source ?? "", reuse: flags["remember-model"] === "true" ? "project" as const : "once" as const } } : {}),
          ...(supplied && !roleFile ? { ownerChoice: { providerId: providerId ?? "", modelId: modelId ?? "", source: source ?? "",
            reuse: flags["remember-model"] === "true" ? "project" as const : "once" as const } } : {}),
        });
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        return result.ok ? 0 : 3;
      }
      if (sub === "package") {
        if (refuseLowLevelEntry("maef work-loop package")) return 3;
        const argv = process.argv.slice(2);
        const profile = optionValueOf(argv, "profile");
        const runId = optionValueOf(argv, "run-id");
        const projectDir = optionValueOf(argv, "project-dir");
        const nativeBinary = optionValueOf(argv, "native-binary");
        const instructionFile = optionValueOf(argv, "instruction-file");
        const providerId = optionValueOf(argv, "provider");
        const modelId = optionValueOf(argv, "model");
        const instancePort = Number(optionValueOf(argv, "instance-port"));
        const corePort = Number(optionValueOf(argv, "core-port"));
        if (!profile || !runId || !projectDir || !nativeBinary
          || !providerId || !modelId || !Number.isInteger(instancePort) || !Number.isInteger(corePort)) {
          process.stderr.write("maef work-loop package --profile <grant.json> --run-id <id> --project-dir <path> --instance-port <n> --core-port <n> --provider <id> --model <id> --native-binary <path> [--instruction-file <path>] --task-ref <card> [--read-only-write <role>:<path rule>] [--vendor-call-target <role>:<n>] [--runtime-root <path>]\n");
          process.stderr.write("  --runtime-root is the runtime data root of the machine: the round is written into <runtime root>/projects/<project ref>/runs/<run id>/. Without it the data root MAEF_HOME decides, and the local data directory of the machine otherwise.\n");
          process.stderr.write("  --install-root is the installation of MAEF (the program, the contract, the role assets and the templates). It is read only, and it defaults to the program that runs this command.\n");
          process.stderr.write("  --instruction-file is the file that the runtime reads as an instruction and that the round holds away for its duration. It is optional: without it the round takes the AGENTS.md of the project directory, and a project that holds no such file is a project the runtime reads no instruction from.\n");
          return 2;
        }
        // The instruction file of the round: the file that the runtime
        // reads as an instruction and that the round holds away for its
        // duration. A project that holds no such file has none, and the
        // round holds nothing away: the start of a run knows that case.
        const instructionFileOfRound =
          instructionFile ?? join(resolve(projectDir), "AGENTS.md");
        // The exclusions are read one by one: a command is a whole string,
        // and a list flag would split it at the spaces it contains.
        const excluded: string[] = [];
        for (let i = 0; i < argv.length; i += 1) {
          if (argv[i] === "--exclude-command" && i + 1 < argv.length) excluded.push(argv[i + 1]!);
        }
        // The narrowing of the round: the paths that this round declares
        // read-only. The entry is `<role>:<path rule>`, and the path rule
        // is read as it is written, because a rule of the path language
        // may carry characters that a shell would read.
        const readOnlyWrite: { role: "orchestrator" | "builder" | "guardian"; rule: string }[] = [];
        for (let i = 0; i < argv.length; i += 1) {
          if (argv[i] !== "--read-only-write" || i + 1 >= argv.length) continue;
          const value = argv[i + 1]!;
          const at = value.indexOf(":");
          const role = at > 0 ? value.slice(0, at) : "";
          const rule = at > 0 ? value.slice(at + 1) : "";
          if (!["orchestrator", "builder", "guardian"].includes(role) || rule === "") {
            process.stderr.write("maef work-loop package --read-only-write <role>:<path rule>, with the role orchestrator, builder or guardian\n");
            return 2;
          }
          readOnlyWrite.push({ role: role as "orchestrator" | "builder" | "guardian", rule });
        }
        // The target of the calls that reach the vendor. The entry is
        // `<role>:<number of calls>`; a target of zero takes the commands
        // of the vendor out of the command list of the role, so that the
        // runtime may not call them at all.
        const vendorCallTargets: { role: "orchestrator" | "builder" | "guardian"; calls: number }[] = [];
        for (let i = 0; i < argv.length; i += 1) {
          if (argv[i] !== "--vendor-call-target" || i + 1 >= argv.length) continue;
          const value = argv[i + 1]!;
          const at = value.indexOf(":");
          const role = at > 0 ? value.slice(0, at) : "";
          const calls = at > 0 ? value.slice(at + 1) : "";
          if (!["orchestrator", "builder", "guardian"].includes(role) || !/^\d+$/.test(calls)) {
            process.stderr.write("maef work-loop package --vendor-call-target <role>:<number of calls>, with the role orchestrator, builder or guardian\n");
            return 2;
          }
          vendorCallTargets.push({ role: role as "orchestrator" | "builder" | "guardian", calls: Number(calls) });
        }
        const installRoot = optionValueOf(argv, "install-root") ?? repositoryRoot();
        const runtimeRoot = optionValueOf(argv, "runtime-root") ?? defaultRuntimeRoot();
        const result = packageRound({
          profileFile: profile,
          runId,
          projectDir,
          installRoot,
          runtimeRoot,
          instancePort,
          corePort,
          providerId,
          modelId,
          nativeBinaryPath: nativeBinary,
          instructionFilePath: instructionFileOfRound,
          budget: Number(optionValueOf(argv, "budget") ?? "16"),
          ...(optionValueOf(argv, "task-ref") ? { taskRef: optionValueOf(argv, "task-ref")! } : {}),
          ...(optionValueOf(argv, "project-ref") ? { projectRef: optionValueOf(argv, "project-ref")! } : {}),
          ...(excluded.length > 0 ? { excludeCommands: excluded } : {}),
          ...(readOnlyWrite.length > 0 ? { readOnlyWrite } : {}),
          ...(vendorCallTargets.length > 0 ? { vendorCallTargets } : {}),
          ...(optionValueOf(argv, "accepted-risks") ? { acceptedRisks: optionValueOf(argv, "accepted-risks")!.split(",").filter(Boolean) } : {}),
          ...(optionValueOf(argv, "accepted-dependency-exception") ? { acceptedDependencyException: optionValueOf(argv, "accepted-dependency-exception")! } : {}),
        });
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        return result.ok ? 0 : 3;
      }
      if (sub === "round-start") {
        const argv = process.argv.slice(2);
        const projectDir = optionValueOf(argv, "project");
        const card = optionValueOf(argv, "card");
        if (!projectDir || !card) {
          process.stderr.write("maef work-loop round-start --project <dir> --card <card> [--request <file>] [--plan <file>] [--profile <standing-grant.json>] [--runtime-root <path>] [--project-ref <id>] [--provider <id> --model <id>] [--budget <n>] [--accepted-risks <id,id>] [--accepted-dependency-exception <id>]\n");
          return 2;
        }
        const result = await startRound({
          projectDir,
          card,
          ...(optionValueOf(argv, "request") ? { requestFile: optionValueOf(argv, "request")! } : {}),
          ...(optionValueOf(argv, "plan") ? { planFile: optionValueOf(argv, "plan")! } : {}),
          ...(optionValueOf(argv, "profile") ? { profileFile: optionValueOf(argv, "profile")! } : {}),
          ...(optionValueOf(argv, "runtime-root") ? { runtimeRoot: optionValueOf(argv, "runtime-root")! } : {}),
          ...(optionValueOf(argv, "project-ref") ? { projectRef: optionValueOf(argv, "project-ref")! } : {}),
          ...(optionValueOf(argv, "provider") ? { providerId: optionValueOf(argv, "provider")! } : {}),
          ...(optionValueOf(argv, "model") ? { modelId: optionValueOf(argv, "model")! } : {}),
          ...(optionValueOf(argv, "budget") ? { budget: Number(optionValueOf(argv, "budget")) } : {}),
          ...(optionValueOf(argv, "accepted-risks")
            ? { acceptedRisks: optionValueOf(argv, "accepted-risks")!.split(",").filter(Boolean) }
            : {}),
          ...(optionValueOf(argv, "accepted-dependency-exception")
            ? { acceptedDependencyException: optionValueOf(argv, "accepted-dependency-exception")! }
            : {}),
        });
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        // 0: the round is prepared and waits for the approval of the owner.
        // 3: the round is refused, and the refusal says what the owner has
        // to give.
        return result.ok ? 0 : 3;
      }
      if (sub === "closeout") {
        const argv = process.argv.slice(2);
        const specFile = optionValueOf(argv, "spec");
        const format = optionValueOf(argv, "format") ?? "text";
        const runId = optionValueOf(argv, "run-id");
        if (!specFile || !["text", "json"].includes(format)) {
          process.stderr.write("maef work-loop closeout --spec <file> [--run-id <id>] [--format text|json]\n");
          return 2;
        }
        const closeout = readRoundCloseout({
          specFile,
          ...(runId === null ? {} : { runId }),
        });
        process.stdout.write(
          format === "json"
            ? `${JSON.stringify(closeout, null, 2)}\n`
            : renderRoundCloseout(closeout),
        );
        // 0: the closeout was read. 3: the round could not be read at all.
        // The acceptance of the owner is never part of the verdict: it is
        // always written as not_verified.
        return closeout.ok ? 0 : 3;
      }
      if (sub === "approval") {
        const argv = process.argv.slice(2);
        const specFile = optionValueOf(argv, "spec");
        const wordsFile = optionValueOf(argv, "owner-words");
        const answerSource = optionValueOf(argv, "answer-source");
        const outFile = optionValueOf(argv, "out");
        if (!specFile || !wordsFile || !answerSource || !outFile) {
          process.stderr.write("maef work-loop approval --spec <frozen-spec> --owner-words <file> --answer-source <text> --out <file>\n");
          return 2;
        }
        let ownerWords: string;
        try { ownerWords = readFileSync(wordsFile, "utf8"); } catch {
          process.stdout.write('{"ok":false,"problem":"the words of the owner cannot be read"}\n');
          return 3;
        }
        const result = approvalRecord({
          specFile,
          ownerWords,
          answerSource,
          outFile,
          ...(optionValueOf(argv, "owner-decision") ? { ownerDecision: optionValueOf(argv, "owner-decision")! } : {}),
          ...(optionValueOf(argv, "accepted-risks") ? { acceptedRisks: optionValueOf(argv, "accepted-risks")!.split(",").filter(Boolean) } : {}),
          ...(optionValueOf(argv, "accepted-dependency-exception") ? { acceptedDependencyException: optionValueOf(argv, "accepted-dependency-exception")! } : {}),
        });
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        return result.ok ? 0 : 3;
      }
      if (sub === "recompute") {
        const argv = process.argv.slice(2);
        const specFile = optionValueOf(argv, "spec");
        const baselineFile = optionValueOf(argv, "baseline");
        const projectDir = optionValueOf(argv, "project-dir");
        const outFile = optionValueOf(argv, "out");
        // The reading of the run itself, when it is given: it says which
        // of the differences the round itself made. The preparation of the
        // host is then not counted as a breach of the round.
        const evidenceFile = optionValueOf(argv, "evidence");
        if (!specFile || !baselineFile || !projectDir || !outFile) {
          process.stderr.write("maef work-loop recompute --spec <file> --baseline <file> --project-dir <path> --out <file> [--evidence <file>]\n");
          return 2;
        }
        const result = recomputeRound({
          specFile, baselineFile, projectDir, outFile,
          ...(evidenceFile ? { evidenceFile } : {}),
        });
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        // 0 means the reading was complete and it found nothing outside of
        // the write face. 3 means that it found something, or that it could
        // not see everything: an incomplete reading is not a clean one.
        return result.ok && result.conclusion === "clean" ? 0 : 3;
      }
      if (sub === "grant-check") {
        const argv = process.argv.slice(2);
        const specFile = optionValueOf(argv, "spec");
        const profile = optionValueOf(argv, "profile");
        if (!specFile || !profile) {
          process.stderr.write("maef work-loop grant-check --spec <file> --profile <grant.json> [--facts <file>]\n");
          return 2;
        }
        // The commands that the owner took out of the round are read from
        // the facts of the package, so that the difference that the owner
        // ordered is not reported as a difference of the grant.
        let excluded: string[] = [];
        const factsFile = optionValueOf(argv, "facts");
        if (factsFile) {
          try {
            const facts = JSON.parse(readFileSync(factsFile, "utf8")) as { excluded_commands?: unknown };
            excluded = Array.isArray(facts.excluded_commands)
              ? facts.excluded_commands.filter((entry): entry is string => typeof entry === "string") : [];
          } catch {
            process.stderr.write("the facts of the package cannot be read\n");
            return 3;
          }
        }
        // The comparison is done by the program: the frozen spec and the
        // standing grant are read and compared, entry by entry.
        const result = compareSpecWithGrant(specFile, profile, excluded);
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        return result.ok && result.within_grant ? 0 : 3;
      }
      if (sub === "budget-status") {        const status = statusWorkLoopCommand({ runId: required(flags, "run-id"), ...(flags["run-dir"] ? { runDir: flags["run-dir"] } : {}) });
        const budget = status.budget as {total:number;reserved:number;consumed:number};
        if (!budget || ![budget.total,budget.reserved,budget.consumed].every(Number.isFinite)) return 3;
        const remaining = budget.total - budget.reserved - budget.consumed;
        process.stdout.write(`${JSON.stringify({ ...budget, remaining, state: status.state,
          approaching_limit: remaining <= 2, completed_reports: status.reports, pauses: status.pauses,
          additional_dispatches_estimate: null, model_tokens: null, money: null,
          next_action: "追加需明确grant文件；先核对未知消息，不重发旧键；费用与模型额度另计" }, null, 2)}\n`); return 0;
      }
      if (sub === "check-output") {
        const role = flags["role"], file = flags["file"];
        if (!file || !["orchestrator", "builder", "guardian"].includes(role ?? "")) return 2;
        let result;
        try { if (statSync(file).size > 4 * 1024 * 1024) throw new Error("draft too large"); result = checkRoleOutput(readFileSync(file, "utf8"), role as "orchestrator" | "builder" | "guardian", flags["schema-dir"] ?? `${repositoryRoot()}/schemas`); }
        catch { process.stdout.write('{"valid":false,"problem":"output_check_refused"}\n'); return 3; }
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`); return result.valid ? 0 : 3;
      }
      if (sub === "evidence") {
        const specFile = optionValueOf(process.argv.slice(2), "spec");
        const format = optionValueOf(process.argv.slice(2), "format") ?? "text";
        if (!specFile || !["text", "json"].includes(format)) {
          process.stderr.write("maef work-loop evidence --spec <file> [--format text|json]\n");
          return 2;
        }
        const evidence = readRoundEvidence({ specFile });
        process.stdout.write(format === "json" ? `${JSON.stringify(evidence, null, 2)}\n` : renderRoundEvidence(evidence));
        return evidence.ok ? 0 : 3;
      }
      if (sub === "requests") {
        const specFile = optionValueOf(process.argv.slice(2), "spec");
        const format = optionValueOf(process.argv.slice(2), "format") ?? "text";
        if (!specFile || !["text", "json"].includes(format)) {
          process.stderr.write("maef work-loop requests --spec <file> [--format text|json]\n");
          return 2;
        }
        const requests = readRoundRequests({ specFile });
        process.stdout.write(format === "json" ? `${JSON.stringify(requests, null, 2)}\n` : renderRoundRequests(requests));
        return requests.ok ? 0 : 3;
      }
      if (sub === "batch") {
        const action = flags.__sub2;
        const planFile = optionValueOf(process.argv.slice(2), "plan");
        const stateFile = optionValueOf(process.argv.slice(2), "state");
        const approvalFile = optionValueOf(process.argv.slice(2), "approval");
        const outFile = optionValueOf(process.argv.slice(2), "out");
        const format = optionValueOf(process.argv.slice(2), "format") ?? "text";
        if (!planFile || !["validate", "show", "next", "advance", "start-next"].includes(action ?? "") || !["text", "json"].includes(format)) {
          process.stderr.write("maef work-loop batch validate|show|next|advance|start-next --plan <file> [--state <file>] [--approval <file>] [--out <file>] [--format text|json]\n");
          return 2;
        }
        const options = {
          ...(stateFile ? { stateFile } : {}),
          ...(approvalFile ? { approvalFile } : {}),
        };
        if (action === "validate") {
          const reading = readBatch(planFile, options);
          const ok = reading.ok;
          process.stdout.write(format === "json" ? `${JSON.stringify(reading, null, 2)}\n` : renderBatch(reading));
          return ok ? 0 : 3;
        }
        if (action === "show") {
          const reading = readBatch(planFile, options);
          process.stdout.write(format === "json" ? `${JSON.stringify(reading, null, 2)}\n` : renderBatch(reading));
          return reading.ok ? 0 : 3;
        }
        if (action === "advance") {
          const advance = readBatchAdvance(planFile, { ...options, ...(outFile ? { outFile } : {}) });
          process.stdout.write(format === "json" ? `${JSON.stringify(advance, null, 2)}\n` : renderBatchAdvance(advance));
          return advance.ok ? 0 : 3;
        }
        if (action === "start-next") {
          // 批次批准之后自动起下一轮：把派生出来的那张任务变成一轮已经
          // 开跑的真实轮。这一步需要项目目录（轮次在项目里跑），也
          // 需要批次批准（一次批准代替每张任务各自的批准）。
          const argv = process.argv.slice(2);
          const projectDir = optionValueOf(argv, "project");
          if (!projectDir || !approvalFile) {
            process.stderr.write("maef work-loop batch start-next --plan <file> --approval <file> --project <dir> [--state <file>] [--runtime-root <path>] [--profile <file>] [--prepare-only] [--format text|json]\n");
            return 2;
          }
          const started = await startNextBatchRound({
            planFile,
            approvalFile,
            projectDir,
            ...(stateFile ? { stateFile } : {}),
            ...(optionValueOf(argv, "runtime-root") ? { runtimeRoot: optionValueOf(argv, "runtime-root")! } : {}),
            ...(optionValueOf(argv, "profile") ? { profileFile: optionValueOf(argv, "profile")! } : {}),
            ...(optionValueOf(argv, "prepare-only") ? { prepareOnly: true } : {}),
            env: process.env,
          });
          process.stdout.write(format === "json" ? `${JSON.stringify(started, null, 2)}\n` : renderBatchStart(started));
          // 0：这一轮起起来了（并且跑完了）；1：这一轮起了但没跑完；
          // 3：这一轮被拒了，拒因说清缺什么。
          if (!started.ok && started.run === null) return 3;
          return started.run === null ? 0 : started.run.exit_code;
        }
        const next = readNextTask(planFile, options);
        process.stdout.write(format === "json" ? `${JSON.stringify(next, null, 2)}\n` : renderNextTask(next));
        return next.ok ? 0 : 3;
      }
      if (sub === "command-scope") {        const specFile = optionValueOf(process.argv.slice(2), "spec");
        const command = optionValueOf(process.argv.slice(2), "command");
        const role = optionValueOf(process.argv.slice(2), "role");
        const format = optionValueOf(process.argv.slice(2), "format") ?? "text";
        if (!specFile || command === null || !["text", "json"].includes(format)) {
          process.stderr.write('maef work-loop command-scope --spec <file> --command "<整串命令>" [--role orchestrator|builder|guardian] [--format text|json]\n');
          return 2;
        }
        if (role !== null && !["orchestrator", "builder", "guardian"].includes(role)) {
          process.stderr.write("--role 只接受 orchestrator、builder、guardian\n");
          return 2;
        }
        const scope = readCommandScope(specFile, command, role === null ? undefined : (role as "orchestrator" | "builder" | "guardian"));
        process.stdout.write(format === "json" ? `${JSON.stringify(scope, null, 2)}\n` : renderCommandScope(scope));
        if (!scope.ok) return 3;
        return scope.roles.some((verdict) => verdict.granted) ? 0 : 3;
      }
      if (sub === "report-digest") {
        const specFile = optionValueOf(process.argv.slice(2), "spec");
        const format = optionValueOf(process.argv.slice(2), "format") ?? "text";
        const runId = optionValueOf(process.argv.slice(2), "run-id");
        const outDir = optionValueOf(process.argv.slice(2), "out-dir");
        const capText = optionValueOf(process.argv.slice(2), "summary-cap");
        if (!specFile || !["text", "json"].includes(format)
          || ("format" in flags && optionValueOf(process.argv.slice(2), "format") === null)
          || ("run-id" in flags && runId === null)
          || ("out-dir" in flags && outDir === null)
          || ("summary-cap" in flags && capText === null)) {
          process.stderr.write("maef work-loop report-digest --spec <file> [--run-id <id>] [--out-dir <dir>] [--summary-cap <n>] [--format text|json]\n");
          return 2;
        }
        const cap = capText === null ? undefined : Number(capText);
        if (cap !== undefined && (!Number.isSafeInteger(cap) || cap <= 0)) {
          process.stderr.write("maef work-loop report-digest --spec <file> [--summary-cap <n>] (the cap is a positive whole number of characters)\n");
          return 2;
        }
        const digest = readReportDigest({
          specFile,
          ...(runId ? { runId } : {}),
          ...(outDir ? { outDir } : {}),
          ...(cap === undefined ? {} : { summaryCap: cap }),
        });
        process.stdout.write(format === "json" ? `${JSON.stringify(digest, null, 2)}\n` : renderReportDigest(digest));
        return digest.ok ? 0 : 3;
      }
      if (sub === "report") {
        const specFile = optionValueOf(process.argv.slice(2), "spec");
        const format = optionValueOf(process.argv.slice(2), "format") ?? "text";
        const runId = optionValueOf(process.argv.slice(2), "run-id");
        if (!specFile || !["text", "json"].includes(format)
          || ("format" in flags && optionValueOf(process.argv.slice(2), "format") === null)
          || ("run-id" in flags && runId === null)) {
          process.stderr.write("maef work-loop report --spec <file> [--run-id <id>] [--format text|json]\n");
          return 2;
        }
        const report = readRoundReport({ specFile, ...(runId ? { runId } : {}) });
        process.stdout.write(format === "json" ? `${JSON.stringify(report, null, 2)}\n` : renderRoundReport(report));
        return report.ok ? 0 : 3;
      }
      if (sub === "start") {
        if (refuseLowLevelEntry("maef work-loop start --config")) return 3;
        const result = await startWorkLoopCommand({
          configPath: required(flags, "config"),
          ...(flags["run-dir"] ? { runDir: flags["run-dir"] } : {}),
          ...(flags["schema-dir"] ? { schemaDir: flags["schema-dir"] } : {}),
        });
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        return workLoopExitCodeOf(result);
      }
      if (sub === "resume-run") {
        if (refuseLowLevelEntry("maef work-loop resume-run")) return 3;
        // The words of the owner come from the command line or from the
        // environment. The host that starts this command hands them over
        // in the environment, so that they do not stand in the list of
        // the processes of the machine.
        const note = optionValueOf(process.argv.slice(2), "note");
        const runId = optionValueOf(process.argv.slice(2), "run-id");
        const release = optionValueOf(process.argv.slice(2), "release");
        const result = await resumeWorkLoopCommand({
          configPath: required(flags, "config"),
          ...(runId ? { runId } : {}),
          ...(note ? { note } : {}),
          ...(flags["run-dir"] ? { runDir: flags["run-dir"] } : {}),
          ...(flags["schema-dir"] ? { schemaDir: flags["schema-dir"] } : {}),
          ...(flags["budget-grant"] ? { budgetGrant: readBudgetGrantFile(flags["budget-grant"]) } : {}),
          ...(release ? { releaseDispatchId: release } : {}),
        });
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        return workLoopExitCodeOf(result);
      }
      if (sub === "status") {
        const runId = required(flags, "run-id");
        const runDir = flags["run-dir"];
        if (flags.format === "text") {
          // The text of the terminal and the text of the desktop panel come
          // from the same snapshot and from the same renderer.
          process.stdout.write(
            `${statusWorkLoopText({ runId, ...(runDir ? { runDir } : {}) })}\n`,
          );
          return 0;
        }
        const result = statusWorkLoopCommand({
          runId,
          ...(runDir ? { runDir } : {}),
        });
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        return 0;
      }
      if (sub === "plan" || sub === "run" || sub === "resume") {
        // The three commands of a round read their options from the command
        // line directly: the general parser cannot tell an option that
        // carries a value from an option that stands alone, and an option
        // without a value is a usage error and not a path.
        const line = readRoundCommandLine(process.argv.slice(2));
        const usage = checkRoundCommandLine(sub, line);
        if (usage !== null) {
          process.stderr.write(`${usage.answer.error}\n\n${ROUND_COMMAND_USAGE}\n`);
          return usage.exitCode;
        }
        const specFile = line.specFile as string;
        const approvalFile = line.approvalFile as string;
        if (sub === "plan") {
          const result = planRoundCommand({ specFile, approvalFile });
          process.stdout.write(`${JSON.stringify(result.answer, null, 2)}\n`);
          return result.exitCode;
        }
        if (sub === "run") {
          // The reading of the upstream quota is taken once before the
          // round starts. It is a reading and not a gate: the round goes
          // on whatever it says, and the reading is written into the
          // ledger of the quota, not into the answer of the command.
          await probeQuotaBeforeRun(specFile);
          // The credential of the round is read by the runner out of the
          // environment of this process; it is never written down and
          // never printed.
          const result = await runRoundCommand({ specFile, approvalFile, env: process.env });
          process.stdout.write(`${JSON.stringify(result.answer, null, 2)}\n`);
          return result.exitCode;
        }
        // A resume without the words of the owner is refused by the runner
        // (MAEFRUN-RSM-001, exit code 3). The CLI does not turn it into
        // another behaviour.
        const result = await resumeRoundCommand({
          specFile,
          approvalFile,
          note: line.note ?? "",
          env: process.env,
          budgetGrantFile: line.budgetGrantFile,
          releaseDispatchId: line.releaseDispatchId,
        });
        process.stdout.write(`${JSON.stringify(result.answer, null, 2)}\n`);
        return result.exitCode;
      }
      process.stderr.write(USAGE);
      return 2;
    }
    default:
      process.stderr.write(`unknown command: ${command}\n\n${USAGE}`);
      return 2;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    if (error instanceof MaefError) {
      process.stderr.write(
        `${JSON.stringify({ error: { code: error.code, message: error.message } })}\n`,
      );
    } else {
      process.stderr.write(`${JSON.stringify({ error: { code: "INTERNAL", message: String(error) } })}\n`);
    }
    process.exitCode = 1;
  });

function readBudgetGrantFile(file: string): unknown {
  try { return JSON.parse(readFileSync(file, "utf8")); }
  catch { throw new MaefError("INVALID_INPUT", "budget grant file is not readable JSON"); }
}

/**
 * The reading of the upstream quota, taken once before a round starts.
 *
 * The reading is a reading: it does not gate the round, and the round
 * goes on whatever it says. It is taken because a round that starts into a
 * plan that has no room left used to spend its whole budget on the first
 * dispatch and come back with nothing at all.
 *
 * The reading is written into the ledger of the quota **and** into the
 * evidence of the round, so that a round that ran into an exhausted plan
 * still carries a reading of what the plan said. A reading that could
 * not be taken is a missing reading, and it never stops the round.
 */
async function probeQuotaBeforeRun(specFile: string): Promise<void> {
  const result = await probeQuotaBeforeRound({ specFile, env: process.env });
  process.stderr.write(`${renderPreRunQuota(result)}\n`);
}
