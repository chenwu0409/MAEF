# Phase 0 compatibility protocol

Use disposable synthetic workspaces and a clean dedicated OS account/container with no production credentials, no git remotes and restricted egress. Do not install plugins/MCP or execute unreviewed global config. CLI permissions alone are insufficient. Record command/steps, actual exit/observation, selected binary/packages/config origins, SHA256, redacted logs, reviewer and timestamp for each case. Initial status NOT_RUN.

| Case | Operation and expected result | Failure / evidence |
|---|---|---|
| C01 | inventory.py records version/path for Python, Node, pnpm, git, OpenCode; absent tool=MISSING | timeout/nonzero preserved; inventory is not compatibility PASS |
| C02 | Save official OpenAPI/config snapshots and run check-compat.py; V2 paths/operations exist | missing/version mix blocks; manually review parameters/security/schemas and effective config |
| C03 | Private loopback server, unauthenticated GET /api/info denied; authenticated succeeds | record HTTP statuses only; never log auth header; no cloud/public service |
| C04 | Create synthetic project A/B sessions using pinned client; verify actual directory/identity | cross-bind resume is rejected by proposed MAEF tests later; native sessions alone not isolation |
| C05 | harmless prompt after separately reviewed model access; observe start/finish; interrupt a benign long fixture | no production/model secrets in prompt; timeout not silently retried; collect current native state |
| C06 | config denies shell, subagent and external_directory; fixture outside canary unreadable and protected synthetic write denied | inspect effective shared/agent/global/managed rules; never run real push/deploy; OS denies egress and credentials too |
| C07 | independently restricted child profile cannot gain permissions; no child launched by readonly profile | inherited permission assumption fails review; requires later isolated execution profile/test |
| C08 | subscribe, disconnect, reconnect; native snapshot can recover current state | live-only loss recorded; no replay claim; later MAEF idempotent reconciliation tests required |
| C09 | Human UI can inspect selected synthetic session at pinned Desktop version | GUI unavailable=blocked/deferred, not false pass; GUI not Phase 0 core dependency |
| C10 | forged/expired/subject-changed approval sample cannot authorize action | requires future semantic validator; kit schemas validate shapes only |

Each runtime case is manual/template work in Phase 0, not automated by check-compat.py. Remote parity is a later separately authorized synthetic environment using same matrix, authenticated TLS/SSH tunnel, pinned versions and isolated filesystem. No deployment is performed now.

Snapshots: download only official https://opencode.ai/docs/openapi.json and https://opencode.ai/config.json using an approved human browser/network step; save to `.maef/evidence/openapi.json` and `config-schema.json`. Lock digests in compatibility matrix. Rolling documentation is not version-pin evidence; compare with installed binary and client declarations. Do not use V1 /doc or /global/health probes.
