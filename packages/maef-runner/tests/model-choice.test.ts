import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkManagedRound, prepareRound } from "../src/prepare.js";
import { modelPreferenceFile, readProjectModelChoice, saveProjectModelChoice, validModelChoice } from "../src/model-choice.js";
import { readRoundSpec } from "../src/round-spec.js";
import { fixtureModelChoice, fixturePreferenceRoot, makeRoundFixture } from "./helpers.js";

describe("owner model selection and explicitly authorized project reuse", () => {
  it("asks before preparing rather than silently taking the draft spec's model", () => {
    const f = makeRoundFixture();
    try {
      const result = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile });
      expect(result.problem).toBe("model_selection_required");
      expect(result.question).toContain("provider");
      expect(existsSync(join(f.paths.packageRoot, "managed"))).toBe(false);
      expect(existsSync(f.ledgerFile)).toBe(false);
    } finally { f.cleanup(); }
  });

  it("puts one choice in the config, scope and minimal provider config; a one-off choice is not remembered", () => {
    const f = makeRoundFixture({ twoRoots: true });
    try {
      const selected = fixtureModelChoice();
      const result = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: selected });
      const spec = readRoundSpec(result.spec_file!);
      const config = JSON.parse(readFileSync(spec.materials.config, "utf8"));
      expect(spec.provider.id).toBe(selected.providerId);
      expect(spec.provider.model).toBe(selected.modelId);
      expect(config.provider_id).toBe(selected.providerId);
      expect(config.model_id).toBe(selected.modelId);
      expect(config.scope.provider_id).toBe(selected.providerId);
      expect(config.scope.model_id).toBe(selected.modelId);
      expect(config.model_selection.reused).toBe(false);
      const instance = JSON.parse(readFileSync(spec.materials.instance_config, "utf8"));
      expect(instance.providers[selected.providerId].models).toEqual({ [selected.modelId]: {} });
      expect(instance.providers[selected.providerId].settings.apiKey).toBe("{env:MINIMAX_API_KEY_GO}");
      expect(readProjectModelChoice(fixturePreferenceRoot(f), f.projectDir)).toBeNull();
      expect(existsSync(modelPreferenceFile(fixturePreferenceRoot(f), f.projectDir))).toBe(false);
      expect(checkManagedRound(result.spec_file!)).toBe(true);
      config.model_id = "different-model";
      writeFileSync(spec.materials.config, JSON.stringify(config));
      expect(checkManagedRound(result.spec_file!)).toBe(false);
    } finally { f.cleanup(); }
  });

  it("reuses only the explicit project grant in a later round and does not share it with another project", () => {
    const f = makeRoundFixture({ twoRoots: true });
    try {
      const choice = { ...fixtureModelChoice(), reuse: "project" as const };
      const first = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: choice });
      expect(first.ok).toBe(true);
      expect(readProjectModelChoice(fixturePreferenceRoot(f), f.projectDir)).toEqual(choice);
      const next = { ...f.spec, run_id: "run-model-next", attempt_ledger: join(f.root, "attempt-ledger", "next.json") };
      const nextFile = join(f.root, "next-spec.json");
      writeFileSync(nextFile, JSON.stringify(next));
      const result = prepareRound({ specFile: nextFile, requestFile: f.taskInputFile });
      expect(result.ok).toBe(true);
      expect(result.model_selection!.reused).toBe(true);
      expect(result.model_selection!.model_id).toBe(choice.modelId);
      const other = join(f.root, "other-project"); mkdirSync(other);
      expect(readProjectModelChoice(fixturePreferenceRoot(f), other)).toBeNull();
    } finally { f.cleanup(); }
  });

  it("supports changing or revoking the default without changing already frozen runs", () => {
    const f = makeRoundFixture();
    try {
      const original = { ...fixtureModelChoice(), reuse: "project" as const };
      const prepared = prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: original });
      const before = readFileSync(prepared.spec_file!);
      const changed = { ...original, modelId: "another-model", source: "synthetic-new-owner-reply" };
      saveProjectModelChoice(fixturePreferenceRoot(f), f.projectDir, changed);
      expect(readProjectModelChoice(fixturePreferenceRoot(f), f.projectDir)?.modelId).toBe("another-model");
      saveProjectModelChoice(fixturePreferenceRoot(f), f.projectDir, null);
      expect(readProjectModelChoice(fixturePreferenceRoot(f), f.projectDir)).toBeNull();
      expect(readFileSync(prepared.spec_file!)).toEqual(before);
    } finally { f.cleanup(); }
  });

  it("does not use damaged grants or fill half a new selection from an old default", () => {
    const f = makeRoundFixture();
    try {
      saveProjectModelChoice(fixturePreferenceRoot(f), f.projectDir, { ...fixtureModelChoice(), reuse: "project" });
      const partial = { ...fixtureModelChoice(), modelId: "" };
      expect(prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: partial }).problem).toBe("model_selection_required");
      const file = modelPreferenceFile(fixturePreferenceRoot(f), f.projectDir);
      writeFileSync(file, "damaged preference");
      expect(readProjectModelChoice(fixturePreferenceRoot(f), f.projectDir)).toBeNull();
      expect(prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile }).problem).toBe("model_selection_required");
      expect(existsSync(join(f.paths.packageRoot, "managed"))).toBe(false);
    } finally { f.cleanup(); }
  });

  it("rejects unsupported routes and unknown choice fields without creating materials", () => {
    const f = makeRoundFixture();
    try {
      expect(prepareRound({ specFile: f.specFile, requestFile: f.taskInputFile, ownerChoice: {
        ...fixtureModelChoice(), providerId: "unverified-provider",
      } }).problem).toBe("unsupported_provider");
      expect(validModelChoice({ ...fixtureModelChoice(), privateValue: "not-allowed" })).toBe(false);
      expect(validModelChoice({ ...fixtureModelChoice(), source: "" })).toBe(false);
      expect(existsSync(join(f.paths.packageRoot, "managed"))).toBe(false);
    } finally { f.cleanup(); }
  });
});
