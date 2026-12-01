/**
 * The authentication of the probe against the isolated instance.
 *
 * OpenCode 2.3.0 protects its server with HTTP basic authentication.
 * The server reads the password of its own configuration layer and
 * compares the name and the password of every request that carries an
 * `Authorization` header; a request without a correct pair is
 * answered with `401`. The name of the user is fixed by the runtime
 * itself, the password is either the one of the environment or a
 * random one that the runtime prints when it starts.
 *
 * The probe is a raw HTTP client, so it has to build the header
 * itself. Two rules keep the password out of the record:
 *
 *   - the password is only read from the environment of the process. It
 *     is never taken from the manifest, never written into the
 *     journal, the evidence or the output of the tool, and never
 *     printed;
 *   - the header is only used for the request. Nothing of it is kept.
 *
 * A run whose environment holds no password sends no header at all.
 * The server then answers `401` and the run fails: an unknown result
 * is never turned into a success.
 */

/** The name of the user that the runtime of OpenCode 2.3.0 expects. */
export const SERVER_USERNAME = "opencode";

/**
 * The names of the environment entry that may hold the password.
 *
 * The order is the order of the runtime itself: the first name that
 * holds a value wins. The runtime reads `OPENCODE_PASSWORD` first and
 * falls back to `OPENCODE_SERVER_PASSWORD`.
 */
export const PASSWORD_ENV_NAMES = ["OPENCODE_PASSWORD", "OPENCODE_SERVER_PASSWORD"];

/**
 * The credentials of the server, or null when the environment holds none.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {{ username: string, password: string } | null}
 */
export function readServerAuth(env = process.env) {
  for (const name of PASSWORD_ENV_NAMES) {
    const value = env?.[name];
    if (typeof value === "string" && value !== "") {
      return { username: SERVER_USERNAME, password: value };
    }
  }
  return null;
}

/**
 * The value of the `Authorization` header, or null when there is none.
 *
 * @param {{ username: string, password: string } | null | undefined} auth
 * @returns {string | null}
 */
export function basicAuthHeader(auth) {
  if (!auth || typeof auth !== "object") return null;
  const { username, password } = auth;
  if (typeof username !== "string" || username === "") return null;
  if (typeof password !== "string" || password === "") return null;
  const raw = `${username}:${password}`;
  return `Basic ${Buffer.from(raw, "utf8").toString("base64")}`;
}
