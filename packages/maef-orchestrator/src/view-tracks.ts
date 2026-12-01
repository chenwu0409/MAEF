/**
 * The two tracks of the view of a role.
 *
 * The view that the host writes into the session of a role is bound to
 * the run, and the binding has two parts that are judged apart:
 *
 * - The **rule track** is the authoritative material of the project that
 *   the roles were given: the constitution and the card of the task, with
 *   the digest of what was delivered. A rule track that changed is a
 *   refusal: the run keeps the rules that its roles were given.
 * - The **derived track** is what the implementation derives from that
 *   material: the facts that the host assembled into the view and the
 *   fields that the version of the contract of the role names. A derived
 *   track that changed is **not** a refusal. An implementation that
 *   changed its own assembly may not take away the right of a run to go
 *   on; the change is written into the ledger of the run, item by item,
 *   so that a human can read it afterwards.
 *
 * The decision of the owner of the project of 2026-11-20 ("C 双轨：派生
 * 量与规则变更分开处置") is what this module carries.
 */

import type { ProjectRuleView } from "./project-rules.js";
import type { RoleProfile } from "./protocol.js";
import type { WorkLoopRole } from "./types.js";

/**
 * The change of the derived track of the view of one role.
 *
 * The change does not stop a run; it is written into the ledger of the
 * run so that a reader can see what the implementation changed while the
 * run was going on.
 */
export interface DerivedViewChange {
  /** The role whose view changed. */
  readonly role: WorkLoopRole;
  /** The digest of the derived track when the run was bound to it. */
  readonly boundSha256: string;
  /** The digest of the derived track now. */
  readonly currentSha256: string;
  /** The items that changed, in words. */
  readonly changes: readonly string[];
}

/**
 * The rule track of the view of a role.
 *
 * It is the authoritative material of the project that the roles were
 * given, with the digest of what was delivered: a reader can tell which
 * rule changed and how.
 */
export function ruleTrackOf(views: readonly ProjectRuleView[]): Record<string, unknown> {
  return { rule_views: views.map(viewIdentityOf) };
}

/**
 * The derived track of the view of a role.
 *
 * It is what the implementation derives from the rules: the facts that
 * the host assembled into the view and the fields that the version of
 * the contract of the role names.
 */
export function derivedTrackOf(
  profile: RoleProfile,
  factViews: readonly ProjectRuleView[],
): Record<string, unknown> {
  return {
    fact_views: factViews.map(viewIdentityOf),
    required_fields: [...profile.output_contract.required_fields],
  };
}

/** The identity of one delivered view: what it is and what it carried. */
function viewIdentityOf(view: ProjectRuleView): Record<string, unknown> {
  return {
    id: view.id,
    reference: view.reference,
    kind: view.kind,
    source: view.source,
    sha256: view.sha256,
    note: view.note,
  };
}

/**
 * The items of the derived track that changed, in words.
 *
 * The bound track is the JSON that was written with the run and the
 * current one is the JSON of the track now. The two are compared item by
 * item, so that the ledger of the run says what changed and not only
 * that something changed.
 */
export function derivedDiffOf(boundJson: string, currentJson: string): string[] {
  const items: string[] = [];
  const bound = parseTrack(boundJson);
  const current = parseTrack(currentJson);
  if (bound === null || current === null) {
    items.push("the derived track could not be read as a track; it is recorded as a whole");
    return items;
  }
  const boundFacts = new Map(
    factsOf(bound).map((fact) => [String(fact["id"]), fact] as const),
  );
  const currentFacts = new Map(
    factsOf(current).map((fact) => [String(fact["id"]), fact] as const),
  );
  for (const [id, fact] of currentFacts) {
    const before = boundFacts.get(id);
    if (before === undefined) {
      items.push(`the fact ${id} entered the view of the role`);
      continue;
    }
    if (String(before["sha256"]) !== String(fact["sha256"])) {
      const source = String(fact["source"] ?? "");
      items.push(
        source === ""
          ? `the fact ${id} carried other content than it carried before`
          : `the fact ${id} (${source}) carried other content than it carried before`,
      );
    } else if (String(before["note"]) !== String(fact["note"])) {
      items.push(`the fact ${id} carries another note than it carried before`);
    }
  }
  for (const id of boundFacts.keys()) {
    if (!currentFacts.has(id)) items.push(`the fact ${id} left the view of the role`);
  }
  const boundFields = fieldsOf(bound);
  const currentFields = fieldsOf(current);
  for (const field of currentFields) {
    if (!boundFields.includes(field)) items.push(`the contract of the version names ${field} now`);
  }
  for (const field of boundFields) {
    if (!currentFields.includes(field)) {
      items.push(`the contract of the version names ${field} no more`);
    }
  }
  if (items.length === 0) items.push("the derived track changed in a way that no item names");
  return items;
}

/** The facts of a track, as a list of records. */
function factsOf(track: Record<string, unknown>): Record<string, unknown>[] {
  const facts = track["fact_views"];
  return Array.isArray(facts) ? (facts as Record<string, unknown>[]) : [];
}

/**
 * The identity of the facts that a bound track carries.
 *
 * The track of a role holds the identity of every fact that the role was
 * given, with the digest of the content that it carried. A reader of the
 * ledger needs the same thing: which file a change was about, and what the
 * content of that file was before and what it is now.
 */
export function boundFactViewsOf(derivedJson: string): readonly {
  readonly id: string;
  readonly source: string;
  readonly sha256: string;
}[] {
  const track = parseTrack(derivedJson);
  if (track === null) return [];
  return factsOf(track).map((fact) => ({
    id: String(fact["id"] ?? ""),
    source: String(fact["source"] ?? ""),
    sha256: String(fact["sha256"] ?? ""),
  }));
}

/** The fields that the version of the contract names, as a list of names. */
function fieldsOf(track: Record<string, unknown>): string[] {
  const fields = track["required_fields"];
  return Array.isArray(fields) ? fields.map((field) => String(field)) : [];
}

/** Read a track of the view, or nothing when it is not readable. */
function parseTrack(json: string): Record<string, unknown> | null {
  if (json.trim() === "") return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}
