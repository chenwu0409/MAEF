/**
 * The provider routes that this repository has verified for OpenCode 2.3.0.
 *
 * The isolated configuration of a run names a provider of the runtime.
 * The runtime of 2.3.0 resolves a **package** for a provider, and it
 * resolves one only for a provider id that its own registry holds. A
 * provider entry that names a canonical id is an **alias**: the runtime
 * copies the package and the endpoint of the canonical provider over to
 * the alias. A canonical that the registry does not hold therefore
 * resolves to no package at all, and the run fails before it sends
 * anything upstream.
 *
 * That failure was proven by the run of this repository that answered
 * for real: the isolated configuration pointed the canonical at the
 * alias itself, the package came out empty, and the runtime refused the
 * route with `UnsupportedPackageError` **before any upstream request**
 * (`docs/reviews/MAEF-native-message-probe-run-05-result.md`).
 *
 * The names below are the ones that this repository has **verified**:
 *
 * - the canonical ids of the Minimax family that the registry of 2.3.0
 *   holds were read out of the binary of the fixed version; the same
 *   document records that the id of the alias is not among them;
 * - the alias, its canonical, its credential variable and the shape of
 *   its entry are the ones of the isolated configuration that answered
 *   for real, and they are the ones of the owner's own configuration
 *   (`docs/reviews/MAEF-native-message-probe-run-01-result.md`).
 *
 * A route that is not on the list is **unknown**, and an unknown route
 * is not a legal route: the host refuses it instead of guessing. The
 * list covers the Minimax Token Plan routes only; another package needs
 * a verified entry here before a run may name it.
 *
 * The list holds **one entry per package** of the Token Plan, and two
 * packages of the plan are verified: the package of START (the provider
 * id `minimax-cn-coding-plan`, the credential variable
 * `MINIMAX_API_KEY_STARTER`) and the package of GO (the alias
 * `minimax-cn-coding-plan-go`, the credential variable
 * `MINIMAX_API_KEY_GO`). The two entries share one canonical, because
 * the registry of the runtime holds one provider for both of them, and
 * they differ in the variable that holds the credential: the check
 * judges the credential of a route against **its own** variable, so the
 * package of one route is never a legal route of the other.
 *
 * The catalogue of the running instance is **not** a substitute for this
 * check: the catalogue says which models an instance believes to be
 * reachable, and it says nothing about the package and the endpoint
 * behind a provider id.
 *
 * The same is true one level deeper: the **entry of a model** may carry
 * a model id, a package, settings, headers, a body and variants of its
 * own, and every one of them can move the request of that model to
 * another route. The top of the provider being legal does not make such
 * an entry legal. The only model definition that this repository has
 * verified is the **empty** one, and that is the only one that is
 * accepted.
 *
 * The check works on **facts** and not on a raw record: the facts hold
 * what the check needs and nothing else. In particular the credential of
 * a provider never enters the facts: the facts hold the **name** of the
 * variable that the credential comes from, and the name of a variable is
 * not a secret. Every name that the facts carry is untrusted, and the
 * diagnosis names it by its safe identifier.
 */

import { safeId, safeIds } from "./safe-id.js";

/** One route that this repository has verified. */
export interface VerifiedProviderRoute {
  /** The id that the isolated configuration gives to the provider. */
  readonly providerId: string;
  /** The canonical provider of the built-in catalogue that the alias names. */
  readonly canonical: string;
  /** The variable that holds the credential of this route. */
  readonly credentialEnv: string;
  /** The name that the owner gave to this route. */
  readonly name: string;
  /** Where the facts of this route were verified. */
  readonly evidence: readonly string[];
}

/**
 * The routes that a run may use.
 *
 * The list is short on purpose: every entry carries the place where its
 * facts were verified, so that a reviewer may check them.
 */
