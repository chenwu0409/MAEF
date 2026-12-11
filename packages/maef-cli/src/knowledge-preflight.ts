/**
 * The knowledge of the project, checked before a round starts.
 *
 * A project keeps its decisions, its background and its guides in files,
 * and it writes down in one manifest (`docs/facts.json`) which file is the
 * authority of which fact. Every fact may carry the digest of its source:
 * the digest says what the source said when the manifest was written.
 *
 * The lesson of this installation is written in the risk register: a round
 * that started with a source file that had been changed under it was
 * refused **in the middle of the round** — the digest of the manifest did
 * not match the file anymore, and the whole round was stopped by that
 * one fact (`R-FIX-203`, the run of run-70r1; `R-NW-31`, the round that
 * was stopped by `baseline_version_mismatch`).
 *
 * The check itself is right: a fact that changed under the same version
 * is not the fact that was approved, and a role that received it would
 * receive something that nobody approved. What was wrong was **when** it
 * was found: after the round had already spent its budget, its sessions
 * and its wall clock. The request side now asks the question **before**
 * the round begins, so that a mismatch is a refusal of the start and not
 * a dead round.
 *
 * This module reads the manifest and the sources of the project, and it
 * writes nothing.
 */

/** One fact of the manifest, as far as this check needs it. */
interface ManifestFact {
  readonly id: string;
  readonly source: string;
  readonly sha256: string | null;
}

/** The manifest of the facts of a project. */
export const FACT_MANIFEST_PATH = "docs/facts.json";

/** One problem that the pre-flight found. */
export interface KnowledgeProblem {
  /** The id of the fact, when the problem belongs to one. */
  readonly id: string | null;
  /** What is wrong. */
  readonly kind: "manifest_missing" | "manifest_unreadable" | "manifest_broken" | "source_missing" | "digest_mismatch";
  /** The words that say what is wrong. */
  readonly detail: string;
}

/** The whole pre-flight. */
export interface KnowledgePreFlight {
  /** Whether the knowledge of the project is in the state the manifest declares. */
  readonly ok: boolean;
  /** Whether the project holds a manifest of facts at all. */
  readonly manifest_present: boolean;
  /** The problems that were found. */
  readonly problems: readonly KnowledgeProblem[];
  /** The number of facts that were checked. */
  readonly facts: number;
}

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

function digestOf(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Read the facts of the manifest, as far as the check needs them. */
function readManifest(file: string): { facts: ManifestFact[]; problem: KnowledgeProblem | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {
      facts: [],
      problem: { id: null, kind: "manifest_unreadable", detail: `the manifest of the facts ${file} cannot be read` },
    };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      facts: [],
      problem: { id: null, kind: "manifest_broken", detail: `the manifest of the facts ${file} is not an object` },
    };
  }
  const entries = (parsed as Record<string, unknown>)["facts"];
  if (!Array.isArray(entries)) {
    return {
      facts: [],
      problem: { id: null, kind: "manifest_broken", detail: `the manifest of the facts ${file} holds no list of facts` },
    };
  }
  const facts: ManifestFact[] = [];
  for (const raw of entries) {
    if (typeof raw !== "object" || raw === null) continue;
    const record = raw as Record<string, unknown>;
    const id = typeof record["id"] === "string" ? record["id"].trim() : "";
    const source = typeof record["source"] === "string" ? record["source"].trim() : "";
    const sha256 = typeof record["sha256"] === "string" ? record["sha256"].trim().toLowerCase() : null;
    if (id === "" || source === "") continue;
    facts.push({ id, source, sha256: sha256 !== null && /^[0-9a-f]{64}$/.test(sha256) ? sha256 : null });
  }
  return { facts, problem: null };
}

/**
 * Check the knowledge of the project against the manifest of its facts.
 *
 * The check reads the manifest and the sources of the project, and it
 * writes nothing. A project that holds no manifest of facts is a project
 * whose facts nobody declared: the check says so, and it does not guess.
 */
export function readKnowledgePreFlight(projectDir: string): KnowledgePreFlight {
  const root = resolve(projectDir);
  const manifestFile = join(root, ...FACT_MANIFEST_PATH.split("/"));
  if (!existsSync(manifestFile) || !statSync(manifestFile).isFile()) {
    return {
      ok: false,
      manifest_present: false,
      problems: [
        {
          id: null,
          kind: "manifest_missing",
          detail: `the manifest of the facts ${FACT_MANIFEST_PATH} is not there in the project ${root}`,
        },
      ],
      facts: 0,
    };
  }
  const { facts, problem } = readManifest(manifestFile);
  if (problem !== null) {
    return { ok: false, manifest_present: true, problems: [problem], facts: 0 };
  }
  const problems: KnowledgeProblem[] = [];
  for (const fact of facts) {
    if (fact.sha256 === null) continue;
    // The source of a fact has to be inside the project.
    if (isAbsolute(fact.source)) {
      problems.push({
        id: fact.id,
        kind: "source_missing",
        detail: `the source ${fact.source} of the fact ${fact.id} is an absolute path; the source of a fact has to be inside the project`,
      });
      continue;
    }
    const path = join(root, ...fact.source.split(/[\\/]+/));
    const inside = relative(root, path);
    if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
      problems.push({
        id: fact.id,
        kind: "source_missing",
        detail: `the source ${fact.source} of the fact ${fact.id} is outside of the project ${root}`,
      });
      continue;
    }
    if (!existsSync(path) || !statSync(path).isFile()) {
      problems.push({
        id: fact.id,
        kind: "source_missing",
        detail: `the source ${fact.source} of the fact ${fact.id} is not a file of the project`,
      });
      continue;
    }
    let content: string;
    try {
      content = readFileSync(path, "utf8");
    } catch {
      problems.push({
        id: fact.id,
        kind: "source_missing",
        detail: `the source ${fact.source} of the fact ${fact.id} cannot be read`,
      });
      continue;
    }
    if (digestOf(content) !== fact.sha256) {
      // The fact changed under the same version. The round may not run
      // on it: the manifest has to name the digest of the new content,
      // and a human has to say that the new content is the fact.
      problems.push({
        id: fact.id,
        kind: "digest_mismatch",
        detail: `the source ${fact.source} of the fact ${fact.id} does not have the content that the manifest declares (the manifest declares ${fact.sha256}, the file holds ${digestOf(content)})`,
      });
    }
  }
  return {
    ok: problems.length === 0,
    manifest_present: true,
    problems,
    facts: facts.length,
  };
}
