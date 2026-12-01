/**
 * The write face of a round that met a build.
 *
 * The unit of the rule is in `derived-output.test.ts`: this file holds the
 * **round** of it, with the evidence and the steps.
 *
 * The case is the one of the real round of meet-us on 2026-11-28: the
 * build of the round removed a stale product of an earlier round, and the
 * round was told that the write face was broken. The reviewer had written
 * in its report that it had removed nothing at all.
 *
 * | the case | what it shows |
 * |---|---|
 * | "a build that removed its products does not fail the round" | the round ends well and the products are named in the evidence |
 * | "a source that is deleted still fails the round" | the protection of the source is unchanged |
 */

import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runRound } from "../src/run.js";
import { makeRoundFixture, runnerDeps, runnerEnv } from "./helpers.js";

describe("the write face of a round that met a build", () => {
  it("does not fail the round when a build removed its products", async () => {
    const fixture = makeRoundFixture({
      // The write face of the round is the whole of its directory: the
      // rule of a path is the rule of the framework, and `a/**` is the
      // directory and everything below it.
      mutateSpec: (spec) => {
        const face = `${spec.project_dir.replace(/\\/g, "/")}/packages/maef-fixture/**`;
        for (const role of ["orchestrator", "builder", "guardian"] as const) {
          spec.roles[role] = { ...spec.roles[role], write: [face] };
        }
      },
    });
    try {
      // The build output of the project lies inside the write face of the
      // round, and a product of an earlier round is in it.
      const product = join(fixture.writeDir, "target", "classes", "Stale.class");
      mkdirSync(join(fixture.writeDir, "target", "classes"), { recursive: true });
      writeFileSync(product, "the stale product of an earlier round\n", { encoding: "utf8" });

      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          runPhases: async () => {
            // The build of the round: the stale product is gone.
            unlinkSync(product);
            return {
              children: [],
              discovery: null,
              readiness: null,
              workLoop: null,
              failure: null,
            };
          },
        }) as never,
      });

      const step = outcome.steps.find((entry) => entry.name === "verify_write_face");
      expect(step?.ok).toBe(true);
      expect(outcome.ok).toBe(true);
      // The products are recorded: the fact is visible and not hidden.
      const evidence = JSON.parse(readFileSync(String(outcome.file), "utf8")) as {
        write_face: { derived: string[] };
      };
      expect(evidence.write_face.derived.some((entry) => entry.includes("Stale.class"))).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  it("still fails the round when a source file is deleted", async () => {
    const fixture = makeRoundFixture({
      mutateSpec: (spec) => {
        const face = `${spec.project_dir.replace(/\\/g, "/")}/packages/maef-fixture/**`;
        for (const role of ["orchestrator", "builder", "guardian"] as const) {
          spec.roles[role] = { ...spec.roles[role], write: [face] };
        }
      },
    });
    try {
      const source = join(fixture.writeDir, "product.ts");
      writeFileSync(source, "the source of the round\n", { encoding: "utf8" });

      const outcome = await runRound({
        specFile: fixture.specFile,
        approvalFile: fixture.approvalFile,
        env: runnerEnv(),
        deps: runnerDeps({
          runPhases: async () => {
            unlinkSync(source);
            return {
              children: [],
              discovery: null,
              readiness: null,
              workLoop: null,
              failure: null,
            };
          },
        }) as never,
      });

      const step = outcome.steps.find((entry) => entry.name === "verify_write_face");
      expect(step?.ok).toBe(false);
      expect(step?.detail).toContain("product.ts");
      expect(outcome.ok).toBe(false);
    } finally {
      fixture.cleanup();
    }
  });
});
