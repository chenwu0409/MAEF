/**
 * The files that write down the boundary of a run.
 *
 * A grant, a contract of the root, an approval, the ledger of the tasks
 * and the ledger of the rounds **are** the boundary. A role that may
 * rewrite one of them widens its own round without a human deciding
 * anything, so the host takes those files out of the write surface of
 * every role:
 *
 * - the projection of the scope does not offer them, and it names them, so
 *   that the Orchestrator does not ask for what nobody may write;
 * - a request that names one of them is refused on the spot, with the
 *   reason that says what the file is;
 * - the runtime denies the write, whatever the grant says.
 *
 * The list is written down **once**, here, and the three layers read it.
 * The list is a **tightening**: it takes a permission away and it never
 * gives one.
 *
 * The list was decided by the owner on 2026-12-05, with the terms of the
 * proposal of the round: the standing grants, the contracts of the root,
 * the approvals, the ledger of the tasks and the ledger of the rounds.
 */

import { comparePathRelation, type PolicyViolation } from "./policy.js";

/** One file of the boundary. */
export interface AuthorizationFile {
  /** The path of the file or of the directory, relative to the project root. */
  readonly path: string;
  /** What the file is, in the words of the owner. */
  readonly what: string;
}

/**
 * The files that no role of a run may write.
 *
 * The list is written once and it is read by the projection, by the
 * refusal of a request and by the rules of the runtime.
 */
export const AUTHORIZATION_FILES: readonly AuthorizationFile[] = Object.freeze([
  { path: "templates/rounds/standing-grants.json", what: "常设授权档" },
  { path: "templates/rounds/standing-grants-maef.json", what: "常设授权档" },
  { path: "schemas", what: "契约 schema" },
  { path: "docs/approvals", what: "批准与审批件" },
  { path: "policies", what: "角色基线与批准件" },
  { path: ".sop/tasks.json", what: "任务账本" },
  { path: ".sop/real-round-registry.json", what: "轮次台账" },
]);

/** The reason that a request for one of these files is refused. */
export const AUTHORIZATION_FILE_REFUSAL = "这是授权文件，任何角色不可写";

/**
 * The file of the boundary that a path belongs to.
 *
 * A path belongs to a file of the boundary when it is that file or when it
 * lies below it. The comparison is on the components of the paths, so that
 * `schemas-extra/x.json` is not a file of `schemas`.
 */
export function authorizationFileOf(path: string): AuthorizationFile | null {
  if (typeof path !== "string" || path.trim() === "") return null;
  for (const file of AUTHORIZATION_FILES) {
    const relation = comparePathRelation(path, file.path);
    if (relation === "equal" || relation === "descendant") return file;
  }
  return null;
}

/** Whether a path is one of the files of the boundary. */
export function isAuthorizationFile(path: string): boolean {
  return authorizationFileOf(path) !== null;
}

/**
 * The paths of the files of the boundary, as the projection names them.
 *
 * The projection does not offer them and it names them: a role that does
 * not know that a file is out of bounds asks for it, and a request that is
 * refused for a reason nobody could have known is a request that costs a
 * repair of the round.
 */
export function authorizationFilePaths(): readonly string[] {
  return AUTHORIZATION_FILES.map((file) => file.path);
}

/**
 * The resources of the runtime that deny the write of the files of the
 * boundary.
 *
 * The resources are the ones the rules of a write surface use: the path of
 * a file, and the wildcard of a directory. The rule of a file covers the
 * file itself, and the rule of a directory covers everything below it.
 */
export function authorizationFileDenyResources(): readonly string[] {
  const resources: string[] = [];
  for (const file of AUTHORIZATION_FILES) {
    resources.push(file.path);
    resources.push(`${file.path}/*`);
  }
  return resources;
}

/**
 * The problems of a request that names a file of the boundary.
 *
 * The problems are read like the other problems of a scope: the host
 * refuses the request as a whole and asks the role for another one, inside
 * the same grant.
 */
export function authorizationFileProblems(paths: readonly string[]): PolicyViolation[] {
  const problems: PolicyViolation[] = [];
  for (const path of paths) {
    const file = authorizationFileOf(path);
    if (file === null) continue;
    problems.push({
      field: "files",
      value: path,
      reason: `${AUTHORIZATION_FILE_REFUSAL}（${file.what}：${file.path}）`,
    });
  }
  return problems;
}
