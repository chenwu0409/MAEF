/**
 * The index of the sources of a package of the host.
 *
 * The fourth round of the review measured a package of sixteen risks in
 * which **4,048 characters** were the *same* source reference written
 * again under every risk, while the top level of the package already
 * carried the same files and the same versions in a `sources` index. The
 * duplication was pure cost: the reader paid for the same reference
 * sixteen times.
 *
 * So the shape of a package of the host is fixed here:
 *
 * - the **top level** carries a `sources` index: every source once,
 *   with its path, its digest and its size;
 * - every **entry** of the package carries a **reference** to a source
 *   of that index, and never the source itself.
 *
 * The module is pure: it builds the index and it rewrites the entries
 * that carry a body into entries that carry a reference, and it says how
 * many characters the shape saved.
 */

/** One source of a package of the host. */
export interface SourceReference {
  /** The path of the source, as the reader knows it. */
  readonly path: string;
  /** The digest of the source. */
  readonly sha256: string;
  /** The size of the source, in characters. */
  readonly chars: number;
}

/** The index of the sources of a package. */
export interface SourceIndex {
  /** The sources, one entry per file, in the order they appeared. */
  readonly sources: readonly SourceReference[];
}

/** One entry of a package, before the shape is applied. */
export interface PackageEntry {
  /** The id of the entry. */
  readonly id: string;
  /** The body of the entry. */
  readonly body: string;
  /** The path of the source the entry came from, when it came from one. */
  readonly source_path?: string;
}

/** One entry of a package, after the shape is applied. */
export interface ShapedPackageEntry {
  /** The id of the entry. */
  readonly id: string;
  /** The body of the entry, without the source that was written again. */
  readonly body: string;
  /** The reference to the source of the entry, when it has one. */
  readonly source?: SourceReference;
}

/** A package of the host with the fixed shape. */
export interface ShapedPackage {
  /** The index of the sources, at the top level. */
  readonly sources: readonly SourceReference[];
  /** The entries, each one carrying a reference instead of a source. */
  readonly entries: readonly ShapedPackageEntry[];
  /** The characters the shape saved. */
  readonly saved_chars: number;
}

/** The name of the field that carries the reference of a source. */
export const SOURCE_REFERENCE_FIELD = "source_ref";

/**
 * Build the index of the sources of a package.
 *
 * A source that appears twice is listed once: the index is a set of
 * files, not a list of mentions.
 */
export function buildSourceIndex(
  entries: readonly PackageEntry[],
  digests: Readonly<Record<string, { sha256: string; chars: number }>> = {},
): SourceIndex {
  const seen = new Map<string, SourceReference>();
  for (const entry of entries) {
    const path = entry.source_path;
    if (path === undefined || path === "") continue;
    if (seen.has(path)) continue;
    const digest = digests[path];
    seen.set(path, {
      path,
      sha256: digest?.sha256 ?? "",
      chars: digest?.chars ?? 0,
    });
  }
  return { sources: [...seen.values()] };
}

/**
 * Apply the fixed shape to a package.
 *
 * The body of an entry loses the source it carried, and the entry
 * carries a reference to the source instead. The characters that were
 * written again are counted, so that the saving is a number and not a
 * claim.
 */
export function shapePackage(
  entries: readonly PackageEntry[],
  digests: Readonly<Record<string, { sha256: string; chars: number }>> = {},
): ShapedPackage {
  const index = buildSourceIndex(entries, digests);
  const byPath = new Map(index.sources.map((source) => [source.path, source]));
  const shaped: ShapedPackageEntry[] = [];
  let saved = 0;
  for (const entry of entries) {
    const source = entry.source_path === undefined ? undefined : byPath.get(entry.source_path);
    if (source === undefined) {
      shaped.push({ id: entry.id, body: entry.body });
      continue;
    }
    const marker = `${SOURCE_REFERENCE_FIELD}=${source.path}`;
    const body = entry.body.includes(marker)
      ? entry.body
      : entry.body.replace(/\s*来源[:：]\s*\S+/g, "").replace(/\n{2,}/g, "\n").trimEnd();
    saved += Math.max(0, entry.body.length - body.length);
    shaped.push({ id: entry.id, body, source });
  }
  return { sources: index.sources, entries: shaped, saved_chars: saved };
}
