/**
 * The routes that the quota probe may ask.
 *
 * The probe asks the provider whether the plan had room at this moment.
 * For that it needs two things: the address of the provider and the name
 * of the variable that holds the credential. The name of a variable is
 * not a secret; the value of the variable never enters this file and never
 * enters a reading.
 *
 * The list is short on purpose, and every entry names the place where its
 * facts were verified. A provider that is not on the list is **unknown**,
 * and an unknown route is not a legal route: the probe says so instead of
 * guessing an address.
 *
 * The routes of the *runtime* (the provider ids that OpenCode 2.3.0
 * accepts) are a different list and live in the adapter package. This file
 * is only about the address that the **probe** talks to.
 */

/** One route that the quota probe may ask. */
export interface QuotaRoute {
  /** The id that the round gives to the provider. */
  readonly providerId: string;
  /** The address of the provider. */
  readonly endpoint: string;
  /** The variable that holds the credential of this route. */
  readonly credentialEnv: string;
  /** Where the facts of this route were verified. */
  readonly evidence: readonly string[];
}

/** The address of the Minimax provider that the real rounds talked to. */
const MINIMAX_CHAT_COMPLETIONS = "https://api.minimax.cn/v1/chat/completions";

/**
 * The routes that the quota probe may ask.
 *
 * The two entries are the two packages of the Token Plan that this
 * repository has used for real. They differ in the variable that holds
 * the credential and not in the address: the check of the runtime judges
 * the credential of a route against its own variable, so the package of
 * one route is never a legal route of the other.
 */
export const QUOTA_ROUTES: readonly QuotaRoute[] = Object.freeze([
  Object.freeze({
    providerId: "minimax-cn-coding-plan-go",
    endpoint: MINIMAX_CHAT_COMPLETIONS,
    credentialEnv: "MINIMAX_API_KEY_GO",
    evidence: Object.freeze([
      "docs/releases/2026-11-27-f28-windows-x64-beta/MEETUS-BETA10-RUN-PROMPT.md: the run prompt of the release names the address of the provider and the variable MINIMAX_API_KEY_GO for the package of GO",
      "docs/approvals/2026-11-27-real-quota-probe.json: the probe that answered for real asked the address of the provider with the credential of the package of GO",
    ]),
  }),
  Object.freeze({
    providerId: "minimax-cn-coding-plan",
    endpoint: MINIMAX_CHAT_COMPLETIONS,
    credentialEnv: "MINIMAX_API_KEY_STARTER",
    evidence: Object.freeze([
      "docs/releases/2026-11-27-f28-windows-x64-beta/MEETUS-BETA10-RUN-PROMPT.md: the run prompt of the release names the address of the provider and the variable MINIMAX_API_KEY_STARTER for the package of START",
      "docs/approvals/2026-11-27-real-quota-probe.json: the probe that answered for real asked the address of the provider with the credential of the package of START",
    ]),
  }),
]);

/**
 * The route of a provider id, when this repository has verified one.
 */
export function quotaRouteOf(providerId: string): QuotaRoute | null {
  return QUOTA_ROUTES.find((route) => route.providerId === providerId) ?? null;
}

/**
 * The route of a provider, chosen by the name of the variable that holds
 * the credential.
 *
 * A host that knows the variable and not the provider id uses this: the
 * variable names the package, and the package names the route.
 */
export function quotaRouteOfCredentialEnv(credentialEnv: string): QuotaRoute | null {
  return QUOTA_ROUTES.find((route) => route.credentialEnv === credentialEnv) ?? null;
}