export const VERIFIED_PROVIDER_ROUTES: readonly VerifiedProviderRoute[] = Object.freeze([
  Object.freeze({
    providerId: "minimax-cn-coding-plan",
    canonical: "minimax-cn-coding-plan",
    credentialEnv: "MINIMAX_API_KEY_STARTER",
    name: "MiniMax Token Plan-START",
    evidence: Object.freeze([
      "docs/reviews/MAEF-native-message-probe-run-02-result.md: the isolated configuration that answered for real named the provider minimax-cn-coding-plan with the canonical minimax-cn-coding-plan, the credential of the route came from the variable MINIMAX_API_KEY_STARTER, and the runtime reported the provider id minimax-cn-coding-plan for the answer",
      "docs/reviews/MAEF-native-message-probe-run-01-result.md: the non-secret fields of the owner's own configuration name the same canonical and the same credential variable for that provider id",
    ]),
  }),
  Object.freeze({
    providerId: "minimax-cn-coding-plan-go",
    canonical: "minimax-cn-coding-plan",
    credentialEnv: "MINIMAX_API_KEY_GO",
    name: "MiniMax Token Plan-GO",
    evidence: Object.freeze([
      "docs/reviews/MAEF-native-message-probe-run-05-result.md: the isolated configuration that answered for real named the alias minimax-cn-coding-plan-go with the canonical minimax-cn-coding-plan, and the credential of the route came from the variable MINIMAX_API_KEY_GO",
      "docs/reviews/MAEF-native-message-probe-run-01-result.md: the non-secret fields of the owner's own configuration name the same canonical and the same credential variable for that alias",
    ]),
  }),
]);

/**
 * The provider ids that the registry of OpenCode 2.3.0 holds.
 *
 * The list covers the Minimax family, because that is the family that
 * this repository has read out of the binary of the fixed version. A
 * canonical outside the list is **unverified**, and an unverified
 * canonical is not a legal one.
 */
export const VERIFIED_REGISTERED_PROVIDER_IDS: readonly string[] = Object.freeze([
  "minimax",
  "minimax-cn",
  "minimax-coding-plan",
  "minimax-cn-coding-plan",
]);

/**
 * The fields that the verified entry of a provider carries.
 *
 * A field outside the list is refused: the host cannot prove that a
 * field it has never seen (a package, an endpoint of its own) still
 * describes the approved route.
 */
export const VERIFIED_PROVIDER_FIELDS: ReadonlySet<string> = new Set([
  "name",
  "canonical",
  "env",
  "settings",
  "models",
]);

/** The fields that the verified settings of a provider carry. */
export const VERIFIED_SETTINGS_FIELDS: ReadonlySet<string> = new Set(["apiKey"]);

/** What the check of a route found. */
export interface ProviderRouteCheck {
  /** Whether the entry is the route that was approved. */
  readonly ok: boolean;
  /** What is wrong with the entry. */
  readonly problems: readonly string[];
  /** What the host checked and found. */
  readonly details: readonly string[];
}

/**
 * The facts of the entry of one provider.
 *
 * The facts hold what the check of the route needs and nothing else:
 * the canonical that the entry names, the **name** of the variable that
 * the credential comes from, the names of the environment variables of
 * the entry, the fields that the verified route does not name and the
 * models of the entry with the fields of their definitions.
 *
 * The facts never hold the credential itself and never hold the value of
 * a header: a fact is written down and read by a human.
 */
export interface ProviderRouteFacts {
  /** The canonical that the entry names, when it names one. */
  readonly canonical?: string;
  /** The variable that the credential comes from, when it is a reference. */
  readonly credentialEnv?: string;
  /** Whether the credential is something else than a reference. */
  readonly credentialIsLiteral: boolean;
  /** Whether the settings of the entry are a map at all. */
  readonly settingsAreAMap: boolean;
  /** The names of the environment variables of the entry. */
  readonly envNames: readonly string[];
  /** Whether the environment variables of the entry are a list at all. */
  readonly envIsAList: boolean;
  /** The fields of the entry that the verified route does not name. */
  readonly unknownFields: readonly string[];
  /** The fields of the settings that the verified route does not name. */
  readonly unknownSettingFields: readonly string[];
  /** The models of the entry with the fields of their definitions. */
  readonly models: readonly { readonly id: string; readonly unknownFields: readonly string[] }[];
  /** Whether the models of the entry are a map of definitions at all. */
  readonly modelsAreAMap: boolean;
}

/**
 * The route of a provider id, when this repository has verified one.
 */
export function verifiedRouteOf(providerId: string): VerifiedProviderRoute | null {
  return VERIFIED_PROVIDER_ROUTES.find((route) => route.providerId === providerId) ?? null;
}

