# The materials of the round `run-02r2`

These files are the **prepared materials** of the round `run-02r2` (the
executor of `scripts/three-role-run-02/`), copied into the repository so
that the executor can be verified on any machine.

The round kept its own copy in the working directory of the machine that
prepared it (`build/three-role-live/run-02r2/`). That directory is not part
of the repository, and the files carried the absolute paths of that
machine, so the cases of the executor could not be read anywhere else: on a
second machine the whole file failed to load and **91 cases never ran**.

The copies here are the same materials with the paths of the machine
replaced by placeholders:

| Placeholder | The value on the machine that runs the tests |
|---|---|
| `{{REPO_ROOT}}` | the root of the repository, with `/` as the separator |
| `{{REPO_ROOT_WIN}}` | the root of the repository, with `\` as the separator |
| `{{HOME_WIN}}` | the home directory of the user, with `\` as the separator |
| `{{TEMP_ROOT}}` | the approved temporary root of the round |
| `{{NATIVE_BINARY}}` | the installation of the runtime that the contract names |

The paths are not written by hand: the temporary root and the installation
of the runtime come from `scripts/three-role-run-02/lib/contract.mjs`, and
the root of the repository comes from the place of the checkout.

`tests/three-role-run-02/materialize.ts` lays the materials down in the
place of the round (`build/three-role-live/run-02r2/`) before the cases
read them. Two rules hold:

- **A file that is already there is never written again.** The materials of
  the round of the owner are evidence: on the machine that prepared them,
  the copies of the repository are not used at all.
- **The bytes are the bytes of the round.** On the machine that prepared
  the round, the laid-down materials are identical to the original ones,
  and the digest of the package is the digest that the approval of the
  owner names (`docs/approvals/2026-11-18-run-02r2-owner-approval.json`).

What is in here:

| Path | What it is |
|---|---|
| `config/work-loop.config.json` | the configuration of the run (the paths are placeholders) |
| `fixture/.sop/docs/constitution.md` | the constitution of the synthetic project of the round |
| `fixture/.sop/tasks.json` | the ledger of the synthetic project, with the card of the round |
| `instance-config/opencode.json` | the minimal provider configuration of the isolated instance |
| `tasks/task-input.md` | the text of the task of the round |
| `plan/run-02r2-execution-plan.md` | the plan of the round (the paths are placeholders) |

Nothing in here is a credential, a private key, a token or a personal
datum: the fixture of the round is a synthetic project, written for one
isolated exercise with no tools.
