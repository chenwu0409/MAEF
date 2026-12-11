/**
 * The public surface of the work-loop package.
 *
 * The package holds the host of a three-role run: the service, the
 * persistent store, the policy checks, the contracts and the synthetic
 * stand-in. It does not touch a native session, a model or a provider.
 */

export * from "./types.js";
export * from "./errors.js";
export * from "./port.js";
export * from "./deadline.js";
export * from "./policy.js";
export * from "./schema.js";
export * from "./contracts.js";
export * from "./answer-shape.js";
export * from "./authorization-files.js";
export * from "./protocol.js";
export * from "./attribution.js";
export * from "./checkpoint.js";
export * from "./task-contract.js";
export * from "./context-water-level.js";
export * from "./read-position-ledger.js";
export * from "./compaction-keep-set.js";
export * from "./compaction-self-check.js";
export * from "./source-index.js";
export * from "./handover.js";
export * from "./store.js";
export * from "./service.js";
export * from "./team.js";
export * from "./baseline.js";
export * from "./project-rules.js";
export * from "./fakes/scripts.js";
export * from "./fakes/fake-port.js";
export * from "./fakes/project-fixture.js";
export * from "./fakes/baseline-fixture.js";
export { runFakeDemo, describe } from "./demo.js";

export * from "./model-failure.js";
export * from "./budget.js";
export * from "./output-check.js";
export * from "./batch-plan.js";
export * from "./self-decision.js";
