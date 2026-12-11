import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * The fixed gate now checks the three readable canonical books.
 *
 * The pinned SOP of this repository checks the documents under `.sop/docs/`.
 * The three books a reader actually starts from — the entry, the plan book and
 * the interface book — live under `docs/`, outside that set, so for a long
 * time the fixed gate had nothing to say about them. They are now declared in
 * `.sop/checked-documents.json`, and the gate checks each declared document:
 * it must exist, hold no placeholder, carry every required section with
 * content, and name every required field.
 *
 * The declaration is project-local; the check itself lives in the pinned
 * runtime. So this test drives the runtime rather than re-implementing the
 * rule: a second implementation would be a second source of truth, and the
 * second source is the one that goes stale.
 *
 * A check that never fails is not a check, so every rule is proven in both
 * directions: green on the real repository, red on a deliberately broken
 * copy of it.
 */

const ROOT = resolve(__dirname, "..", "..");
const RUNTIME_DIR = join(ROOT, ".sop", "runtime");
const DECLARATION = join(ROOT, ".sop", "checked-documents.json");
const CANONICAL = ["docs/START-HERE.md", "docs/roadmap.md", "docs/interfaces.md"];

/** The python program that reports what the fixed gate says about a root. */
const PROBE = `
import json, pathlib, sys
sys.path.insert(0, sys.argv[1])
import sop
root = pathlib.Path(sys.argv[2])
entries = sop.checked_documents(root)
issues = sop.project_document_issues(root, entries, 0)
print(json.dumps({"issues": issues}, ensure_ascii=False))
`;

/** The python program that reports the scope of a manual review. */
const SCOPE_PROBE = `
import json, pathlib, sys
sys.path.insert(0, sys.argv[1])
import sop
root = pathlib.Path(sys.argv[2])
config = {"profile": "M", "risk": "normal", "stack": "default", "modules": [],
          "platform": None, "environments": None}
spec = {"documents": ["constitution", "requirements", "design", "plan", "validation"]}
print(json.dumps({"scope": sop.review_scope(root, config, spec, sys.argv[3])}, ensure_ascii=False))
`;

