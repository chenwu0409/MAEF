# --- Project-local checked documents (MAEF extension, 2026-12-01) ---
# The pinned SOP checks the documents under `.sop/docs/` only. The three
# readable canonical books of this project live under `docs/`, outside that
# set, so the fixed gate used to have nothing to say about them. A project may
# now declare them in `.sop/checked-documents.json`; the gate then checks that
# each declared document exists, holds no placeholder, carries every required
# section with content, and names every required field.
#
# The declaration is project-local on purpose: the pinned runtime stays
# generic, and what counts as "required" is the project's own decision.
CHECKED_DOCUMENTS_FILE = ".sop/checked-documents.json"


def checked_documents(root):
    """The project-local documents this project asks the fixed gate to check."""
    path = root / CHECKED_DOCUMENTS_FILE
    if not path.is_file():
        return []
    try:
        registry = read_json(path)
    except (OSError, ValueError, TypeError):
        return []
    if not isinstance(registry, dict):
        return []
    documents = registry.get("documents")
    if not isinstance(documents, list):
        return []
    entries = []
    for item in documents:
        if not isinstance(item, dict):
            continue
        value = item.get("path")
        if not isinstance(value, str) or not value.strip():
            continue
        stage = item.get("stage", 0)
        if not isinstance(stage, int) or isinstance(stage, bool) or stage < 0:
            stage = 0
        sections = []
        declared = item.get("sections")
        for section in declared if isinstance(declared, list) else []:
            if not isinstance(section, dict):
                continue
            heading = section.get("heading")
            if not isinstance(heading, str) or not heading.strip():
                continue
            fields = section.get("fields")
            sections.append((heading, [field for field in fields
                                       if isinstance(field, str) and field.strip()]
                             if isinstance(fields, list) else []))
        entries.append({"id": item.get("id") if isinstance(item.get("id"), str) else value,
                        "path": value, "stage": stage, "sections": sections})
    return entries


def project_document_digest(root, entries):
    """A digest of the project-local documents and of the declaration itself."""
    digest = hashlib.sha256()
    declaration = root / CHECKED_DOCUMENTS_FILE
    digest.update(CHECKED_DOCUMENTS_FILE.encode())
    digest.update(declaration.read_bytes() if declaration.is_file() else b"MISSING")
    for entry in sorted(entries, key=lambda item: item["path"]):
        path = root / entry["path"]
        digest.update(entry["path"].encode())
        digest.update(path.read_bytes() if path.is_file() else b"MISSING")
    return digest.hexdigest()


def project_document_issues(root, entries, stage):
    """Check the structure of the project-local documents the gate was asked to check."""
    issues = []
    for entry in entries:
        if entry["stage"] > stage:
            continue
        path = root / entry["path"]
        if not path.is_file():
            issues.append("缺少项目正本文档: " + entry["path"])
            continue
        content = path.read_text(encoding="utf-8")
        if PLACEHOLDER.search(content):
            issues.append("项目正本文档尚未填写或有阻塞澄清: " + entry["path"])
        chunks = re.split(r"^##[ \t]+(.+?)[ \t]*$", content, flags=re.M)
        sections = dict(zip(chunks[1::2], chunks[2::2]))
        for heading, fields in entry["sections"]:
            body = sections.get(heading)
            if body is None:
                issues.append("项目正本文档缺少章节: " + entry["path"] + " / " + heading)
                continue
            # Quoted instructions and empty checklist items are not project decisions.
            lines = [line.strip() for line in body.splitlines()
                     if line.strip() and not line.lstrip().startswith((">", "#", "<!--"))]
            lines = [line for line in lines if not re.fullmatch(r"[-| :]+|- \[[ x]\]", line)]
            if not lines:
                issues.append("项目正本文档缺少章节内容: " + entry["path"] + " / " + heading)
            for field in fields:
                if field not in body:
                    issues.append("项目正本文档缺少必备字段: " + entry["path"] + " / "
                                  + heading + " / " + field)
    return issues


