/**
 * The address of the isolated instance, checked before anything is sent.
 *
 * The host talks to one instance and to nothing else. The address of that
 * instance is therefore checked as a whole and not only by its host name:
 *
 * - the scheme has to be `http` or `https`;
 * - the host has to be on the loopback interface;
 * - the address may not carry a user name or a password;
 * - the address may not carry a path, a query or a fragment: the paths
 *   of the runtime are added by the port itself, and an address that
 *   carries one would send the requests of the host somewhere else.
 *
 * The check is about the **origin** that the owner approved. A request
 * that the runtime answers with a redirect is not followed either: a
 * redirect may carry the body of the task to an origin that nobody
 * approved.
 *
 * **The address is never written into a refusal.** An address may carry
 * a secret in the part that the URL calls the user information, and a
 * refusal is read by the owner and may be written down, logged or sent
 * to somebody else. The problems of the check therefore name *what* is
 * wrong with the address and never the address itself, and the one form
 * of the address that may be shown is the redacted one.
 */

export interface NativeUrlCheck {
  /** Whether the address may be used. */
  readonly ok: boolean;
  /** The origin without a trailing slash, when the address is usable. */
  readonly origin: string;
  /** What is wrong with the address. */
  readonly problems: readonly string[];
}

/** The hosts of the loopback interface. */
const LOOPBACK_NAMES = new Set(["localhost", "::1", "[::1]"]);

/**
 * Check the address of the isolated instance.
 *
 * The address is the one the owner approved in the configuration of the
 * run. The check never guesses: an address that cannot be checked is not
 * a passed address. The problems never carry the address, so that a
 * refusal of an address that holds a password does not write that
 * password into a message.
 */
export function checkNativeBaseUrl(baseUrl: string): NativeUrlCheck {
  const problems: string[] = [];
  let parsed: URL | null = null;
  try {
    parsed = new URL(baseUrl);
  } catch {
    problems.push("the address is not an address");
    return { ok: false, origin: "", problems };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    problems.push(`the address has the scheme ${parsed.protocol}`);
  }
  const hostname = parsed.hostname.toLowerCase();
  const loopback =
    LOOPBACK_NAMES.has(hostname) ||
    LOOPBACK_NAMES.has(`[${hostname}]`) ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname);
  if (!loopback) {
    problems.push("the address is not on the loopback interface");
  }
  if (parsed.username !== "" || parsed.password !== "") {
    problems.push("the address carries a user name or a password");
  }
  if (parsed.pathname !== "" && parsed.pathname !== "/") {
    problems.push("the address carries a path");
  }
  if (parsed.search !== "") {
    problems.push("the address carries a query");
  }
  if (parsed.hash !== "") {
    problems.push("the address carries a fragment");
  }
  // The origin holds the scheme and the host: never the user
  // information, never the query and never the fragment.
  const origin = `${parsed.protocol}//${parsed.host}`;
  return { ok: problems.length === 0, origin, problems };
}

/**
 * The address without its secret.
 *
 * The user information, the query and the fragment are the parts of an
 * address that may hold a secret; they are taken away. What is left is
 * the origin and the path, and it is safe to show in a diagnostic.
 */
export function redactNativeBaseUrl(baseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return "<an address that cannot be read>";
  }
  parsed.username = "";
  parsed.password = "";
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

/** Whether the status of an answer is a redirect. */
export function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}
