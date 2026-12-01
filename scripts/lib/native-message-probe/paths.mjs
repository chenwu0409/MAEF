/**
 * The paths of the native message probe.
 *
 * The probe may only write inside the ignored area of the project:
 * `build/native-message-probe`. Every path is derived from the project
 * root that the approval binds, and every path is checked component by
 * component against the real path of that root, so that a link or a
 * junction cannot carry a write out of the project.
 *
 * The check has two parts: no component below the project root may be
 * a link, and the real path of the target must stay inside the real
 * path of the project root. A target that does not exist yet is
 * checked through its nearest existing ancestor. The ancestors of the
 * project root itself are not trusted: the root that the approval
 * names is compared with the root of the run through their real paths,
 * and the approval binds that real path.
 *
 * The check follows the pattern of `scripts/lib/lab-support.mjs`: the
 * real path of the nearest existing ancestor is compared with the real
 * path of the root, and no component below the root may be a link.
 */

import { existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { ProbeError } from "./manifest.mjs";

/** The area of the probe, relative to the project root. */
export const PROBE_AREA = "build/native-message-probe";

/** The name of the ledger of the probe, relative to the area. */
export const LEDGER_NAME = "budget.json";

/** The name of the marker that says: the ledger was already initialized. */
export const LEDGER_MARKER_NAME = "budget.initialized.json";

function realpathOfNearestExisting(path) {
  let current = resolve(path);
  const tail = [];
  for (;;) {
    if (existsSync(current)) break;
    const parent = dirname(current);
    if (parent === current) break;
    tail.unshift(basename(current));
    current = parent;
  }
  const real = realpathSync(current);
  return tail.length > 0 ? join(real, ...tail) : real;
}

/**
 * The real path of a path, without resolving the parts that do not
 * exist yet.
 */
export function realPathOf(path) {
  return realpathOfNearestExisting(path);
}

/**
 * Whether a path stays inside a parent.
 *
 * The relative path of two paths that live on different volumes is an
 * absolute path on Windows. Such a path is never inside a parent, so
 * it is refused here instead of being taken for a path that stays
 * inside.
 */
export function isInside(candidate, parent) {
  const relativePath = relative(parent, candidate);
  if (relativePath === "") return true;
  if (isAbsolute(relativePath)) return false;
  if (relativePath === "..") return false;
  if (relativePath.startsWith(`..${sep}`)) return false;
  return true;
}

/**
 * Whether two paths name the same place.
 *
 * On Windows the letters of the drive and the case of the name do not
 * decide whether two paths are the same place.
 */
export function samePath(left, right) {
  const normalize = (value) => {
    const text = String(value ?? "").replace(/[\\/]+$/, "");
    return process.platform === "win32" ? text.toLowerCase() : text;
  };
  return normalize(left) === normalize(right);
}

/**
 * Whether a path is a link or a junction.
 *
 * On Windows a junction is reported by `lstat` as a symbolic link, so
 * one check covers both.
 */
export function isLink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Check that a path stays inside the approved project root.
 *
 * The check walks the components below the project root one by one:
 * none of them may be a link or a junction, so that an area whose own
 * ancestor is a link cannot leave the project together with the root.
 * The real path of the target must then stay inside the real path of
 * the project root.
 */
export function assertInsideProject({ projectRoot, target, label = "the path" }) {
  const root = resolve(projectRoot);
  const resolved = resolve(target);
  if (!isInside(resolved, root)) {
    throw new ProbeError(
      "path_escape",
      `${label} ${resolved} is outside the approved area of the project ${root}`,
      [`${label} is outside ${root}`],
    );
  }
  let realRoot;
  try {
    realRoot = realpathSync(root);
  } catch (error) {
    throw new ProbeError(
      "path_escape",
      `the approved project root ${root} does not exist`,
      [`the project root could not be resolved: ${String(error?.message ?? error)}`],
    );
  }
  let currentPath = root;
  for (const part of relative(root, resolved).split(sep).filter((entry) => entry !== "")) {
    currentPath = join(currentPath, part);
    if (!existsSync(currentPath)) break;
    if (isLink(currentPath)) {
      throw new ProbeError(
        "path_escape",
        `${label} ${resolved} leaves the approved area of the project ${root} through the link ${currentPath}`,
        [`${label} passes a link or a junction below the project root`],
      );
    }
  }
  const realTarget = realpathOfNearestExisting(resolved);
  if (!isInside(realTarget, realRoot)) {
    throw new ProbeError(
      "path_escape",
      `${label} ${resolved} resolves to ${realTarget}, which is outside the approved area of the project ${realRoot}`,
      [`${label} leaves the project through a link or a junction`],
    );
  }
  return { target: resolved, real: realTarget, projectRoot: root, realProjectRoot: realRoot };
}

/**
 * Check that the project root of the run is the one that the approval
 * binds.
 *
 * The approval names one absolute project root. The run has to point
 * at the same place: the real paths of the two have to be the same.
 * Another root would carry another ledger and would buy a second
 * budget for the same approval, the same run and the same stage.
 */
export function assertApprovedProjectRoot({ approved, requested, label = "the project root" }) {
  const approvedPath = resolve(String(approved ?? ""));
  const requestedPath = resolve(String(requested ?? ""));
  let realApproved;
  let realRequested;
  try {
    realApproved = realpathSync(approvedPath);
  } catch (error) {
    throw new ProbeError(
      "project_root_missing",
      `the approved project root ${approvedPath} does not exist`,
      [`the approval names a project root that is not on disk: ${String(error?.message ?? error)}`],
    );
  }
  try {
    realRequested = realpathSync(requestedPath);
  } catch (error) {
    throw new ProbeError(
      "project_root_missing",
      `${label} ${requestedPath} does not exist`,
      [`the project root of the run is not on disk: ${String(error?.message ?? error)}`],
    );
  }
  if (!samePath(realApproved, realRequested)) {
    throw new ProbeError(
      "project_root_mismatch",
      `${label} ${realRequested} is not the approved project root ${realApproved}`,
      [
        "the approval binds one absolute project root",
        "another root carries another ledger and would buy a second budget for the same approval",
      ],
    );
  }
  return { approved: realApproved, requested: requestedPath, real: realRequested };
}

/**
 * The paths of one run of the probe.
 *
 * Every path is derived from the project root and the run id. There is
 * no argument that may move them: the CLI does not accept a run root,
 * a ledger or an evidence path.
 */
export function resolveRunPaths({ projectRoot, runId }) {
  const root = resolve(projectRoot);
  const area = resolve(root, PROBE_AREA);
  const runRoot = resolve(area, runId);
  const sessionDir = resolve(runRoot, "workspace");
  const journalDir = resolve(runRoot, "journal");
  const ledgerPath = resolve(area, LEDGER_NAME);
  const ledgerMarkerPath = resolve(area, LEDGER_MARKER_NAME);
  const evidencePath = resolve(runRoot, "evidence.json");
  return {
    projectRoot: root,
    area,
    runRoot,
    sessionDir,
    journalDir,
    ledgerPath,
    ledgerMarkerPath,
    evidencePath,
  };
}

/**
 * The directory of the session, as the protocol needs it.
 *
 * The protocol carries an absolute directory, so the relative path of
 * the manifest is resolved against the project root and checked
 * against the project root, component by component.
 */
export function resolveSessionDirectory({ projectRoot, relativeDirectory }) {
  const root = resolve(projectRoot);
  const directory = resolve(root, relativeDirectory);
  assertInsideProject({ projectRoot: root, target: directory, label: "the directory of the session" });
  return directory;
}

/** Create a directory of the run and check that it is inside the project. */
export function ensureRunDirectory({ projectRoot, path }) {
  assertInsideProject({ projectRoot, target: path, label: "the directory of the run" });
  mkdirSync(path, { recursive: true });
  return path;
}
