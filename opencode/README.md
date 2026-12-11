# OpenCode V2 examples — review before activation
These files are inactive examples; no root opencode.json or .opencode directory is activated. Current official V2 docs use agents/permissions and last-match permission rules. Native action is shell, not V1 bash; subagent, not task. Denying * denies both along with edits, network tools and plugins/tools not explicitly allowed. Restrict all child profiles independently; these examples do not permit delegation. Read patterns are broad inside the OS-approved root, and external_directory is explicitly denied. Review effective merged global/ancestor/managed/profile config before relying on local rules. Use OS and network restrictions too.

After Phase 0 version/config review, a human may copy the JSON into opencode.json in a disposable extracted-kit copy (not an existing repo). Markdown agent alternative lives in `.opencode/agents/maef-guardian.md`; choose JSON or Markdown rather than defining a conflicting duplicate. Validate against the saved official config schema with `python scripts/validate-config.py --schema .maef/evidence/config-schema.json --config opencode/opencode.v2.readonly.example.json`. Resolve external schema refs offline or report blocked; do not silently skip validation.

Profiles deliberately cannot write, run tests, invoke shell or launch children. Humans run preparation scripts from README; wider future builder permissions require a scoped reviewed configuration and boundary tests. Do not install sample package dependencies implicitly. client.example.ts is an integration reference, not MAEF code or a proven local SDK build. Compile in a separate compatibility fixture after selecting exact client version; preserve lockfile and compiler output as evidence.

In an isolated workspace, a human may start a local test runtime after reviewing config:
```powershell
opencode serve --hostname 127.0.0.1 --port 4096
```
Set OPENCODE_PASSWORD through a protected session/secret mechanism, never in repository files or logs. Basic username is opencode. A private foreground server on explicit 4096 differs from platform-specific shared service ports. Do not expose 0.0.0.0. Authenticate/tunnel remote later only after separate authorization.

When ready, launch `opencode` interactively in the isolated copy, choose the installed/validated read-only maef-orchestrator profile, and provide START_PROMPT.md. Do not assume old CLI --agent flags or model IDs; inspect that binary's `opencode --help` and `opencode run --help` first. No unattended permission answers.