/** What the fixed gate says about a project root. */
function gateSays(root: string): string[] {
  const result = spawnSync("python", ["-c", PROBE, RUNTIME_DIR, root], {
    encoding: "utf8",
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  if (result.status !== 0) {
    throw new Error(`the fixed gate could not be run: ${result.stderr}`);
  }
  return JSON.parse(result.stdout).issues as string[];
}

/** A copy of the project that holds the declaration and the three books. */
function copyOfProject(): string {
  const temp = mkdtempSync(join(tmpdir(), "maef-checked-documents-"));
  mkdirSync(join(temp, ".sop"), { recursive: true });
  mkdirSync(join(temp, "docs"), { recursive: true });
  cpSync(DECLARATION, join(temp, ".sop", "checked-documents.json"));
  for (const book of CANONICAL) {
    cpSync(join(ROOT, book), join(temp, book));
  }
  return temp;
}

/** The body of one document of the copy, with one heading renamed. */
function renameHeading(root: string, book: string, from: string, to: string): void {
  const path = join(root, book);
  writeFileSync(path, readFileSync(path, "utf8").replace(from, to), "utf8");
}

/** The scope of a manual review, as the fixed gate computes it. */
function reviewScope(root: string, name: string): string {
  const result = spawnSync("python", ["-c", SCOPE_PROBE, RUNTIME_DIR, root, name], {
    encoding: "utf8",
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  if (result.status !== 0) {
    throw new Error(`the review scope could not be computed: ${result.stderr}`);
  }
  return JSON.parse(result.stdout).scope as string;
}

describe("the fixed gate checks the canonical books of the project", () => {
  it("declares the three books a reader starts from", () => {
    const declaration = JSON.parse(readFileSync(DECLARATION, "utf8")) as {
      schema_version: number;
      documents: { id: string; path: string; stage: number; sections: unknown[] }[];
    };
    expect(declaration.schema_version).toBe(1);
    expect(declaration.documents.map((document) => document.path)).toEqual(CANONICAL);
    for (const document of declaration.documents) {
      expect(document.stage).toBe(0);
      expect(document.sections.length).toBeGreaterThan(0);
    }
  });

  it("says nothing about the real repository, because the books are in order", () => {
    expect(gateSays(ROOT)).toEqual([]);
  });

  it("fails when a required section is gone", () => {
    const temp = copyOfProject();
    try {
      renameHeading(temp, "docs/roadmap.md", "## 横向规则三：状态怎么读", "## 横向规则三（改写）：状态怎么读");
      const issues = gateSays(temp);
      expect(issues.length).toBeGreaterThan(0);
      expect(issues.join("\n")).toContain("横向规则三：状态怎么读");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("fails when a required section lost its content", () => {
    const temp = copyOfProject();
    try {
      const path = join(temp, "docs/interfaces.md");
      const text = readFileSync(path, "utf8");
      const emptied = text.replace(
        /^## 提示词只引用，不重述[\s\S]*?(?=^## )/m,
        "## 提示词只引用，不重述\n\n---\n\n",
      );
      expect(emptied).not.toBe(text);
      writeFileSync(path, emptied, "utf8");
      const issues = gateSays(temp);
      expect(issues.length).toBeGreaterThan(0);
      expect(issues.join("\n")).toContain("提示词只引用，不重述");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("fails when a required field is gone", () => {
    const temp = copyOfProject();
    try {
      const path = join(temp, "docs/START-HERE.md");
      const text = readFileSync(path, "utf8");
      const weakened = text.replace("不做 Git 写入", "必要时可以写入");
      expect(weakened).not.toBe(text);
      writeFileSync(path, weakened, "utf8");
      const issues = gateSays(temp);
      expect(issues.length).toBeGreaterThan(0);
      expect(issues.join("\n")).toContain("不做 Git 写入");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("fails when a book still holds a placeholder", () => {
    const temp = copyOfProject();
    try {
      const path = join(temp, "docs/roadmap.md");
      writeFileSync(path, `${readFileSync(path, "utf8")}\nTODO: 补齐这一段。\n`, "utf8");
      const issues = gateSays(temp);
      expect(issues.length).toBeGreaterThan(0);
      expect(issues.join("\n")).toContain("docs/roadmap.md");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("fails when a declared book does not exist at all", () => {
    const temp = copyOfProject();
    try {
      // `unlinkSync` and not `rmSync`: on a path that holds non-ASCII
      // characters, `rmSync` of a single file reports success and leaves the
      // file where it is, so the check would never see it missing.
      unlinkSync(join(temp, "docs", "interfaces.md"));
      const issues = gateSays(temp);
      expect(issues.length).toBeGreaterThan(0);
      expect(issues.join("\n")).toContain("docs/interfaces.md");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("binds the books to the release review, and only to the release review", () => {
    const temp = copyOfProject();
    try {
      const before = reviewScope(temp, "release");
      const acceptanceBefore = reviewScope(temp, "acceptance");

      // The declaration lives under `.sop/`, which the source fingerprint of
      // the release scope does not cover. So a change of the declaration can
      // only reach the scope through the books themselves.
      const declaration = join(temp, ".sop", "checked-documents.json");
      const changed = JSON.parse(readFileSync(declaration, "utf8")) as {
        documents: { sections: { fields: string[] }[] }[];
      };
      changed.documents[0].sections[0].fields.push("一份只能写在正本里的字段");
      writeFileSync(declaration, JSON.stringify(changed, null, 2), "utf8");

      expect(reviewScope(temp, "release")).not.toBe(before);
      // The acceptance scope approves observable requirements; it is not
      // disturbed by the shape of the canonical books.
      expect(reviewScope(temp, "acceptance")).toBe(acceptanceBefore);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
