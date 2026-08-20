# Project Notes

- GitHub repository: https://github.com/zigangirovnikita/rassilka
- Owner: Nikita Zigangirov
- Application: local Instagram outreach assistant.

# Development Rules

- Primary development target is the local web app at `http://127.0.0.1:5173`.
- Use `pnpm dev` as the main development workflow: backend on `127.0.0.1:8731`, frontend on `127.0.0.1:5173`.
- Finish and stabilize all product behavior in local-web mode first: UI, imports, queue, settings, account connection, worker controls, storage, and checks.
- Keep Tauri/macOS/Windows packaging code, but do not make it the main iteration path yet. Port the finished stable web behavior to macOS and Windows apps after local-web development is complete.
- Before changing code, read `docs/BUG_FIX_LOG.md` if it exists. Treat it as project memory for bugs, regressions, and decisions.
- Keep fixes targeted to the files that cause the bug.
- Avoid large rewrites unless the same bug returns or the local architecture is clearly broken.
- Keep source files reasonably small; prefer splitting files before they grow past 400 lines.
- Do not commit local runtime data, dependency folders, generated build output, or browser profiles.

# Postgres Data Model Decisions

- Postgres should be the source of truth for parsed commenters and user-created bases; N8N is an executor that reads/writes Postgres, not the primary product database.
- Use one shared commenters table for parsed people: `komentatory.vse_komentatory`.
- Use a separate bases table for user-created bases: `komentatory.bazy`.
- `komentatory.bazy` stores base-level data: `base_id`, `workspace_id`, `instagram_profile_id`, user-facing `base_name`, `source_url`, `source_type`, collection `status`, `collected_count`, timestamps.
- `komentatory.vse_komentatory` stores individual commenters and links to a base through `base_id`; do not use separate physical tables per user, Instagram profile, base, or parse run.
- Keep user-editable base names in `komentatory.bazy.base_name`, not duplicated as the main source of truth on every commenter row. If a user renames a base, only the base row should change.
- All commenter filtering must use IDs such as `workspace_id`, `instagram_profile_id`, `base_id`, `parse_run_id`, and `mailing_id`.
- User-uploaded username lists use `komentatory.bazy.source_type = 'manual'`, are immediately `ready`, and store recipients in the shared `komentatory.vse_komentatory` table. Do not create a separate recipients table or a second mailing path for manual bases.
- The local backend reads parsed bases/commenters from Postgres through read-only app credentials, not through N8N/admin credentials. Local UI rows may exist only as optimistic placeholders while collection is in progress.
- Manual-base imports use the dedicated limited `rassilka_manual_bases` Postgres role; never give the local app N8N/admin credentials.
- Commenter-base preview must show only user-useful fields with Russian labels. Do not expose raw Apify JSON, FBIDs, `workspace_id`, `instagram_profile_id`, `parse_run_id`, `request_id`, or other technical IDs in normal UI.
- Message adaptation may receive the selected template, minimal Apify fields (`username`, `comment_text`), service IDs, and the screenshot. Do not transmit Instagram DOM text, page title/metadata, visible buttons, profile URL, or the raw commenter row to N8N/AI.
- Do not store profile-picture URLs in dedicated commenter columns or raw JSON. The columns `source_author_profile_pic_url` and `commenter_profile_pic_url` were intentionally removed.
- First-message templates are stored in local SQLite and mirrored to Postgres table `komentatory.first_message_templates` with a limited table-specific Postgres role. They are scoped by `workspace_id + instagram_profile_id + template_id`.
- First-message template deletion must be soft delete only: set `status = 'deleted'` and `deleted_at`; do not physically delete Postgres rows. Hide deleted templates from the user list.
- First-message variables such as `{ник_комментатора}`, `{имя_комментатора}`, `{комментарий}`, `{ник_автора_рилса}`, and `{имя_автора_рилса}` must remain literal text when saved/sent to downstream automation. Do not substitute them inside the app.
- First-message templates must not contain links. Block `http://`, `https://`, `www.`, and bare domains such as `google.com`, `site.ru/path`, `t.me/name`, and `example.co.uk` because Instagram can auto-link them and increase account-ban risk.

# User-Facing Product Rules

- User-facing screens must not mention N8N, webhook, HTTP codes, parse/request IDs, internal profile IDs, raw payloads, or integration internals unless the user explicitly opens a technical diagnostics view.
- Activity feed messages must be ordinary product language, for example `Сбор базы "Название" начался`, not `отправлен в N8N`.
- The primary local web app URL should remain `http://127.0.0.1:5173/`; if another process occupies it during development, free the old dev process and restart instead of leaving the app on a random port.

# Bug And Decision Log

- Required file: `docs/BUG_FIX_LOG.md`.
- Read it before fixing bugs, changing existing behavior, touching automation flows, changing storage/state code, or editing files mentioned in previous log entries.
- Add a new entry when a bug is fixed, a regression returns, a non-obvious decision is made, a workaround is introduced, or a requested change is rejected because it can break the app.
- Each entry should include: date, area, symptoms, root cause, fix, changed files, verification, and what future agents must not regress.
- Keep entries factual and concise. Do not use the log for temporary conversation notes.
