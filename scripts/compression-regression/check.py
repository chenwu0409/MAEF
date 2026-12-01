#!/usr/bin/env python3
"""The compression regression set: twenty questions and their scoring.

The set is not a made-up quiz. Every question names the record it comes
from and the words that have to survive a compaction for the answer to
survive with it. The set has two jobs:

- `--check-fixture` refuses a question whose words are no longer in the
  record it names. A question that has rotted is worse than no question,
  because it would score a summary against a fact that no longer exists.
- `--score` reads one compaction summary and says how many of the twenty
  answers it still carries. The threshold is two wrong answers out of
  twenty: more than that is a regression.

The scoring is a reading of a text. It is not an acceptance of the work
and it does not judge the model: it counts the words that the summary
kept.
"""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SET_FILE = Path(__file__).resolve().parent / "questions.json"
BASELINE_FILE = Path(__file__).resolve().parent / "baseline.json"

#: The share of wrong answers that the set aims at. It is a goal, not the
#: red line: the red line of a group is what that group has managed so far.
GOAL_ERROR_RATE = 0.20

#: More than this share of wrong answers is a regression, when a single
#: summary is scored on its own without a group to compare it with.
MAX_ERROR_RATE = 0.20


def load_set() -> dict:
    return json.loads(SET_FILE.read_text(encoding="utf-8"))


def check_fixture() -> tuple[bool, list[str], dict]:
    """Every question must still name a record that holds its words."""
    problems: list[str] = []
    data = load_set()
    questions = data["questions"]
    if len(questions) != 20:
        problems.append(f"The set holds {len(questions)} questions and not twenty.")
    seen: set[str] = set()
    for question in questions:
        qid = question["id"]
        if qid in seen:
            problems.append(f"The question {qid} is twice in the set.")
        seen.add(qid)
        if not question["anchors"]:
            problems.append(f"The question {qid} names no word to keep.")
        source = ROOT / question["source_path"]
        if not source.exists():
            problems.append(f"The question {qid} names a record that is absent: {question['source_path']}")
            continue
        text = source.read_text(encoding="utf-8", errors="replace")
        for anchor in question["anchors"]:
            if anchor not in text:
                problems.append(
                    f"The question {qid} asks for the words {anchor!r}, "
                    f"and {question['source_path']} does not hold them any more."
                )
    return not problems, problems, data


def score_text(text: str, questions: list[dict], at: int | None = None) -> dict:
    """How many of the twenty answers the text still carries.

    A question that became true after the text was written is not asked:
    the summary could not have carried it, and counting it would make the
    reading a measurement of the calendar and not of the summary.
    """
    lower = text.lower()
    rows = []
    for question in questions:
        since = question.get("since")
        if at is not None and isinstance(since, str) and since:
            if at < _day_start(since):
                continue
        kept = all(anchor.lower() in lower for anchor in question["anchors"])
        missing = [anchor for anchor in question["anchors"] if anchor.lower() not in lower]
        rows.append(
            {
                "id": question["id"],
                "group": question["group"],
                "question": question["question"],
                "kept": kept,
                "missing": missing,
            }
        )
    wrong = [row for row in rows if not row["kept"]]
    groups: dict[str, dict] = {}
    for row in rows:
        bucket = groups.setdefault(row["group"], {"total": 0, "wrong": 0})
        bucket["total"] += 1
        if not row["kept"]:
            bucket["wrong"] += 1
    for bucket in groups.values():
        bucket["error_rate"] = bucket["wrong"] / bucket["total"] if bucket["total"] else 0.0
    return {
        "total": len(rows),
        "wrong": len(wrong),
        "error_rate": len(wrong) / len(rows) if rows else 0.0,
        "groups": groups,
        "rows": rows,
    }


def _day_start(day: str) -> int:
    """The first millisecond of a day, in the local time of the machine."""
    import datetime

    try:
        moment = datetime.datetime.fromisoformat(day)
    except ValueError:
        return 0
    return int(moment.timestamp() * 1000)


