# The runner of the run-02 exercise

This directory holds the task specific runner of the run-02 exercise. It is
the only place that knows how a run of the exercise is performed. The plan
of the run (`build/three-role-live/run-02/plan/run-02-execution-plan.md`)
describes the same steps in prose; the runner performs them.

The runner is **preparation material**. It was not executed against a real
instance in this round: it was verified with local syntax checks, with the
static check of the package and with stand-ins for the process, the network
and the file system.

## The two modes

```powershell
# The plan: reads the run package, starts nothing, writes nothing.
node F:\projects\MAEF\scripts\three-role-run-02\run-02.mjs --mode plan

# The run: needs an approval record of the owner.
node F:\projects\MAEF\scripts\three-role-run-02\run-02.mjs --mode execute `
  --approval <path of the approval record>
```

`--mode plan` exits with `0` when the package matches the contract and with
`1` when it does not. `--mode execute` exits with `0` when the run finished,
with `1` when a step failed and with `3` when the run was refused before it
started. The exit code of the plan mode is the only value that this round
produced; the exit code of the execute mode is still unknown.

## The approval record

The runner refuses to start without a **complete** approval record. The
record is refused when it is missing, when it is not an approval (`status`
has to be `approved`), when it does not name a human answer source, when it
is older than a day or already expired, when it was written for other
materials of the run, when its scope is not the fixed scope of this run, when
it does not accept exactly the risks that this run names, or when it does not
name the limited dependency risk of this run:

```json
{
  "scope": "run-02",
  "status": "approved",
  "approved_by": "<the person who approved the run>",
  "approved_at": "<an ISO date in the past, at most 24 hours old>",
  "expires_at": "<an ISO date in the future>",
  "answer_source": "<the written answer of the owner in the review of this run>",
  "package_digest": "<the package_digest that `--mode plan` printed>",
  "scope_facts": { "<the scope_facts that `--mode plan` printed>": "..." },
  "accepted_risks": ["R-FIX-01", "R-FIX-08"],
  "accepted_dependency_exception": "R-FIX-04"
}
```

The three values `package_digest`, `scope_facts` and
`accepted_dependency_exception` are printed by `--mode plan`. A change of any
material of the run (the configuration, the fixture, the minimal provider
configuration, the task text, the plan) changes the digest, and an approval
that was written for the old materials is refused.

`accepted_dependency_exception` is the **limited** exception of the owner for
the red dependency audit of this commit (`R-FIX-04`). The runner only checks
that the record of the approval writes that clause down: it does not issue
the exception, it does not sign it in the place of the owner and it does not
change the gate of the dependencies. Before the owner answers, the field
stays pending and no run starts.

The runner never writes such a record and never signs one. The record is
written by the owner of the project.

## The one attempt of the run

The run may be used **once**. Before anything is written and before any
process starts, the runner creates the ledger
`<approved temporary root>\attempt-ledger\run-02-attempt.json` with an
exclusive create. The file is never removed: a run that failed, a runner
that was stopped and a machine that was restarted all find the same ledger
and refuse a second attempt.

## What the runner does

The order of the steps is fixed:

1. `verify_package` — the configuration and the files of the package are read
   and compared with the contract of `lib/contract.mjs`: the budget (9), the
   wall clock (900000 ms), the request timeout (60000 ms), `deny_all`, the
   model, the ports and the paths all have to be the fixed ones. A deviation
   is a refusal.
2. `read_approval` — the approval record is read and checked as described
   above, and it is bound to the digest of the materials of this run.
3. `verify_installation` — the **bytes** of the installation of the runtime
   are read and their digest is compared with the digest that the contract
   fixes. A missing installation (`RUN02-INS-001`), an installation that
   cannot be read (`RUN02-INS-002`) and an installation with another digest
   (`RUN02-INS-003`) are three refusals. The check runs before the first
   write and before the first process: nothing is started and the one
   attempt of the run is not consumed.
4. `check_attempt` — the chain of the paths of the ledger is verified
   **before** the first write: the approved temporary root, its ancestors,
   the directory of the ledger and the file of the ledger have to be free of
   links, and an existing ledger has to be a readable record of the scope
   `run-02`. A link, an unreadable path and a damaged ledger are refusals;
   the runner never deletes the ledger and never resets it. Then the one
   attempt of this run has to be unused.
5. `check_ports` — the ports of the instance and of the Core have to be free.
   A foreign process is never ended.
6. `check_ownership` — no earlier round of this exercise may own the targets
   of this run. An earlier directory is **kept**, never deleted.
7. `reserve_attempt` — the ledger of the one attempt is created, exclusively.
8. `prepare_workspace` — the synthetic fixture and the minimal provider
   configuration are copied into the approved temporary root. Nothing is
   deleted; a directory that already exists is a refusal.
9. `read_credential` — the one approved credential is read from the process
   environment. No other route is tried, the value is never printed and never
   written to a file.
10. `check_instance_env` — the environment of the instance is audited.
11. `start_instance` — the runtime is started hidden, with its own data,
    configuration, state and cache directories and a random password that
    stays in memory. A start that fails is a **recorded** failure, not an
    exception of the runner: the step carries the fixed code of the failure
    (`RUN02-SPN-003` for a missing command, `RUN02-SPN-004` for a refused
    command, `RUN02-SPN-005` for any other failure of the spawn) and the run
    enters its cleanup.
12. `readiness_gate` — the instance is asked for its catalogue with the Basic
    credential and with the deep object query of the fixed client of 2.3.0.
    The gate waits for the approved model to be **active and enabled**; it
    has one absolute deadline that covers the response head **and** the
    response body, a redirect is never followed, and an answer that arrives
    after the deadline is a failure.
13. `start_core` — the Core is started as a resident child of the runner. A
    failed start is a recorded failure as well, and the instance that was
    started before it is stopped in the cleanup.
14. `read_core_discovery` — the real discovery record of the Core is read back
    and it has to belong to the process of this run.
15. `run_work_loop` — the work loop of the configuration runs. It is given the
    approved credential and no other route. **A timeout is irreversible**: a
    child that exits with the code 0 after the deadline is the exit of the
    cleanup, not a success of the work loop, and the round stays failed.
16. `stop_work_loop` / `stop_core` / `stop_instance` — in the `finally`: the
    three children are stopped separately. A child is only ended when the
    operating system confirms that the process id still carries the birth
    time that was recorded at the start; a process that already exited, a
    process whose identity cannot be confirmed and a process whose id was
    reused are never ended, and the failure of one cleanup never skips the
    cleanup of another one.
17. `verify_core_port` / `verify_instance_port` / `verify_user_service` — the
    two ports have to be released and the daily service of the user is only
    observed, never touched.
18. `write_evidence` — the evidence of the run is written into a **new** file
    of `build/three-role-live/run-02/evidence/`. An existing evidence file is
    never overwritten.

## The shape of a failure

Every exit of the runner answers with a **fixed code**, the **step** that
failed and a fixed explanation. The text of an untrusted input — a broken
JSON file, the message of an exception of the operating system, the output of
a child — is never repeated, not in a reason, not in a step, not in the
evidence and not on the command line. The code is enough to find the place
that failed.

The codes live in `lib/contract.mjs` under `SAFETY_CODES`. The families are:

- `RUN02-CFG-*` — the configuration of the run is missing, unreadable or broken.
- `RUN02-APR-*` — the approval record is missing, incomplete, expired or bound to other materials.
- `RUN02-INS-*` — the installation of the runtime is missing, unreadable or has another digest.
- `RUN02-PATH-*` — a path of the run breaks the path policy.
- `RUN02-LED-*` — the ledger of the attempt is reserved, linked or damaged.
- `RUN02-SPN-*` — a process of the run could not be started (`RUN02-SPN-001`
  a refused start, `RUN02-SPN-002` a start without a process id,
  `RUN02-SPN-003` a missing command, `RUN02-SPN-004` a refused command,
  `RUN02-SPN-005` any other failure of the spawn).
- `RUN02-TMO-001` — the work loop hit the wall clock of the run.
- `RUN02-WKL-001` — the work loop failed.
- `RUN02-ENV-*` — the environment of the run or of a child is not isolated.
- `RUN02-RDY-*` — the readiness gate did not pass.
- `RUN02-DSC-*` — the discovery record of the Core does not match.
- `RUN02-EVD-*` — the evidence could not be written or already exists.
- `RUN02-INT-001` — an unexpected failure of the runtime.

A refusal (before the run started) exits with `3`, a failed run exits with
`1` and a finished run exits with `0`. The payload that the command line
prints carries the same fixed codes and never the text of an input.

## The secrets

Two values never appear in a file, in a log line or in an error message: the
random password of the instance and the approved credential. They are handed
to the children through the environment only and they are replaced by
`[REDACTED]` in everything the runner writes. The runner scans its own
evidence before it writes it and refuses to write an evidence that carries a
secret.

The environment of a child is built from scratch: only the plain system
entries are inherited, every credential shaped entry of the user is dropped,
and the audit refuses an environment that carries an entry point of the user.

## The offline verification

The tests of the runner live in `tests/three-role-run-02/run-02-runner.test.ts`
and use stand-ins only: no real process is started, no real credential is
read and no real port is touched. They cover the package check (the budget,
the timeouts and the permissions), the approval record (denial, pending, a
wrong digest, an expiry, a reuse, a race), the readiness gate (the
credential, the query, the enablement, a hanging head, a hanging body, a
late answer, a redirect and the deadline), the path policy (the root, the
ancestors, the links, the refusal to delete and the exclusive create), the
isolation of the environment of the children, the identity of the processes
(the birth time, the reuse of a process id, a spawn failure and a failed
cleanup), the redaction and the order of the steps of a run.

The counterexamples of the residual fix of the independent review live in
`tests/three-role-run-02/run-02-residual-fix.test.ts`. They are written
against the real code of the runner and they are faithful to the boundary of
Node:

- the **real** `spawn` of Node with a command that does not exist (no process
  id, then an asynchronous error) and the stand-in that never reports an
  error;
- a start that fails in the instance, in the Core and in the work loop: the
  failure is recorded, the text of the failure is not repeated and the
  processes that were started are stopped;
- a timeout of the work loop with an exit that has the code 0, an exit with
  another code and no exit at all;
- a ledger whose root, ancestor, directory or file is a link and a damaged
  ledger, driven through the real order of `executeRun` with an assertion
  that the external target has **zero** new entries;
- a broken configuration, a broken approval, an exception of the runtime, a
  failure of the write of the evidence and the output of the command line:
  every one of them carries a fixed code and no text of the input;
- the installation of the runtime: the right digest, a wrong digest, an
  unreadable file and a missing file, and the entry point of the runner,
  which has to start **nothing** in the three refusals.

## The limits

- The runner was never run against a real instance. Every fact about a real
  instance stays unknown until the owner approves a run.
- The runner does not write the approval record, does not approve anything
  and does not start the run on its own.
- The isolation is not an operating system boundary: the instance runs as the
  user of the machine and `deny_all` only constrains the tool channel of the
  roles.
- The path policy checks a path and then writes to it: the race between the
  check and the write is a known residual and is not closed.
- The two risks that an approval has to accept (`R-FIX-01`, `R-FIX-08`) and
  the limited dependency exception (`R-FIX-04`) are the choice of the owner;
  the runner only names them and checks that the record of the approval
  writes them down.
- The digest of the installation is verified against the digest that the
  contract fixes. The runner does not install, upgrade, sign or migrate
  anything: a binary that does not match is a refusal, not a repair.
