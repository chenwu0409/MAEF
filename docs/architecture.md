# Proposed architecture

Framework owns adapter-neutral contracts, run lifecycle, policy, evidence and scheduling. Project Instance owns manifest/context index and references one SOP ledger. Runtime owns native sessions/tools; adapter translates native IDs and events. Console consumes MAEF read models and never writes the SOP ledger directly.

Proposed boundaries: Core→Adapter command interface; Adapter→OpenCode network client; Core→SOP controlled CLI via argv; Console→MAEF HTTP/JSON and MAEF-owned durable stream later. Native plugin RPC/GUI IPC remain optional integration surfaces, never a substitute for project authorization.

Builder edits only contracted paths; Guardian independently reviews preparation artifacts and future code; Orchestrator serializes task transitions and scheduling. Current single executor may perform roles sequentially but may not claim an independent human security approval or an independent second-agent review.

Future packages, not created here: packages/core, adapters/opencode, adapters/sop, console-api, console-ui. First authorized vertical slice should validate a synthetic project/task→contract→run→handoff→evidence while preserving SOP state ownership. Benchmarks precede concurrency expansion.
