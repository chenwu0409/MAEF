#!/usr/bin/env node
import { MaefError } from "@maef/core";
import { commands, type CommandContext } from "./commands.js";
import {
  dataDirFor,
  runDirFor,
  startCoreCommand,
  stopCoreCommand,
} from "./core-commands.js";

const USAGE = `maef - MAEF local control CLI

Usage:
  maef core start [--data-dir <path>] [--run-dir <path>] [--allowed-root <path>] [--port <n>]
  maef core stop [--run-dir <path>]
  maef info
  maef register --root <absolute-path> [--name <name>]
  maef init --project <projectId> --mode simple|team --request-id <id>
  maef status --project <projectId> [--operation <operationId>] [--format json|text]
  maef reconcile --project <projectId>
  maef resume --project <projectId> --operation <operationId>

The CLI talks to the running MAEF Core over the loopback control API.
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
  return { command, flags };
}

function required(flags: Record<string, string>, name: string): string {
  const value = flags[name];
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
