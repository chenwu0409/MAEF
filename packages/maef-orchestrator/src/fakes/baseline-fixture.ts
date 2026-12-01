/**
 * The fixtures of the normative asset.
 *
 * The asset of the coding team baseline is only usable when it agrees
 * with the anchor of its approval. A test that writes an asset of its
 * own therefore writes its own anchor: an anchor that the loader made up
 * would prove nothing, and an asset without an anchor is refused
 * before the loader ever looks at its content.
 *
 * The fixture computes the digest of the content that it writes and
 * records it in the anchor. That is what a test fixture is: an explicit
 * approval of a content of its own. It never approves anything in the
 * repository.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normativeContentDigest } from "../baseline.js";

/** The options of the fixture. */
export interface BaselineFixtureOptions {
  /** The version of the content that the anchor approves. */
  readonly approvedVersion?: string;
  /** The document that carried the approved text. */
  readonly approvalDocument?: string;
  /** The digest of that document. */
  readonly approvalDocumentSha256?: string;
  /** The date of the approval. */
  readonly approvedOn?: string;
  /** The words of the approval. */
  readonly approval?: string;
}

/**
 * Write an asset and the anchor of its approval into a directory.
 *
 * The digest of the content of the asset is written into the asset
 * itself and into the anchor, so that the two agree: the fixture is a
 * valid asset of a content of its own.
 */
export function writeBaselineFixture(
  dir: string,
  asset: Record<string, unknown>,
  options: BaselineFixtureOptions = {},
): { readonly assetPath: string; readonly approvalPath: string; readonly contentSha256: string } {
  mkdirSync(dir, { recursive: true });
  const contentSha256 = normativeContentDigest(asset);
  const source = (asset["source"] ?? {}) as Record<string, unknown>;
  const effective = (asset["effective"] ?? {}) as Record<string, unknown>;
  const approvedVersion =
    options.approvedVersion ?? String(effective["approved_version"] ?? asset["baseline_version"] ?? "");
  const written = {
    ...asset,
    effective: {
      ...effective,
      approved_version: approvedVersion,
      content_sha256: contentSha256,
      anchor: String(effective["anchor"] ?? "coding-team.approval.json"),
    },
  };
  const assetPath = join(dir, "coding-team.json");
  writeFileSync(assetPath, `${JSON.stringify(written, null, 2)}\n`, "utf8");
  const approvalPath = join(dir, "coding-team.approval.json");
  const anchor = {
    schema_version: "0.1.0",
    baseline_id: String(asset["baseline_id"] ?? ""),
    approved_version: approvedVersion,
    approved_content_sha256: contentSha256,
    approval_document:
      options.approvalDocument ?? String(source["document"] ?? "docs/proposals/CODING_TEAM_BASELINE-0.1-review.md"),
    approval_document_sha256:
      options.approvalDocumentSha256 ??
      String(source["sha256"] ?? "dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e"),
    approved_on: options.approvedOn ?? String(source["approved_on"] ?? "2026-11-17"),
    approval: options.approval ?? String(source["approval"] ?? "测试夹具：仅用于合成验证"),
  };
  writeFileSync(approvalPath, `${JSON.stringify(anchor, null, 2)}\n`, "utf8");
  return { assetPath, approvalPath, contentSha256 };
}

/**
 * Write an anchor of an approval into a directory of its own.
 *
 * A test that wants a broken anchor writes the anchor itself and the
 * asset stays the one of the repository.
 */
export function writeApprovalAnchor(dir: string, anchor: Record<string, unknown>): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "coding-team.approval.json");
  writeFileSync(path, `${JSON.stringify(anchor, null, 2)}\n`, "utf8");
  return path;
}
