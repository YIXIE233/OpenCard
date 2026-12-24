# OpenCard NSH — author handoff

Date: 2026-12-25  
Repository: <https://github.com/YIXIE233/opencard-nsh>  
History branch: `handoff/author-transfer-history`

## What this repository is

This is the native Rust + NSH reimplementation effort for OpenCard. The explicit product requirement is to preserve the original application's authored interaction design: page transitions, motion, button behavior, interaction paths, and UX semantics. Native architecture and removal of the original WebView were accepted; fidelity loss in those authored behaviors was not. Pixel-perfect matching is a useful visual gate, while interaction and journey parity are required even where a pixel metric cannot describe them.

The work moved from implementation toward a source-driven parity effort. The repository contains the original source under `main/`, the NSH implementation under `opencard-nsh/`, parity artifacts/reports, architecture and UX contracts, and the integrated commit history. This handoff does not claim the product is complete.

## Current state

- GitHub repository was renamed from `YIXIE233/OpenCard` to `YIXIE233/opencard-nsh`; it remains public and `main` is pushed.
- `main` is at `a894860` (`Add project preparation hook before switching`) and was clean at the start of preparing this handoff.
- This branch adds handoff records and a Git history ledger. The product change in `a894860` adds an optional `ShellBridge.prepareProject(path)` port. `activate()` calls it after dirty review and before closing the active project; a failed preparation aborts the switch.
- The project adaptation journey is **not implemented end to end**. The original behavior contract is in `docs/ARCHITECTURE_REVIEW_AND_UIUX_LOCK_20261224.md` §8. Missing work includes migration orchestration and file transforms, snapshot/recovery, native bridge wiring, settings entry, and complete behavior/native verification.
- The main branch has existing source-parity implementation through Wave 6B. The macOS/Linux runner report and Linux parity evidence are recorded in `artifacts/parity/` and related docs. These are scoped evidence, not proof of full-app, all-platform parity.
- A prior Windows full Rust workspace rerun was blocked by disk pressure (about 128 MB free on D: and a 27 GB `target` tree at that time). Do not interpret earlier partial test passes as the final all-gates result. No build artifacts were removed for this handoff.

## Why the direction changed

The first implementation strategy treated parity too much as a collection of screens and selected feature behaviors. The author-built application is a connected sequence of carefully tuned journeys, so reproducing isolated components while missing transitions, motion, ordering, and interaction context produces a usable derivative but not a faithful replica. The corrective direction is to use the original source and observed journeys as the behavioral authority, retain accepted native architecture, and fix parity gaps in complete user journeys with explicit evidence.

The author has already seen the current half-finished product and described it as interesting, while pointing out that the implementation did not follow the requested 1:1 replication closely enough, including UI/UX. That feedback is the reason for the source-driven correction above; it is not an acceptance of current parity.

## Historical record included here

- `HISTORY_GIT.tsv` contains the current Git commit graph in chronological metadata form, including integrated commits and visible branch commits. It preserves the development record present in Git.
- `AGENT_DISPATCH_LEDGER.md` records the subagent stages that can be confirmed from the available session handoff and repository branches.
- The original conversation has T3 thread id `359c5358-f56d-4062-b9e0-6f8c4e143874`; the early linked Gemini share was `https://share.gemini.google/x1fZvS465VGB`.

**Conversation transcript completeness caveat:** this branch does not contain a verbatim export of every message/tool event from the initial Antigravity/Gemini discussion through this handoff. The current environment exposed selected handoff excerpts and the Git repository, but not a transcript export/read tool for the omitted T3 activity items. Therefore this dossier preserves known decisions, stage summaries, and the full Git history available locally, and identifies the source thread for recovering the omitted transcript. It does not fabricate omitted events or claim that every subagent dispatch is individually reconstructed. To finish the requested complete archival record, export the full T3 thread (including the omitted activity/tool-call items) into `docs/history/`, then reconcile it with the ledger before declaring the archive complete.

## Next work for the author

1. Review `docs/ARCHITECTURE_REVIEW_AND_UIUX_LOCK_20261224.md`, especially the architecture decision and §8 journey contract.
2. Treat the original source in `main/opencard-app/` as the authority for behavior. Keep the Rust/NSH architectural decisions unless a concrete source-level mismatch proves they prevent parity.
3. Complete Welcome → open project adaptation: inspect before dirty review; cancel leaves target untouched; accepted adaptation snapshots before mutation; refusal still opens; migration failure restores and blocks activation; manual settings adaptation reuses the same orchestration.
4. Verify each full journey against the original and report exact platform/test scope. Keep visual, interaction, and backend evidence distinct.
5. First close the transcript archive gap above; then invite the author to the GitHub repository as a collaborator.

## Sharing and access

The repository is public, so the author can already read and clone it. A GitHub collaborator invitation that grants write access requires the author's exact GitHub login. Do not guess it. Once known, invite that account with the minimum role the author needs.
