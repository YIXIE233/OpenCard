# Agent dispatch ledger (confirmed excerpts)

This ledger only lists dispatches/phases identifiable from the supplied session handoff and repository branch metadata. It is not an exhaustive transcript of all child-agent launches. The complete source thread is `359c5358-f56d-4062-b9e0-6f8c4e143874`.

## Main staged implementation

| Phase | Scope / confirmed task | Outcome visible in handoff or Git |
|---|---|---|
| 6A1 | Shell/settings and project adaptation surface | Stage commits included shell/settings work; later branch `fix/6a1-shell-settings` at `e407da1`. Source-parity recording exists. |
| 6A2 | Designer/grid/runtime behavior | Branch `fix/6a2-designer-grid-rt` at `68fe4d1`; merged into main. Includes grid controls and focus corrections. |
| 6A3 | Host editors and native services | Branch `fix/6a3-host-editors` at `e246ffd`; merged into main. Includes native host/editor behavior. |
| 6B parity | Linux/macOS parity evidence | `ci/parity-macos-linux` at `2b1ceb0`, with Linux evidence/report under `artifacts/parity/`; macOS/Linux checks have explicitly scoped coverage. |
| Current adaptation continuation | Project preparation hook | `a894860`; the optional hook is inserted before closing the currently active project. End-to-end adaptation remains outstanding. |

## Confirmed implementation stages from commit history

The history includes, among others: native service and persistence work; shell chrome, settings and localization; designer/grid/editor interactions; PDF/image/font/media paths; project tree and explorer journeys; screenshot/parity harnesses; Linux GTK/X11 validation; and failure recovery around project activation and creation. See `HISTORY_GIT.tsv` for the full locally available Git graph rather than treating this topical summary as a substitute.

## Confirmed coordination details

- The user asked to use only Astra and Ember after an earlier provider-credit interruption; the provider must not be silently changed.
- Parallel work was organized into 6A1/6A2/6A3 tracks, then a 6B parity/evidence phase.
- Integration used ordered cherry-picks/merges and incremental commits; cross-track interface questions were resolved in the session (for example, shell page slots, editor font/line-height settings, and Cairo renderer capability reporting).
- Some independently launched evidence/fix tasks are visible only as task-completion references in the supplied context, without their original dispatch prompts or exact launch points. They are intentionally not reverse-engineered from commit messages.

## Archive completion checklist

- [ ] Import the full conversation/activity export from the source T3 thread.
- [ ] Index each child-agent dispatch with launch phase, exact prompt, result, commit(s), and whether merged.
- [ ] Preserve tool outputs that support test/OS claims, while redacting secrets and credentials.
- [ ] Reconcile this ledger against the exported thread and remove this caveat only when every dispatch has a source item.
