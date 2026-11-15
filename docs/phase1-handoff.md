# Phase 1 handoff draft
Status: Preparation artifacts produced; integration/security execution NOT_RUN; implementation not authorized.

Receiver reads README/AGENTS, verifies SHA256SUMS and reruns validate-kit plus affected inventory/compatibility checks. All .sop tasks remain seed planned/pending. No claims of SOP guard, verify, check L4 or checkpoints have been made.

Blocking decisions: obtain uploaded original/branch text bytes or explicit repository substitution (human-source-owner); execute isolated OpenCode compatibility/auth/permission cases (human-environment-owner); review/accept architecture decisions and security boundaries (human-architecture-owner/human-security-owner); authorize future writes in a clean target (project owner). Next actions are in tasks and acceptance checklist.

Next proposed implementation slice, after approval: adapter-neutral manifest/contract loading with realpath/project binding checks, synthetic run persistence, SOP controlled transition seam and fake runtime; normal and rejected-binding paths first. Detailed Phase 2 task cards/tests must be written before code. Do not start Core/Adapter/Console implementation from this handoff alone.

Recovery: re-extract this ZIP into a new folder; compare SHA256SUMS. No production data/state is included, no Git baseline exists in this package, no database migrations or remote resources need rollback. Preserve any later evidence separately before replacing an extracted copy.