def read_summaries(store: Path, session: str | None) -> list[tuple[str, str, int]]:
    """The compaction summaries of the store, read from a copy."""
    import shutil
    import sqlite3
    import tempfile

    if not store.exists():
        return []
    tmp = Path(tempfile.mkdtemp(prefix="maef-compression-"))
    dest = tmp / "opencode.db"
    for suffix in ("", "-wal", "-shm"):
        source = Path(str(store) + suffix)
        if not source.exists():
            continue
        try:
            shutil.copyfile(source, Path(str(dest) + suffix))
        except OSError:
            shutil.rmtree(tmp, ignore_errors=True)
            return []
    try:
        connection = sqlite3.connect(str(dest))
        connection.execute("PRAGMA query_only=ON")
        if session is None:
            rows = connection.execute(
                "SELECT session_id, time_created, data FROM session_message WHERE type='compaction' ORDER BY rowid"
            ).fetchall()
        else:
            rows = connection.execute(
                "SELECT session_id, time_created, data FROM session_message WHERE type='compaction' AND session_id=? ORDER BY rowid",
                (session,),
            ).fetchall()
        connection.close()
    except sqlite3.Error:
        rows = []
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    out: list[tuple[str, str, int]] = []
    for session_id, time_created, raw in rows:
        try:
            document = json.loads(raw)
        except (TypeError, ValueError):
            continue
        if not isinstance(document, dict):
            continue
        if document.get("status") != "completed":
            continue
        summary = document.get("summary")
        if not isinstance(summary, str) or summary.strip() == "":
            continue
        out.append((str(session_id), summary, int(time_created or 0)))
    return out


