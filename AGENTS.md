# Project Notes

- GitHub repository: https://github.com/zigangirovnikita/rassilka
- Owner: Nikita Zigangirov
- Application: local Instagram outreach assistant.

# Development Rules

- Before changing code, read `docs/BUG_FIX_LOG.md` if it exists. Treat it as project memory for bugs, regressions, and decisions.
- Keep fixes targeted to the files that cause the bug.
- Avoid large rewrites unless the same bug returns or the local architecture is clearly broken.
- Keep source files reasonably small; prefer splitting files before they grow past 400 lines.
- Do not commit local runtime data, dependency folders, generated build output, or browser profiles.

# Bug And Decision Log

- Required file: `docs/BUG_FIX_LOG.md`.
- Read it before fixing bugs, changing existing behavior, touching automation flows, changing storage/state code, or editing files mentioned in previous log entries.
- Add a new entry when a bug is fixed, a regression returns, a non-obvious decision is made, a workaround is introduced, or a requested change is rejected because it can break the app.
- Each entry should include: date, area, symptoms, root cause, fix, changed files, verification, and what future agents must not regress.
- Keep entries factual and concise. Do not use the log for temporary conversation notes.