/**
 * The facts of the entry of a provider, as the check of the route needs them.
 *
 * The entry is read once and the facts keep what the check needs. The
 * credential of the entry is never kept: the facts hold the name of the
 * variable that it comes from, and the fact that it is not a reference
 * at all.
 */
export function providerRouteFactsOf(provider: Record<string, unknown>): ProviderRouteFacts {
  const canonical = provider["canonical"];
  const settings = provider["settings"];
  const settingsAreAMap =
    settings !== null && typeof settings === "object" && !Array.isArray(settings);
  const settingsRecord = settingsAreAMap ? (settings as Record<string, unknown>) : {};

  let credentialEnv: string | undefined;
  let credentialIsLiteral = false;
  const apiKey = settingsRecord["apiKey"];
  if (apiKey !== undefined) {
    const reference =
      typeof apiKey === "string" ? /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(apiKey.trim()) : null;
    if (reference === null) {
      credentialIsLiteral = true;
    } else {
      credentialEnv = reference[1];
    }
  }

  const env = provider["env"];
  const envIsAList = Array.isArray(env);
  const envNames = envIsAList
    ? (env as unknown[]).filter((name): name is string => typeof name === "string")
    : [];

  const unknownFields = Object.keys(provider)
    .filter((field) => !VERIFIED_PROVIDER_FIELDS.has(field))
    .sort();
  const unknownSettingFields = Object.keys(settingsRecord)
    .filter((field) => !VERIFIED_SETTINGS_FIELDS.has(field))
    .sort();

  const rawModels = provider["models"];
  const modelsAreAMap =
    rawModels !== null && typeof rawModels === "object" && !Array.isArray(rawModels);
  const models: { id: string; unknownFields: string[] }[] = [];
  if (modelsAreAMap) {
    for (const [id, definition] of Object.entries(rawModels as Record<string, unknown>)) {
      if (definition === null || typeof definition !== "object" || Array.isArray(definition)) {
        models.push({ id, unknownFields: ["<not a definition>"] });
        continue;
      }
      models.push({
        id,
        unknownFields: Object.keys(definition as Record<string, unknown>).sort(),
      });
    }
  }

  return {
    ...(typeof canonical === "string" && canonical !== "" ? { canonical } : {}),
    ...(credentialEnv === undefined ? {} : { credentialEnv }),
    credentialIsLiteral,
    settingsAreAMap,
    envNames,
    envIsAList,
    unknownFields,
    unknownSettingFields,
    models,
    modelsAreAMap,
  };
}

/**
 * Check the facts of the entry of a provider against the verified route.
 *
 * The check answers one question: is this entry the route that was
 * approved? It answers it with the facts that were verified and with
 * nothing else. A canonical that the registry of the runtime does not
 * hold, an entry that carries a field of its own and a credential that
 * comes from another variable are all refusals: an unknown route is not
 * a legal route.
 *
 * Every name that the facts carry comes from a document that nobody
 * approved, and a diagnosis is written down: the names are therefore
 * written as safe identifiers and never as names.
 */
