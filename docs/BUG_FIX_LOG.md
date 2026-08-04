# Bug Fix Log

This file records important bugs, regressions, architectural decisions, and fixes that future agents must not accidentally undo.

Before fixing bugs or changing behavior, read this file together with `AGENTS.md`.

## How To Use This Log

Add an entry when:

- a bug is fixed and the root cause is known;
- a regression returns after it was previously fixed;
- a workaround or non-obvious technical decision is introduced;
- a user-facing behavior is intentionally preserved despite looking unusual;
- changing one part of the app could break another flow;
- a fix is rejected because it would destabilize the app.

Do not add an entry for:

- tiny visual edits with no behavioral risk;
- dependency bumps that do not change app behavior;
- routine formatting;
- temporary notes that belong only in the current conversation.

## Entry Template

```md
## YYYY-MM-DD - Short Title

- Area: frontend/backend/automation/tauri/storage/build/docs
- Symptoms: What the user saw.
- Root cause: Why it happened.
- Fix: What changed.
- Files changed: `path/to/file`, `path/to/other-file`
- Verification: What was tested.
- Do not regress: What future agents must avoid doing.
```

## 2026-08-04 - Project Repository Initialized

- Area: docs/build
- Symptoms: The project existed locally but was not connected to GitHub.
- Root cause: The local app folder had not been initialized as a git repository.
- Fix: Initialized git, added remote `https://github.com/zigangirovnikita/rassilka.git`, committed the current source, and pushed `main`.
- Files changed: `AGENTS.md`, `.gitignore`
- Verification: `pnpm check` passed; `git ls-remote --heads origin main` returned commit `9a8ec3b`.
- Do not regress: Do not commit local runtime data, dependency folders, generated build output, browser profiles, or SQLite files. Keep `node_modules/`, `.pnpm-store/`, `dist/`, `storage/*.sqlite*`, `profiles/`, and `src-tauri/target/` ignored.
