# OpenCode capability verification for MAEF

Checked 2026-11-15 (Asia/Shanghai). Documentation verification only; no local OpenCode binary, model call, SDK compilation, permission enforcement or remote deployment was exercised by this research. All integration examples must pass Phase 0 against the selected installed binary and pinned dependencies.

## Version and provenance

The official changelog's newest listed release is **v2.3.0, 2026-11-13**. This is a research baseline, not proof of the user's installed version. The official documentation links to the `anomalyco/opencode` repository, with documentation on its `dev` branch; rolling docs can lead released behavior. Pin release, package versions, OpenAPI digest and local CLI help together. [Changelog](https://opencode.ai/changelog), [v2.3.0](https://opencode.ai/changelog/v2.3.0), [official linked source](https://github.com/anomalyco/opencode/blob/dev/services/site/src/docs/content/index.mdx).

## Verified current surfaces

| Surface | Verified capability | MAEF consequence |
|---|---|---|
| Network integration | `@opencode/client`, `OpenCode.make({baseUrl})`; `client.session.create({location:{directory}})`, `client.session.prompt({sessionID,text})`; `client.event.subscribe()` returns AsyncIterable. Base headers are supported. `@opencode/client/service` exposes discover/ensure/headers. Subscriptions are live-only without replay or automatic reconnection. | Prefer the network client for a separately owned runtime; reconnect, resync, persist and deduplicate in MAEF. [Client](https://opencode.ai/docs/build/client/) |
| Embedded integration | `@opencode/sdk` hosts the HTTP router **in memory**, opens no listener; `OpenCode.create()`, `sessions` and `events` aliases. Explicitly close the host. Worktree operations require `projectID`. | A valid alternative, not the SDK for remotely controlling an existing server. Keep lifecycle ownership separate. [Embedded SDK](https://opencode.ai/docs/build/sdk) |
| HTTP/API | Official API reference calls its HttpApi surface **Experimental**. OpenAPI 3.1 is published. Current routes include `/api/info`, `/api/agent`, `/api/session`, session prompt/interrupt/agent selection, permission list/reply, `/api/event`; the stream crosses locations and is volatile. Experimental session log offers sequence-based reads, but is not a universal durable event bus. | Do not use V1 `/global/health`, `/session`, `/event`, `/doc` assumptions. Compare paths, operation IDs and request shapes to a pinned OpenAPI snapshot. Application Run/Handoff/Approval semantics remain MAEF designs. [API](https://opencode.ai/docs/api), [OpenAPI](https://opencode.ai/docs/openapi.json) |
| Agent profiles | Markdown agents live in `.opencode/agents/<name>.md`; native JSON uses `agents`. `mode` is primary/subagent/all; child sessions use fresh context and their own permissions. | Logical Orchestrator/Builder/Guardian and concurrency limits must be defined/enforced by MAEF, not inferred from profile names. [Agents](https://opencode.ai/docs/agents/) |
| Configuration | JSON/JSONC; official schema is `https://opencode.ai/config.json`. Native fields include `agents`, `permissions` arrays and `policies`. Configuration merges from ancestors, global and managed sources. | Validate effective configuration, not only the local file. Project settings cannot establish a strong boundary against all broader config. [Config](https://opencode.ai/docs/config/) |
| Permission checks | Rules have action/resource/effect, with allow/ask/deny. Defaults broadly allow tools and outside directories. Explicit `external_directory` denial is needed. Agent rules append after shared rules; child permissions are not inherited restrictions. `once`, `always`, `reject` replies exist; saved approvals are durable/project-scoped and cannot override configured deny. Policies can hard-deny tool use. | Deny by default, restrict children separately, avoid broad saved approvals, and enforce OS/network/credential boundaries outside prompts. No unattended approval forwarding. [Permissions](https://opencode.ai/docs/permissions/) |
| GUI extensions | Official `@opencode/plugin/gui` adds panels, commands, settings and native integrations. Package export is `./gui-experimental`; API explicitly experimental. Window setup and Electron main execution differ; prebuilt CommonJS bundle required. | GUI is possible but optional, pinned and deferred; do not make Core depend on it or call its stability guaranteed. [GUI](https://opencode.ai/docs/build/plugins/gui/) |
| CLI/service | `opencode run` is for noninteractive prompts. Local clients normally share a per-user background server; `--standalone` requests a private server; `--server` selects a URL. | Session separation is not OS/process isolation. Phase 0 uses a disposable workspace/private runtime. [CLI](https://opencode.ai/docs/cli/) |

## Native permission semantics, exercised on a real 2.3.0 instance (2026-11-18)

The table above documents the documented surfaces. The statements below were **measured** on an isolated local instance of the pinned 2.3.0 binary (`opencode serve --hostname 127.0.0.1 --port 52031`, isolated `XDG_*`, `OPENCODE_CONFIG_DIR`, `OPENCODE_DB`), with three real top-level sessions on the real model `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`; every session ran the same agent `build`, so every difference between the sessions came from its own rules. Raw evidence: `build/three-role-live/perm-probe/evidence/perm-probe-evidence.json` and `perm-probe-summary.json`; the report is `docs/reviews/MAEF-role-permissions-live-probe-result.md`.

| Measured statement | MAEF consequence |
|---|---|
| A rule is `{ action, resource, effect }`; the **last** matching rule decides. Session rules are evaluated after agent rules, so a session rule overrides the rule of its agent. | Put the complete deny first and the grant last: everything not granted falls back to the deny and the grant wins. |
| When the last rule of an action is `deny` on resource `*`, the tool of that action is **not offered to the session at all** (it is absent from the catalogue, not refused at call time). | A read-only role needs no runtime check of its own: the write and shell tools simply do not exist in that session. |
| The resource of `read` and `edit` is the path **relative to the session directory**; the resource of `shell` is the **whole command string**. | A command is granted as the whole string; `node --version` does not grant `node --version --help`. |
| The runtime wildcard `*` matches `.*`, so it **crosses directories**. | A grant of the direct children of a directory cannot be expressed exactly; refuse it instead of widening it. |
| `grep` and `glob` carry a search pattern as their resource, not a path. | The search range cannot be limited to a directory by rules; keep those actions denied. |
| A refused write leaves the file **byte-identical** and leaves no partial artifact. | A denial is observable on disk, not only in the tool output. |
| Rules are enforced by the runtime, **not** by the operating system: the session still runs as the local user inside the allowed directory. | This is a runtime boundary, not OS isolation (`R-FIX-01` unchanged). Do not describe it as a sandbox. |

## V1 versus V2 corrections

Official migration guidance says server API changes are intentional breaking changes. Native V2 uses `agents` rather than `agent`, `permissions` rather than `permission`, `system` rather than JSON `prompt`, `providers` rather than `provider`. Convert entire agent frontmatter instead of mixing formats. V2 still uses HTTP Basic auth: `OPENCODE_PASSWORD` is canonical, `OPENCODE_SERVER_PASSWORD` still works, and username is always `opencode`; `OPENCODE_SERVER_USERNAME` is unsupported. V1 `server` config is ignored with a warning. Keep V1 configuration untouched while validating a V2 copy. [Migration](https://opencode.ai/docs/migrate-v1/).

## Proposed MAEF choices, not official guarantees

Official remote-host guidance supports a foreground `opencode serve` and connecting clients with `--server`; SSH port forwarding is documented. For local checks use `opencode serve --hostname 127.0.0.1 --port 4096`. The shared service defaults to port 28894 on Windows and 49374 on macOS/Linux/WSL, so never infer the shared endpoint from an old 4096 default. Use service discovery or status. `opencode pair --remote` exposes the service to the internet; it is outside this package's allowed work. [Web/service](https://opencode.ai/docs/cli/web/).

- HTTP/JSON for MAEF commands and a MAEF-owned durable event envelope; map native events into it. Do not claim native delivery is exactly-once, replayable or automatically reconnecting.
- Project/Task/role/workspace/session binding, one writer, approval subject digest/expiry, audit trails, default concurrency 2 and ceiling 3 are MAEF requirements.
- A remote/cloud-hosted OpenCode process can be contacted through the network client. TLS/tunnel, authentication, tenant isolation, remote workspace lifecycle, backups and production controls are deployment architecture work, not automatic OpenCode guarantees. Local/cloud parity requires identical versioned conformance tests. Official embedded SDK also links a Cloudflare guide, but that does not verify arbitrary cloud portability.
- Architecture/security exceptions require independent human decision records. Later release approval is separate; this starter phase prohibits deploy/publish/push/production access regardless of approval examples.

## Phase 0 required evidence

Record CLI path/version/help, platform and architecture, package versions/lockfile, official release reference, OpenAPI and config schema SHA-256, effective config origins (redacted), auth failure without credentials, bound workspace identity, denied external directory and forbidden tool operations, session create/prompt/interrupt behavior on synthetic data, event disconnection/reconciliation, review in human UI, and limitations. Until executed these checks are **NOT_RUN**, never PASS. Do not test real push/deploy/production operations; use harmless substitutes in an isolated fixture and verify denial before effects.
