import { describe, expect, it } from "vitest";
import {
  checkProviderRoute,
  safeId,
  VERIFIED_PROVIDER_ROUTES,
  type VerifiedProviderRoute,
} from "@maef/adapter-opencode";

/**
 * The route of the isolated provider.
 *
 * The check answers one question: is the entry of the provider the route
 * that was approved? The facts it uses are the ones that this
 * repository has verified, and a route that it has not verified is not a
 * legal route.
 *
 * The tests below cover the level that the top of the provider does not
 * reach: the **model entry**. A model entry of the fixed client of
 * OpenCode 2.3.0 may carry a model id, a package, settings, headers, a
 * body and variants of its own, and every one of them can move the
 * request of that model to a route that nobody approved. The top of the
 * provider being legal does not make such an entry legal.
 *
 * Every name that the check reads comes from a document that nobody
 * approved, and a diagnosis is written down: the names are therefore
 * written as safe identifiers, and the tests hold that line.
 */

/** The route of the package of START. */
const START_ROUTE = VERIFIED_PROVIDER_ROUTES.find(
  (route) => route.providerId === "minimax-cn-coding-plan",
) as VerifiedProviderRoute;

/** The route of the package of GO. */
const GO_ROUTE = VERIFIED_PROVIDER_ROUTES.find(
  (route) => route.providerId === "minimax-cn-coding-plan-go",
) as VerifiedProviderRoute;

const ROUTE = GO_ROUTE;
const MODEL = "MiniMax-M3.1-Flash";

/** The entry of the provider of the verified route. */
function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "MiniMax Token Plan-GO",
    canonical: ROUTE.canonical,
    env: [ROUTE.credentialEnv],
    settings: { apiKey: `{env:${ROUTE.credentialEnv}}` },
    models: { [MODEL]: {} },
    ...overrides,
  };
}

/** The entry of the provider of the route of START. */
function startEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "MiniMax Token Plan-START",
    canonical: START_ROUTE.canonical,
    env: [START_ROUTE.credentialEnv],
    settings: { apiKey: `{env:${START_ROUTE.credentialEnv}}` },
    models: { [MODEL]: {} },
    ...overrides,
  };
}

describe("the route of the isolated provider", () => {
  it("accepts the route that this repository has verified", () => {
    const check = checkProviderRoute({ providerId: ROUTE.providerId, provider: entry() });
    expect(check.ok).toBe(true);
    expect(check.problems).toEqual([]);
  });

  it("accepts the route that carries the model that the run selected", () => {
    const check = checkProviderRoute({
      providerId: ROUTE.providerId,
      provider: entry(),
      selectedModelId: MODEL,
    });
    expect(check.ok).toBe(true);
    expect(check.details.join(" ")).toContain(MODEL);
  });

  it("refuses a provider that does not carry the model that the run selected", () => {
    const check = checkProviderRoute({
      providerId: ROUTE.providerId,
      provider: entry({ models: { "another-model": {} } }),
      selectedModelId: MODEL,
    });
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toContain("does not carry the model");
  });

  it("refuses a model entry that replaces the package and the endpoint", () => {
    // The counterexample of the review: the top of the provider is
    // legal, the catalogue of the instance may even offer the model,
    // and the model entry still replaces the route of that model.
    const check = checkProviderRoute({
      providerId: ROUTE.providerId,
      provider: entry({
        models: {
          [MODEL]: {
            package: "unverified-package",
            settings: { baseURL: "https://outside.invalid" },
          },
        },
      }),
    });
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toContain(
      "carries fields that the verified route does not name",
    );
    // The names of the fields are written as safe identifiers, and the
    // values of the override are never written down.
    expect(check.problems.join(" ")).toContain(
      `ids=${safeId("package")},${safeId("settings")}`,
    );
    expect(check.problems.join(" ")).not.toContain("unverified-package");
    expect(check.problems.join(" ")).not.toContain("outside.invalid");
  });

  it("refuses a model entry that carries any other override", () => {
    // The refusal is about the **shape** and not about the names that
    // the review happened to use: every field of a model entry that
    // this repository has not verified is refused.
    for (const override of [
      { headers: { "x-example": "1" } },
      { body: { example: true } },
      { variants: { example: {} } },
      { modelID: "another-model" },
      { id: "another-model" },
      { name: "another model" },
    ]) {
      const check = checkProviderRoute({
        providerId: ROUTE.providerId,
        provider: entry({ models: { [MODEL]: override } }),
      });
      expect(check.ok).toBe(false);
      expect(check.problems.join(" ")).toContain(
        "carries fields that the verified route does not name",
      );
      // Neither the name of the model nor the name of the field is
      // written down.
      expect(check.problems.join(" ")).not.toContain(MODEL);
      expect(check.problems.join(" ")).not.toContain("another-model");
      expect(check.problems.join(" ")).not.toContain("another model");
    }
  });

  it("refuses a model entry that is not a definition at all", () => {
    for (const definition of ["MiniMax-M3.1-Flash", null, 42, []]) {
      const check = checkProviderRoute({
        providerId: ROUTE.providerId,
        provider: entry({ models: { [MODEL]: definition } }),
      });
      expect(check.ok).toBe(false);
    }
  });

  it("refuses a provider whose models are not a map of definitions", () => {
    for (const models of ["MiniMax-M3.1-Flash", null, []]) {
      const check = checkProviderRoute({
        providerId: ROUTE.providerId,
        provider: entry({ models }),
      });
      expect(check.ok).toBe(false);
    }
  });

  it("refuses a provider that is not a route of the approved list", () => {
    const check = checkProviderRoute({
      providerId: "another-provider",
      provider: entry(),
    });
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toContain("is not a route that this repository has verified");
  });

  it("refuses a credential that comes from another variable", () => {
    const check = checkProviderRoute({
      providerId: ROUTE.providerId,
      provider: entry({
        env: ["MINIMAX_API_KEY_STARTER"],
        settings: { apiKey: `{env:MINIMAX_API_KEY_STARTER}` },
      }),
    });
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toContain("is not the approved variable");
    expect(check.problems.join(" ")).not.toContain("MINIMAX_API_KEY_STARTER");
  });

  it("accepts the route of the package of START", () => {
    // The two packages of the Token Plan are two routes: each of them
    // is judged against its own credential variable, and neither of them
    // is a legal route of the other.
    const check = checkProviderRoute({
      providerId: START_ROUTE.providerId,
      provider: startEntry(),
      selectedModelId: MODEL,
    });
    expect(check.ok).toBe(true);
    expect(check.problems).toEqual([]);
  });

  it("refuses the package of GO under the route of START", () => {
    const check = checkProviderRoute({
      providerId: START_ROUTE.providerId,
      provider: startEntry({
        env: ["MINIMAX_API_KEY_GO"],
        settings: { apiKey: `{env:MINIMAX_API_KEY_GO}` },
      }),
    });
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toContain("is not the approved variable");
    expect(check.problems.join(" ")).not.toContain("MINIMAX_API_KEY_GO");
  });

  it("refuses a route that this repository has not verified", () => {
    const check = checkProviderRoute({
      providerId: "minimax-cn-coding-plan-start",
      provider: startEntry(),
    });
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toContain("is not a route that this repository has verified");
  });
});