export function checkProviderRouteFacts(input: {
  readonly providerId: string;
  readonly facts: ProviderRouteFacts;
  /** The model that the run selected, when it selected one. */
  readonly selectedModelId?: string;
}): ProviderRouteCheck {
  const problems: string[] = [];
  const details: string[] = [];
  const providerId = input.providerId;
  const route = verifiedRouteOf(providerId);
  if (route === null) {
    problems.push(
      `the provider ${providerId} is not a route that this repository has verified for OpenCode 2.3.0; the verified routes are ${VERIFIED_PROVIDER_ROUTES.map(
        (entry) => entry.providerId,
      ).join(", ")}`,
    );
    return { ok: false, problems, details };
  }
  const facts = input.facts;

  const canonical = facts.canonical;
  if (canonical === undefined) {
    problems.push(`the provider ${providerId} names no canonical provider`);
  } else if (!VERIFIED_REGISTERED_PROVIDER_IDS.includes(canonical)) {
    problems.push(
      `the canonical of the provider ${providerId} is not a provider id that the registry of OpenCode 2.3.0 holds (id=${safeId(canonical)})`,
    );
  } else if (canonical !== route.canonical) {
    problems.push(
      `the provider ${providerId} names a canonical that is not the verified canonical ${route.canonical} of that route (id=${safeId(canonical)})`,
    );
  } else {
    details.push(
      `the provider ${providerId} names the canonical ${canonical}, which the registry of the runtime holds`,
    );
  }

  if (facts.unknownFields.length > 0) {
    problems.push(
      `the provider ${providerId} carries fields that the verified route does not name (count=${facts.unknownFields.length}, ids=${safeIds(facts.unknownFields).join(",")})`,
    );
  }
  if (!facts.settingsAreAMap) {
    problems.push(`the settings of the provider ${providerId} are not a map of settings`);
  }
  if (facts.unknownSettingFields.length > 0) {
    problems.push(
      `the settings of the provider ${providerId} carry fields that the verified route does not name (count=${facts.unknownSettingFields.length}, ids=${safeIds(facts.unknownSettingFields).join(",")})`,
    );
  }

  if (facts.credentialIsLiteral) {
    problems.push(
      `the credential of the provider ${providerId} is not a reference to an environment variable`,
    );
  } else if (facts.credentialEnv === undefined) {
    problems.push(
      `the credential of the provider ${providerId} is not a reference to an environment variable`,
    );
  } else if (facts.credentialEnv !== route.credentialEnv) {
    problems.push(
      `the credential of the provider ${providerId} comes from a variable that is not the approved variable ${route.credentialEnv} of that route (id=${safeId(facts.credentialEnv)})`,
    );
  } else {
    details.push(
      `the credential of the provider ${providerId} comes from the approved variable ${route.credentialEnv}`,
    );
  }

  if (!facts.envIsAList) {
    problems.push(`the environment variables of the provider ${providerId} are not a list of names`);
  } else if (!facts.envNames.includes(route.credentialEnv)) {
    problems.push(
      `the provider ${providerId} does not name the approved variable ${route.credentialEnv} among its environment variables`,
    );
  }

  // The **model entry** is a level of its own. The fixed client of
  // OpenCode 2.3.0 supports a model id, a package, settings, headers, a
  // body and variants on the entry of a model, and every one of them can
  // move the request of that model to a route that nobody approved. The
  // top of the provider being legal does not make such an entry legal,
  // and the catalogue of the instance does not make it legal either.
  //
  // The only model definition that this repository has verified is the
  // empty one, so that is the only one that is accepted. Every other
  // definition is **unverified** and is refused: the refusal is about the
  // shape and not about the names of the fields.
  if (!facts.modelsAreAMap) {
    problems.push(
      `the models of the provider ${providerId} are not a map of model definitions`,
    );
  } else {
    for (const model of facts.models) {
      const selected = input.selectedModelId !== undefined && model.id === input.selectedModelId;
      const label = selected ? model.id : `id=${safeId(model.id)}`;
      if (model.unknownFields.length > 0) {
        problems.push(
          `the model ${label} of the provider ${providerId} carries fields that the verified route does not name (count=${model.unknownFields.length}, ids=${safeIds(model.unknownFields).join(",")})`,
        );
        continue;
      }
      details.push(`the model ${label} of the provider ${providerId} is the verified empty definition`);
    }
    if (input.selectedModelId !== undefined) {
      const carried = facts.models.some((model) => model.id === input.selectedModelId);
      if (!carried) {
        problems.push(
          `the provider ${providerId} does not carry the model ${input.selectedModelId} that the run selected`,
        );
      }
    }
  }

  return { ok: problems.length === 0, problems, details };
}

/**
 * Check the entry of the isolated provider against the verified route.
 *
 * The entry is read into facts and the facts are judged: there is one
 * implementation of the rules and not two.
 */
export function checkProviderRoute(input: {
  readonly providerId: string;
  readonly provider: Record<string, unknown>;
  /** The model that the run selected, when it selected one. */
  readonly selectedModelId?: string;
}): ProviderRouteCheck {
  return checkProviderRouteFacts({
    providerId: input.providerId,
    facts: providerRouteFactsOf(input.provider),
    ...(input.selectedModelId === undefined ? {} : { selectedModelId: input.selectedModelId }),
  });
}
