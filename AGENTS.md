# Agent Skills



## Related Projects

- Sibling project "Agent Resources Ninja" (public): https://github.com/aktsmm/vscode-agent-resources-ninja
- Shares implementation structure such as `src/githubAuth.ts`, `*.githubToken` settings, and post-install TreeView reveal, so fixes in one repo are often portable to the other.
- Example: porting Skills Ninja v0.9.30 secure GitHub auth / install-flow hardening → https://github.com/aktsmm/vscode-agent-resources-ninja/issues/1
- Cross-extension contracts; change them together with Resources Ninja:
  - Shared `sources.json` merge: keep unknown entries, delete only IDs the user explicitly removed, never write back an ID that was seen before and has since left the file (unless the user adds it again). Each extension stores its seen/removed IDs in its own storage.
  - `uninstallConfirmation` (`auto` / `always` / `never`): same behaviour, and same ja/en setting descriptions, dialog and button strings apart from "skill" vs "resource".

## Code Guardrails

- Before changing the extension (code, manifest, release), read `.github/skills/vscode-extension-guide/SKILL.md` (not tracked in git; skip if absent).
- Unsaved-edit checks use `isOpenedInside` (`src/pathSafety.ts`): a document opened through a junction or short path fails a string comparison, and stops resolving once the folder is moved, so record matching documents before the move.

<!-- agent-ninja-START -->
## Agent Resources

### Skills

> **IMPORTANT**: Prefer skill-led reasoning over pre-training-led reasoning.
> See [Skills](.github/skills/README.md) before working on tasks covered by these skills.

<!-- agent-ninja-END -->
