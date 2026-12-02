#!/usr/bin/env python3
"""Put the local extension back on a copy of the pinned SOP runtime.

The pinned runtime is an external artifact that `init` overwrites. This
script is the way to put the local extension back: it takes a copy of the
pinned runtime and writes the extended runtime, so the operation is a
replay instead of a re-typing of three functions from memory.

    python scripts/sop-local-extension/apply.py --base <pinned sop.py> --out <runtime>

`--verify <runtime>` does not write anything: it checks that the runtime in
the repository is exactly the pinned file with this extension on it.

Exit code 0 means the runtime is in place; anything else means it is not,
and says what differs.
"""
import argparse
import hashlib
import io
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from extension import (  # noqa: E402
    ExtensionError,
    apply_operations,
    load_manifest,
    read_lines,
    remove_operations,
    write_lines,
)

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def digest(lines):
    """The digest of the file the lines would be written to."""
    return hashlib.sha256(("\n".join(lines) + "\n").encode("utf-8")).hexdigest()


def verify(runtime_path, manifest):
    """Check that the runtime is the pinned file with the extension on it."""
    problems = []
    runtime = read_lines(runtime_path)

    # 1. The extension can be taken off, and what is left is the pinned file.
    try:
        base = remove_operations(runtime, manifest)
    except ExtensionError as error:
        return ["the extension could not be taken off the runtime: %s" % error]
    pinned = manifest["pinned"]["sha256"]
    if digest(base) != pinned:
        problems.append(
            "the runtime without the extension is not the pinned file "
            "(%s 0.3.7): expected %s, found %s"
            % (manifest["pinned"]["package"], pinned, digest(base))
        )

    # 2. Putting the extension back yields the runtime, byte for byte.
    try:
        replayed = apply_operations(base, manifest)
    except ExtensionError as error:
        problems.append("the extension could not be replayed: %s" % error)
        replayed = None
    if replayed is not None and replayed != runtime:
        problems.append(
            "replaying the extension onto the pinned file does not reproduce "
            "the runtime byte for byte"
        )

    # 3. The three functions and the three call sites are in the runtime.
    text = "\n".join(runtime)
    for name in ("def checked_documents(", "def project_document_digest(",
                 "def project_document_issues("):
        if text.count(name) != 1:
            problems.append("the runtime does not hold exactly one %s" % name)
    if text.count("project_document_issues(root, checked_documents(root), stage)") != 2:
        problems.append(
            "the runtime does not hang the check on the two gate paths"
        )
    if text.count('"project_documents": project_document_digest(') != 1:
        problems.append("the runtime does not bind the books to the release review")

    return problems


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", help="a copy of the pinned runtime")
    parser.add_argument("--out", help="where the extended runtime is written")
    parser.add_argument("--verify", help="the runtime to check, without writing")
    args = parser.parse_args(argv)

    manifest = load_manifest()

    if args.verify:
        problems = verify(args.verify, manifest)
        if problems:
            for problem in problems:
                print("- " + problem)
            return 1
        print("the runtime holds the local extension, byte for byte: %s"
              % manifest["extension_id"])
        return 0

    if not args.base or not args.out:
        print("either --base and --out, or --verify, is required")
        return 2

    base = read_lines(args.base)
    pinned = manifest["pinned"]["sha256"]
    if digest(base) != pinned:
        print("the base is not the pinned file (%s 0.3.7): expected %s, found %s"
              % (manifest["pinned"]["package"], pinned, digest(base)))
        return 1
    try:
        extended = apply_operations(base, manifest)
    except ExtensionError as error:
        print("the extension could not be replayed: %s" % error)
        return 1
    write_lines(args.out, extended)
    print("the extension was replayed onto %s" % args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
