import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { prepareRound, checkManagedRound } from "../src/prepare.js";
import { readRoundSpec, scopeFactsOf, resolveRoundPaths } from "../src/round-spec.js";
import { readProjectRoleModelChoice, saveProjectModelChoice, saveProjectRoleModelChoice } from "../src/model-choice.js";
import { makeRoundFixture, fixtureModelChoice, fixturePreferenceRoot, writeApproval, runnerEnv, runnerDeps } from "./helpers.js";
import { runRound } from "../src/run.js";
import type { OwnerRoleModelChoice } from "../src/model-choice.js";

function choice(): OwnerRoleModelChoice { return { source: "synthetic-role-owner-reply", reuse: "once", roles: {
  orchestrator: { provider_id: "minimax-cn-coding-plan-go", model_id: "reasoning-model" },
  builder: { provider_id: "minimax-cn-coding-plan-go", model_id: "coding-model" },
  guardian: { provider_id: "minimax-cn-coding-plan", model_id: "review-model" },
} }; }
describe("independent role model preparation", () => {
  it("merges providers without losing two models on one route and freezes each role into scope", () => {
    const f = makeRoundFixture(); try {
      const c = choice(); const result = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerRoles: c });
      expect(result.ok).toBe(true); const spec = readRoundSpec(result.spec_file!);
      const config = JSON.parse(readFileSync(spec.materials.config, "utf8"));
      expect(config.role_models).toEqual(c.roles); expect(config.scope.role_models).toEqual(c.roles);
      expect(scopeFactsOf(spec, resolveRoundPaths(spec)).role_models).toEqual(spec.role_models);
      expect(spec.role_models!.guardian.credential_env).toBe("MINIMAX_API_KEY_STARTER");
      const instance = JSON.parse(readFileSync(spec.materials.instance_config, "utf8"));
      expect(Object.keys(instance.providers)).toHaveLength(2);
      expect(Object.keys(instance.providers["minimax-cn-coding-plan-go"].models)).toEqual(["reasoning-model", "coding-model"]);
      expect(checkManagedRound(result.spec_file!)).toBe(true);
      config.role_models.guardian.model_id = "other"; writeFileSync(spec.materials.config, JSON.stringify(config));
      expect(checkManagedRound(result.spec_file!)).toBe(false);
      expect(readProjectRoleModelChoice(fixturePreferenceRoot(f), f.projectDir)).toBeNull();
    } finally { f.cleanup(); }
  });
  it("reuses explicit role settings in another round, permits one-role changes, and revokes them", () => {
    const f = makeRoundFixture({ twoRoots: true }); try {
      const c = { ...choice(), reuse: "project" as const };
      expect(prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerRoles: c }).ok).toBe(true);
      expect(readProjectRoleModelChoice(fixturePreferenceRoot(f), f.projectDir)).toEqual(c);
      const nextFile = join(f.root, "next-role-spec.json");
      writeFileSync(nextFile, JSON.stringify({ ...f.spec, run_id: "run-role-next" }));
      const next = prepareRound({ specFile: nextFile, requestFile: f.taskInputFile });
      expect(next.ok).toBe(true); expect(next.model_selection?.roles).toEqual(c.roles); expect(next.model_selection?.reused).toBe(true);
      const changed = { ...c, roles: { ...c.roles, builder: { ...c.roles.builder, model_id: "new-code" } } };
      saveProjectRoleModelChoice(fixturePreferenceRoot(f), f.projectDir, changed);
      expect(readProjectRoleModelChoice(fixturePreferenceRoot(f), f.projectDir)?.roles.builder.model_id).toBe("new-code");
      expect(JSON.parse(readFileSync(next.spec_file!, "utf8")).role_models.builder.model_id).toBe("coding-model");
      saveProjectModelChoice(fixturePreferenceRoot(f), f.projectDir, null);
      expect(readProjectRoleModelChoice(fixturePreferenceRoot(f), f.projectDir)).toBeNull();
    } finally { f.cleanup(); }
  });
  it("asks again for a legacy uniform grant, incomplete role map or unsupported route", () => {
    const f = makeRoundFixture(); try {
      saveProjectModelChoice(fixturePreferenceRoot(f), f.projectDir, { ...fixtureModelChoice(), reuse: "project" });
      expect(prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile }).problem).toBe("model_selection_required");
      const partial = choice(); delete (partial.roles as Partial<typeof partial.roles>).guardian;
      expect(prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerRoles: partial }).problem).toBe("model_selection_required");
      const unknown = choice(); (unknown.roles.guardian as {provider_id:string}).provider_id = "unknown-route";
      expect(prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerRoles: unknown }).problem).toBe("unsupported_provider");
      expect(existsSync(join(f.paths.packageRoot, "managed"))).toBe(false);
    } finally { f.cleanup(); }
  });
  it("requires every selected route credential before reserving the attempt and injects only those routes", async () => {
    for (const includeSecondary of [false, true]) {
      const f = makeRoundFixture(); try {
        const prepared = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerRoles: choice() });
        const spec = readRoundSpec(prepared.spec_file!); const paths = resolveRoundPaths(spec);
        writeApproval(f.approvalFile, spec, prepared.spec_file!, paths);
        let spawned = false; let secondary: string | undefined;
        const env = { ...runnerEnv(), ...(includeSecondary ? { MINIMAX_API_KEY_STARTER: "synthetic-secondary" } : {}),
          UNAPPROVED_API_KEY: "must-not-be-inherited" };
        const result = await runRound({ specFile: prepared.spec_file!, approvalFile: f.approvalFile, env,
          deps: runnerDeps({ runPhases: undefined, spawnImpl: (_cmd: unknown, _args: unknown, opts: {env:Record<string,string>}) => {
            spawned = true; secondary = opts.env.MINIMAX_API_KEY_STARTER;
            expect(opts.env.UNAPPROVED_API_KEY).toBeUndefined();
            throw new Error("synthetic spawn boundary; no real process");
          } }) as never });
        if (!includeSecondary) {
          expect(result.refused).toBe(true); expect(spawned).toBe(false); expect(existsSync(f.ledgerFile)).toBe(false);
        } else { expect(spawned).toBe(true); expect(secondary).toBe("synthetic-secondary"); }
        expect(JSON.stringify(result)).not.toContain("synthetic-secondary");
      } finally { f.cleanup(); }
    }
  });

});