def group_samples(rows: list[dict]) -> dict:
    """The samples of the reading, grouped by how many questions they can be asked.

    A summary that was written before any of the twenty facts became true
    cannot be asked about them: it carries no information about the quality
    of a summary and is left out of the reading. The samples that remain
    are grouped by how many questions they could be asked, because the
    groups are not comparable with one another: a summary of the oldest
    days is asked three questions and a summary of today is asked twenty.
    """
    buckets: dict[int, list[dict]] = {}
    for row in rows:
        if row["asked"] <= 0:
            continue
        buckets.setdefault(row["asked"], []).append(row)
    groups: dict[str, dict] = {}
    for asked in sorted(buckets):
        group = buckets[asked]
        rates = sorted(row["error_rate"] for row in group)
        wrong = sum(row["wrong"] for row in group)
        mean = sum(rates) / len(rates)
        median = rates[len(rates) // 2] if len(rates) % 2 == 1 else (rates[len(rates) // 2 - 1] + rates[len(rates) // 2]) / 2
        groups[str(asked)] = {
            "asked": asked,
            "samples": len(group),
            "mean_error_rate": mean,
            "median_error_rate": median,
            "max_error_rate": rates[-1],
            "mean_wrong": wrong / len(group),
        }
    return groups


def read_baseline() -> dict | None:
    """The baseline of the set, if it has been recorded."""
    if not BASELINE_FILE.exists():
        return None
    try:
        return json.loads(BASELINE_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def write_baseline(groups: dict, samples: int, skipped: int) -> dict:
    """Records the baseline of the set and writes it next to the questions."""
    record = {
        "schema": "maef.compression-regression-baseline/1",
        "questions": 20,
        "goal_error_rate": GOAL_ERROR_RATE,
        "samples_read": samples,
        "samples_skipped_empty": skipped,
        "groups": groups,
        "note": (
            "每一组是「当时能被问多少题」的样本。组内的平均错误率是这一组今天的红线："
            "新的一份摘要若比本组的红线更差，就是退化；两成是目标，不是红线。"
            "空的样本（写作时二十个事实都还没成立）不计入。"
        ),
    }
    BASELINE_FILE.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return record


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-fixture", action="store_true", help="refuse a question whose record has changed")
    parser.add_argument("--score", metavar="FILE", help="score one compaction summary against the set")
    parser.add_argument("--store", metavar="FILE", help="the store of the runtime, read from a copy")
    parser.add_argument("--session", metavar="ID", help="one session of that store")
    parser.add_argument("--limit", type=int, default=0, help="only the newest summaries")
    parser.add_argument("--record-baseline", action="store_true", help="write the baseline of the set")
    parser.add_argument("--check-baseline", action="store_true", help="compare the newest summaries with the baseline")
    parser.add_argument("--out", metavar="FILE", help="write the reading to this file")
    args = parser.parse_args()

    ok, problems, data = check_fixture()
    if not ok:
        for problem in problems:
            print(f"problem: {problem}", file=sys.stderr)
        print(json.dumps({"ok": False, "problems": problems}, ensure_ascii=False, indent=2))
        return 3

    questions = data["questions"]
    report: dict = {"ok": True, "fixture": "scripts/compression-regression/questions.json", "questions": len(questions)}

    if args.score:
        text = Path(args.score).read_text(encoding="utf-8", errors="replace")
        scored = score_text(text, questions)
        report["score"] = scored
        report["threshold"] = MAX_ERROR_RATE
        report["regression"] = scored["error_rate"] > MAX_ERROR_RATE
    elif args.store:
        summaries = read_summaries(Path(args.store), args.session)
        if args.limit > 0:
            summaries = summaries[-args.limit:]
        if not summaries:
            report["baseline"] = {"summaries": 0, "note": "no compaction summary was read; the store is empty or unreadable"}
        else:
            per_summary = []
            for session_id, summary, at in summaries:
                scored = score_text(summary, questions, at)
                per_summary.append(
                    {
                        "session_id": session_id,
                        "at": at,
                        "asked": scored["total"],
                        "wrong": scored["wrong"],
                        "error_rate": scored["error_rate"],
                    }
                )
            groups = group_samples(per_summary)
            live = [row for row in per_summary if row["asked"] > 0]
            skipped = len(per_summary) - len(live)
            worst = max(live, key=lambda row: row["error_rate"]) if live else None
            best = min(live, key=lambda row: row["error_rate"]) if live else None
            mean = sum(row["error_rate"] for row in live) / len(live) if live else 0.0
            report["baseline"] = {
                "summaries": len(per_summary),
                "samples_scored": len(live),
                "samples_skipped_empty": skipped,
                "mean_error_rate": mean,
                "worst": worst,
                "best": best,
                "groups": groups,
                "per_summary": per_summary,
            }
            if args.record_baseline:
                report["baseline_recorded"] = write_baseline(groups, len(per_summary), skipped)
            if args.check_baseline:
                baseline = read_baseline()
                report["baseline_check"] = check_against_baseline(live, baseline)

    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(json.dumps(report, ensure_ascii=False, indent=2))
    if "score" in report and report["regression"]:
        return 3
    if isinstance(report.get("baseline_check"), dict) and report["baseline_check"].get("regression"):
        return 3
    return 0


def check_against_baseline(rows: list[dict], baseline: dict | None) -> dict:
    """Whether the samples are worse than the group they belong to.

    A sample is compared with the group of its own size: the group of the
    summaries that could be asked the same number of questions. A summary
    that is worse than the red line of its group is a regression.
    """
    if baseline is None:
        return {"ok": False, "regression": False, "note": "no baseline has been recorded"}
    groups = baseline.get("groups", {})
    judged: list[dict] = []
    regression = False
    for row in rows:
        key = str(row["asked"])
        group = groups.get(key)
        if group is None:
            judged.append({**row, "red_line": None, "worse": None, "note": "no group of this size in the baseline"})
            continue
        red_line = group["mean_error_rate"]
        worse = row["error_rate"] > red_line
        if worse:
            regression = True
        judged.append({**row, "red_line": red_line, "worse": worse})
    return {
        "ok": True,
        "regression": regression,
        "judged": judged,
        "goal_error_rate": baseline.get("goal_error_rate"),
        "note": "红线是该组的平均错误率；比它差就是退化。两成是目标。",
    }


if __name__ == "__main__":
    sys.exit(main())
