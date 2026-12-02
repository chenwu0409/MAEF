#!/usr/bin/env python3
"""The local extension of the pinned SOP runtime, as replayable data.

The pinned runtime (`.sop/runtime/sop.py`) is an external, pinned artifact.
This project added one local, append-only extension to it: the three generic
functions that let the fixed gate also check the project's own canonical
books, plus the three call sites that hang them on the gate, plus one
narrowing of the placeholder rule that the fixed gate applies (the
narrowing is one line, it is reversible, and the upstream file itself is
untouched).

`init` copies the pinned package over the runtime, so the extension used to
vanish silently: the declaration file stayed in the repository, the books
stopped being checked, and nothing said so.

The extension is therefore written down here as data -- one verbatim block and
five anchored operations -- and the two functions below can put it on a fresh
copy of the pinned runtime, or take it off again, both deterministically.

The rules of the replay:

* **Anchors, not line numbers.** Every operation names the *exact* line it
  hangs on, and the line must occur exactly once in the base. A base that
  does not match is refused, not guessed at.
* **Reversible.** Every operation can be undone, so the base can be recovered
  from the runtime and compared with the pinned file byte for byte.
* **No hidden state.** The block is a file in this directory, not a string
  buried in the code.
"""
import io
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
MANIFEST = os.path.join(HERE, "manifest.json")


class ExtensionError(Exception):
    """The extension could not be applied, or could not be taken off."""


def load_manifest():
    """The manifest of the extension, with the block contents resolved."""
    with io.open(MANIFEST, encoding="utf-8") as handle:
        manifest = json.load(handle)
    blocks = {}
    for name, relative in manifest.get("blocks", {}).items():
        path = os.path.join(HERE, relative.replace("/", os.sep))
        with io.open(path, encoding="utf-8", newline="") as handle:
            text = handle.read()
        # A block is a list of lines, the way it sits in a source file.
        blocks[name] = text.split("\n")
        if blocks[name] and blocks[name][-1] == "":
            blocks[name] = blocks[name][:-1]
    manifest["_blocks"] = blocks
    return manifest


def _unique_index(lines, needle, operation):
    hits = [index for index, line in enumerate(lines) if line == needle]
    if len(hits) != 1:
        raise ExtensionError(
            "the anchor of the operation %r occurs %d times in the file, "
            "expected exactly one: %r" % (operation, len(hits), needle)
        )
    return hits[0]


def apply_operations(base_lines, manifest):
    """The base with the extension put on it."""
    result = list(base_lines)
    for operation in manifest["operations"]:
        kind = operation["kind"]
        anchor = operation["anchor_line"]
        if kind == "insert_before":
            index = _unique_index(result, anchor, operation["id"])
            block = manifest["_blocks"][operation["block"]]
            result[index:index] = list(block)
        elif kind == "replace_line":
            index = _unique_index(result, anchor, operation["id"])
            result[index:index + 1] = list(operation["lines"])
        elif kind == "insert_after":
            index = _unique_index(result, anchor, operation["id"])
            result[index + 1:index + 1] = list(operation["lines"])
        else:
            raise ExtensionError("the operation %r has an unknown kind %r"
                                 % (operation["id"], kind))
    return result


def remove_operations(extended_lines, manifest):
    """The extension taken off, so the base can be recovered."""
    result = list(extended_lines)
    for operation in reversed(manifest["operations"]):
        kind = operation["kind"]
        anchor = operation["anchor_line"]
        if kind == "insert_before":
            index = _unique_index(result, anchor, operation["id"])
            block = manifest["_blocks"][operation["block"]]
            found = result[index - len(block):index]
            if found != list(block):
                raise ExtensionError(
                    "the block of the operation %r is not where it belongs"
                    % operation["id"]
                )
            del result[index - len(block):index]
        elif kind == "replace_line":
            lines = list(operation["lines"])
            hits = [
                index for index in range(len(result) - len(lines) + 1)
                if result[index:index + len(lines)] == lines
            ]
            if len(hits) != 1:
                raise ExtensionError(
                    "the replacement of the operation %r occurs %d times in "
                    "the file, expected exactly one" % (operation["id"], len(hits))
                )
            result[hits[0]:hits[0] + len(lines)] = [anchor]
        elif kind == "insert_after":
            index = _unique_index(result, anchor, operation["id"])
            lines = list(operation["lines"])
            found = result[index + 1:index + 1 + len(lines)]
            if found != lines:
                raise ExtensionError(
                    "the lines of the operation %r are not where they belong"
                    % operation["id"]
                )
            del result[index + 1:index + 1 + len(lines)]
        else:
            raise ExtensionError("the operation %r has an unknown kind %r"
                                 % (operation["id"], kind))
    return result


def read_lines(path):
    """The lines of a file, the way Python sees them."""
    with io.open(path, encoding="utf-8", newline="") as handle:
        text = handle.read()
    lines = text.split("\n")
    if lines and lines[-1] == "":
        lines = lines[:-1]
    return lines


def write_lines(path, lines):
    """The lines of a file, written back the way Python sees them."""
    with io.open(path, "w", encoding="utf-8", newline="") as handle:
        handle.write("\n".join(lines) + "\n")
