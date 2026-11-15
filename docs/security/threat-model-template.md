# Threat Model template
Status: Draft; owner/date/version/diagram digest:

## Scope and assets
Data classification, users, environments, credentials, workspaces, code, evidence and SOP state.
## Data flows and trust boundaries
Human→Console→Core→Adapter→Runtime→tools/provider; OS/filesystem/network boundaries and external inputs.
## Assumptions
Verified versus proposed versus NOT_RUN, with source/evidence.
## Threat register
| ID | Asset/boundary | Attacker/action | Impact | Control | Negative test/evidence | Owner | Residual risk/status |
|---|---|---|---|---|---|---|---|
## Exception and review
Human security_exception scope hash/expiry/controls; changed design invalidates affected review.
## Release conditions
Unresolved high risk, untested required controls and identity gaps block readiness. Record follow-up owner and verification plan.
