/**
 * The contract of the spec of a round.
 *
 * The structure is checked against `schemas/round-spec.schema.json`; the
 * rules that a JSON Schema cannot express are checked by the runner: the
 * two ports have to be different, the ledger of the attempt has to live
 * inside the approved temporary root and the evidence of the round has to
 * live inside the project directory.
 */

import { describe, expect, it } from "vitest";
import { checkScopeFacts, readRoundSpec, validateRoundSpec } from "../src/round-spec.js";
import { SAFETY_CODES } from "../src/lib/contract.js";
import { makeRoundFixture } from "./helpers.js";

describe("the contract of the spec of a round", () => {
  it("accepts the spec of the fixture", () => {
    const fixture = makeRoundFixture();
    try {
      const verdict = validateRoundSpec(fixture.spec);
      expect(verdict.problems).toEqual([]);
      expect(verdict.ok).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a spec whose two ports are the same", () => {
    const fixture = makeRoundFixture({
      mutateSpec: (spec) => {
        spec.core_port = spec.instance_port;
      },
    });
    try {
      const problems = checkScopeFacts(fixture.spec);
      expect(problems.join("; ")).toContain("the two ports have to be different");
      expect(() => readRoundSpec(fixture.specFile)).toThrowError(/MAEFRUN-CFG-003/);
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a spec whose ledger of the attempt is outside the temporary root", () => {
    const fixture = makeRoundFixture({
      mutateSpec: (spec) => {
        spec.attempt_ledger = "C:/somewhere-else/attempt.json";
      },
    });
    try {
      expect(checkScopeFacts(fixture.spec).join("; ")).toContain("ledger of the attempt");
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a spec whose data of the instance is outside the temporary root", () => {
    const fixture = makeRoundFixture({
      mutateSpec: (spec) => {
        spec.instance_data_dir = "C:/somewhere-else/instance-data";
      },
    });
    try {
      expect(checkScopeFacts(fixture.spec).join("; ")).toContain("isolated instance");
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a spec that grants a host to a role", () => {
    const fixture = makeRoundFixture({
      mutateSpec: (spec) => {
        spec.roles.builder.network = ["https://example.invalid"];
      },
    });
    try {
      expect(checkScopeFacts(fixture.spec).join("; ")).toContain("was granted a host");
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a spec that carries a field of its own", () => {
    const fixture = makeRoundFixture();
    try {
      const spec = { ...fixture.spec, unknown_field: true } as unknown;
      const verdict = validateRoundSpec(spec);
      expect(verdict.ok).toBe(false);
      expect(verdict.problems.join("; ")).toContain("not part of the contract");
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a spec whose digest of the installation is not a digest", () => {
    const fixture = makeRoundFixture({
      mutateSpec: (spec) => {
        spec.provider.native_binary.sha256 = "not-a-digest";
      },
    });
    try {
      const verdict = validateRoundSpec(fixture.spec);
      expect(verdict.ok).toBe(false);
      expect(verdict.problems.join("; ")).toContain("does not match");
    } finally {
      fixture.cleanup();
    }
  });

  it("refuses a spec that does not exist", () => {
    expect(() => readRoundSpec("C:/nowhere/round-spec.json")).toThrowError(
      new RegExp(SAFETY_CODES.spec_missing),
    );
  });
});
