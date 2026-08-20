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

## 2026-08-06 - API Settings Added

- Area: frontend/backend/storage
- Symptoms: User needed a settings block for Meta/Instagram and Apify API keys before N8N/API integrations are connected.
- Root cause: Existing settings only covered the Chrome-profile Instagram connection and queue limits.
- Fix: Added local `integration_settings` and `webhook_events` tables, API routes for saving/checking integration settings, Meta webhook verification endpoint, and a dedicated frontend settings panel.
- Files changed: `backend/storage.js`, `backend/services.js`, `backend/server.js`, `frontend/src/api.js`, `frontend/src/main.jsx`, `frontend/src/settings.jsx`, `frontend/src/ux.css`
- Verification: `pnpm check`; `pnpm build`; local backend smoke test for `/integrations`, `/integrations/check`, and `/webhooks/meta`.
- Do not regress: Keep Meta/Apify key storage separate from the existing Chrome-profile account flow until real Meta API sending and N8N/Apify collection are implemented.

## 2026-08-07 - Single Profile N8N Probe

- Area: frontend/backend/automation/storage
- Symptoms: User needed a safe one-profile test to send Instagram DOM data and a screenshot to N8N before building a full profile queue or Direct sending.
- Root cause: Existing app only had message queue sending and no isolated enrichment/probe flow.
- Fix: Added `profile_probe_runs`, a `Тест профиля` tab, `/profile-probe/run`, and a Playwright worker that opens one profile in the saved Chrome profile, collects visible page data, screenshots, posts to N8N, and stores compact logs without screenshot base64.
- Files changed: `automation/instagramWorker.js`, `automation/profileProbeWorker.js`, `backend/storage.js`, `backend/services.js`, `backend/server.js`, `frontend/src/api.js`, `frontend/src/main.jsx`, `frontend/src/profileProbe.jsx`, `frontend/src/ui.jsx`, `frontend/src/styles.css`, `frontend/src/ux.css`
- Verification: `pnpm check`; `pnpm build`; live probe for `nik.kontent` returned N8N HTTP 200 twice.
- Do not regress: Keep this probe read-only against Instagram; it must not click Direct, insert text, follow profiles, or send messages until the user explicitly approves that stage.

## 2026-08-11 - Desktop Workflow Layout

- Area: frontend
- Symptoms: User provided a five-screen layout reference for the web version and clarified that the screenshots describe element placement only, not the visual design.
- Root cause: Existing frontend used technical screens for queue/import/probe/history instead of the desired product workflow: main stats, base collection, first messages, mailing setup, and keys.
- Fix: Reworked the React shell and pages around the requested desktop workflow while retaining the original calm app styling. Kept existing dashboard/account/worker/settings data where available, and added local placeholder storage for bases, first-message templates, mailing draft selections, confirmed mailing queue entries, and home-page mailing status until N8N/backend endpoints are defined.
- Files changed: `frontend/src/main.jsx`, `frontend/src/ui.jsx`, `frontend/src/workspacePages.jsx`, `frontend/src/homeStatus.jsx`, `frontend/src/home.css`, `frontend/src/visual.css`, `frontend/src/mailing.css`
- Verification: `pnpm check`; `pnpm build`; Chrome smoke test and screenshots for all five tabs, menu collapse, mailing confirmation, and home mailing status at `http://127.0.0.1:5174/` against existing backend on `127.0.0.1:8731`.
- Do not regress: Do not copy the bright colors, large rounded blocks, or exact visual style from the user's layout screenshots. Treat those screenshots as placement references only. Do not treat local placeholder bases, first messages, or queued mailing entries as final backend storage. Do not add mobile-specific layout rules to the new workspace unless the user explicitly changes the desktop-app direction.

## 2026-08-11 - Workspace And Instagram Profile IDs

- Area: backend/frontend/storage/automation
- Symptoms: N8N integrations need to know which paying workspace and which Instagram profile each request belongs to, especially before multi-account support.
- Root cause: The app had only a single implicit account row (`accounts.id = 1`) and no stable installation/workspace identifier.
- Fix: Added `app_identity.workspace_id`, `accounts.instagram_profile_id`, migrations for existing SQLite data, dashboard identity output, compact frontend display of the Instagram profile ID, and N8N profile-probe payload metadata with both IDs.
- Files changed: `backend/storage.js`, `backend/services.js`, `backend/identity.js`, `backend/valueUtils.js`, `backend/server.js`, `automation/profileProbeWorker.js`, `frontend/src/ui.jsx`, `frontend/src/visual.css`
- Verification: `pnpm check`; `pnpm build`; restarted backend; `/dashboard` returned `workspaceId` and `instagramProfileId`.
- Do not regress: `workspace_id` identifies the app installation/paying workspace. `instagram_profile_id` identifies one Instagram profile inside that workspace. Do not use Instagram username alone as the durable key because usernames can change.

## 2026-08-11 - Local Instagram Profile Switcher

- Area: frontend/storage
- Symptoms: User needed one desktop app to manage several Instagram accounts, switch between them from the top account block, and keep each account's dashboard, bases, first messages, mailing draft, queue, and settings separate.
- Root cause: The visual workflow stored local placeholder data as one shared `visualWorkspace`, so switching Instagram accounts would have mixed unrelated account data.
- Fix: Introduced `visualLibrary` with `activeInstagramProfileId`, `instagramProfiles`, and `profileData`; moved page reads/writes through the active profile data; added the account dropdown and local add-account flow.
- Files changed: `frontend/src/main.jsx`, `frontend/src/profileLibrary.js`, `frontend/src/ui.jsx`, `frontend/src/account.css`
- Verification: `pnpm check`; `pnpm build`; browser smoke test added a second local Instagram profile, confirmed its bases table was empty, and switched back to the original backend profile.
- Do not regress: Keep all user-facing placeholder workflow data scoped by `instagram_profile_id`. Adding a local profile in the frontend is not the same as creating a real backend browser session; backend multi-session workers must be implemented separately before live Instagram automation runs in parallel per profile.

## 2026-08-11 - Backend Multi Instagram Profiles

- Area: backend/frontend/storage/automation
- Symptoms: The UI could switch Instagram profiles, but backend storage, worker state, campaigns, messages, events, and Chrome profile paths were still effectively single-account.
- Root cause: SQLite tables used `id = 1` singleton rows and the worker always used `profiles/user_instagram_1`.
- Fix: Added backend account creation, per-profile campaigns, messages, events, worker state, integration settings, Chrome profile dirs, and profile-scoped dashboard/worker/account API calls. The add-account flow now creates a real backend `instagram_profile_id` and opens a separate Chrome profile. Response metrics no longer fake conversion before N8N/Meta callbacks exist.
- Files changed: `backend/storage.js`, `backend/profileStore.js`, `backend/services.js`, `backend/server.js`, `backend/legacyState.js`, `automation/instagramWorker.js`, `automation/profileProbeWorker.js`, `frontend/src/api.js`, `frontend/src/main.jsx`, `frontend/src/profileLibrary.js`, `frontend/src/workspacePages.jsx`, `scripts/check.mjs`
- Verification: `pnpm check`; `pnpm build`; restarted backend; `/dashboard` returned the migrated `@nik.zig` account with profile-scoped state and messages.
- Do not regress: Keep `workspace_id` as the paying workspace and `instagram_profile_id` as the durable account key. Do not send or query queue data without `instagram_profile_id`. Do not reintroduce fake reply/conversion stats before N8N or Meta callbacks provide real reply data.

## 2026-08-13 - Commenter Base N8N Launch

- Area: frontend/backend
- Symptoms: The base collection screen accepted a Reels URL and local base name, but did not let the user choose how many commenters to collect or send the collection request to N8N.
- Root cause: Base collection was still placeholder-only local frontend state from the workspace layout stage.
- Fix: Added a commenter count field, a `/bases/commenters` backend route, and N8N POST forwarding with `workspace_id`, `instagram_profile_id`, `base_id`, `base_name`, `source_url`, `source_type`, and `commenters_limit`.
- Files changed: `backend/services.js`, `backend/server.js`, `frontend/src/api.js`, `frontend/src/main.jsx`, `frontend/src/workspacePages.jsx`, `frontend/src/visual.css`
- Verification: `pnpm check`; `pnpm build`.
- Do not regress: Keep N8N calls behind the local backend instead of posting directly from the browser, and keep the durable IDs in the payload so Postgres rows can later be queried by workspace, Instagram profile, and base.

## 2026-08-13 - Commenter Base Validation Feedback

- Area: frontend/backend
- Symptoms: Clicking `Запустить` could look like nothing happened when required fields were empty or the Reels URL was entered in the wrong field.
- Root cause: The base form validated with an early return and no visible user-facing message.
- Fix: Added inline validation errors, field-error clearing on edits, a pre-send confirmation modal, swapped-field detection, and stricter Reels URL validation before posting to N8N.
- Files changed: `frontend/src/workspacePages.jsx`, `backend/services.js`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`.
- Do not regress: Never silently ignore invalid collection input. Show a clear message before blocking webhook submission.

## 2026-08-13 - Commenter Base ID Contract

- Area: frontend/backend
- Symptoms: Submitting a commenter base could fail with `Не указан ID базы` even though the UI created a local base object.
- Root cause: Frontend base objects used `id`, while the backend webhook service only accepted `baseId`/`base_id`.
- Fix: Frontend now sends `baseId` explicitly, and backend accepts `id` as a compatible fallback before building the N8N payload.
- Files changed: `frontend/src/main.jsx`, `backend/services.js`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`; local `/bases/commenters` request with `id` and no `baseId` no longer returns an ID error.
- Do not regress: Keep frontend and backend field names aligned for durable IDs; when local entities use `id`, translate them before integration calls or accept both names at the boundary.

## 2026-08-13 - Commenter Base Run Identifiers

- Area: backend/frontend/integration
- Symptoms: N8N could create base/commenter rows, but repeated collection attempts for the same base needed a distinct run identifier for reliable matching and audit.
- Root cause: The webhook payload only identified the durable base and did not include a per-request or per-parse-run identifier.
- Fix: Added backend-generated `parse_run_id`, `request_id`, and `app_source` to the N8N payload; saved returned run/request IDs on the local base entry after successful submission.
- Files changed: `backend/services.js`, `frontend/src/main.jsx`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`.
- Do not regress: Keep `base_id` as the durable base key and `parse_run_id` as the per-collection-run key. N8N should write both into Postgres commenter rows.

## 2026-08-13 - Postgres Access Roles For App And N8N

- Area: server/storage/integration
- Symptoms: The app needed read access to parsed bases, and N8N needed write access to store parsed commenters in Postgres without using an unknown or unsafe `postgres` admin password.
- Root cause: The real data schema lives in the server's system PostgreSQL 17 database `my_data`, not in the Docker `n8n-postgres-1` database. Existing Postgres roles were only `postgres` and later-created app roles; the user's pgAdmin/email login was not a Postgres role.
- Fix: Created `rassilka_app_reader` with read-only access to `komentatory.bazy` and `komentatory.vse_komentatory`, stored credentials at `/root/rassilka_app_reader.env`; created `rassilka_n8n_admin` with broad non-superuser privileges inside `my_data` for N8N, stored credentials at `/root/rassilka_n8n_admin.env`.
- Files changed: server PostgreSQL roles only; no repo source files.
- Verification: `rassilka_app_reader` can `SELECT` both tables and gets `permission denied` on `INSERT`; `rassilka_n8n_admin` can connect from N8N network via `172.17.0.1`, create/use/drop its own test tables, use `vector(3)`, and read/write schemas `public` and `komentatory`.
- Do not regress: Do not put Postgres write credentials in the local app. The local app should use read-only access through its backend; N8N owns writes to Postgres. Do not replace these roles with the `postgres` superuser unless the user explicitly accepts server-wide risk.

## 2026-08-13 - N8N Commenter Collection Workflow Contract

- Area: n8n/postgres/integration
- Symptoms: The user needed a reliable N8N workflow that receives app webhook payloads, parses Instagram comments through Apify, writes bases and commenters to Postgres, and reports success/failure back to the app.
- Root cause: Early workflow versions mixed caption/comment branches, sent caption rows into commenter inserts, updated status many times, did not include source-author fields, and had ambiguous error handling for Apify failures.
- Fix: Settled on this workflow shape: `Webhook -> Запись в БАЗУ(status=collecting) -> Парсим комментаторов(Apify, retry/onError=continueErrorOutput) -> success: Code joins caption source data into comment items -> Запись во ВСЕ КОМЕНТАРИИ -> Limit(1) -> Обновление статуса парсинга(status=ready,collected_count) -> Respond 200`; error output goes to `Ошибка парсинга(status=failed) -> Respond 500`.
- Files changed: N8N workflow only; no repo source files.
- Verification: A successful N8N execution wrote rows into `komentatory.bazy` and `komentatory.vse_komentatory`; Apify/DNS failure path updated a test base to `failed`.
- Do not regress: `caption` items are source metadata, not commenters. Only `content_type='comment'` items should insert into `komentatory.vse_komentatory`. Keep `base_id`, `workspace_id`, `instagram_profile_id`, and `parse_run_id` in every commenter row.

## 2026-08-13 - Server DNS Broke Apify Resolution

- Area: server/n8n/network
- Symptoms: Apify HTTP node failed even after retry with `getaddrinfo EAI_AGAIN api.apify.com`; app showed `N8N webhook вернул HTTP 500`.
- Root cause: The server resolver `/etc/resolv.conf` used `nameserver 198.18.18.18`, which stopped resolving `api.apify.com`. Public DNS resolvers `1.1.1.1` and `8.8.8.8` resolved Apify correctly. Adding service-level DNS to N8N exposed a second compose issue: the internal N8N Postgres service had a stale host port mapping `127.0.0.1:5432:5432` that conflicted with system PostgreSQL 17.
- Fix: Added DNS `1.1.1.1` and `8.8.8.8` for `n8n` and `n8n-worker` in `/opt/beget/n8n/docker-compose.override.yml`; removed the conflicting host port mapping for the internal `n8n-postgres-1` from `/opt/beget/n8n/docker-compose.yml`; restarted `postgres`, `n8n`, and `n8n-worker`.
- Files changed: server files `/opt/beget/n8n/docker-compose.override.yml`, `/opt/beget/n8n/docker-compose.yml`; no repo source files.
- Verification: `https://n8n.marketologii.ru` returned HTTP 200; inside `n8n-n8n-1`, `postgres`, `redis`, and `api.apify.com` all resolved; Apify resolved to `52.72.98.171` and `174.129.35.141`.
- Do not regress: Do not restore the internal N8N Postgres host port `127.0.0.1:5432:5432`; system PostgreSQL already owns port 5432. If changing DNS again, verify both external domains such as `api.apify.com` and internal Docker service names such as `postgres` and `redis`.

## 2026-08-13 - App Still Shows Local Base State

- Area: frontend/backend/storage
- Symptoms: After N8N successfully parses a base and updates Postgres, the app still shows the local row as `База собирается`, with placeholder author `@instagram` and local `collected` count.
- Root cause: The base collection UI still reads from frontend `localStorage`/`visualLibrary` placeholder state. The app does not yet read `komentatory.bazy` or `komentatory.vse_komentatory` from Postgres.
- Fix: Not implemented yet. Next work should add backend read-only Postgres queries using `/root/rassilka_app_reader.env` credentials, expose base/commenter endpoints filtered by `workspace_id` and `instagram_profile_id`, poll/refresh bases after launch, and update UI rows from Postgres status/count/source-author data.
- Files changed: none for this fix yet.
- Verification: Postgres showed N8N-created/updated rows while the browser UI remained stale.
- Do not regress: Do not treat local `visualLibrary.bases` as the final source of truth. Postgres must become the source of truth for parsed bases and commenters; local rows should only be optimistic placeholders while N8N is collecting.

## 2026-08-13 - Commenter Bases Read From Postgres

- Area: frontend/backend/storage
- Symptoms: New commenter bases stayed as local `collecting` rows after N8N had already updated `komentatory.bazy.status` and `collected_count`.
- Root cause: The app posted collection requests to N8N but had no read-only Postgres client or polling endpoint for `komentatory.bazy` and `komentatory.vse_komentatory`.
- Fix: Added a read-only Postgres module using `pg`, backend GET routes for bases and commenters filtered by `workspace_id + instagram_profile_id`, frontend polling/merge of Postgres rows over local optimistic rows, immediate modal close after launch, loading indicators for collecting author/count fields, failed status rendering, and the `Собрать всех`/`Ввести число` limit mode.
- Files changed: `backend/postgresBases.js`, `backend/server.js`, `frontend/src/api.js`, `frontend/src/main.jsx`, `frontend/src/profileLibrary.js`, `frontend/src/workspacePages.jsx`, `frontend/src/visual.css`, `package.json`, `pnpm-lock.yaml`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`.
- Do not regress: Keep the app reader as read-only; do not put broad N8N/admin Postgres credentials in the app. Keep Postgres rows authoritative over same-ID local bases, and keep local bases only as optimistic placeholders until Postgres returns them.

## 2026-08-13 - Commenter Base Preview Table

- Area: frontend/backend/storage
- Symptoms: Clicking the eye on a collected base only showed a small placeholder-like preview with too few fields and no user-friendly table layout.
- Root cause: The backend commenter endpoint returned only a compact first pass of fields, and the modal still used the old mini-table layout.
- Fix: Expanded the read-only commenter response with user-facing fields only: username, profile name/link, comment text/date/likes, private/verified flags, source author/reel, contact/send/reply/lead/payment statuses. Replaced the preview with a wide scrollable table, sticky Russian header labels, formatted dates, simple yes/no values, and human-readable status labels.
- Files changed: `backend/postgresBases.js`, `frontend/src/workspacePages.jsx`, `frontend/src/visual.css`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`; local API smoke test for `/bases/commenters/:baseId` returned the expanded compact commenter rows without raw technical JSON.
- Do not regress: Do not show technical IDs, workspace IDs, parse run IDs, FBIDs, or raw Apify JSON in the user table. Keep the table readable with a sticky header and Russian labels.

## 2026-08-13 - User-Friendly Activity Feed

- Area: frontend/backend
- Symptoms: The `Последние действия` feed showed technical implementation details such as `отправлен в N8N`, webhook wording, HTTP status text, and internal profile IDs were visible in the account block.
- Root cause: Backend event logs were written from integration-layer language, and the frontend rendered stored event messages verbatim.
- Fix: Reworded new backend events into user-facing phrases, added frontend normalization for older stored events, changed collection notices and service errors to non-technical text, and replaced visible internal account IDs with plain connection status.
- Files changed: `backend/services.js`, `frontend/src/main.jsx`, `frontend/src/ui.jsx`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`.
- Do not regress: User-facing UI must not mention N8N, webhook, HTTP codes, parse/request IDs, profile IDs, or other integration internals unless the user explicitly opens a technical diagnostics view.

## 2026-08-14 - First Message Templates Backend And Postgres

- Area: frontend/backend/storage
- Symptoms: The `Первое сообщение` tab stored templates only in frontend localStorage and lacked backend persistence, delete flow, statuses, validation, variable insertion, and a useful preview.
- Root cause: The tab was still a local placeholder from the visual workflow stage, not a product-backed template module.
- Fix: Added local SQLite `first_message_templates`, backend routes for listing/saving/soft-deleting templates, Postgres table `komentatory.first_message_templates`, and a limited Postgres role for this table. Rebuilt the frontend tab with status selection, insertable text variables, phone-style preview, delete confirmation, character counter, warnings after 400 characters, hard validation at 800 characters, red over-limit preview, link-count validation, and the existing sent-count column preserved.
- Files changed: `backend/storage.js`, `backend/firstMessages.js`, `backend/postgresFirstMessages.js`, `backend/server.js`, `frontend/src/api.js`, `frontend/src/main.jsx`, `frontend/src/firstMessages.jsx`, `frontend/src/workspacePages.jsx`, `frontend/src/visual.css`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`; local API smoke test saved a draft template, listed it, soft-deleted it, confirmed the user list hid it, and confirmed Postgres retained the row with `status='deleted'` and `deleted_at` set.
- Do not regress: Do not physically delete first-message templates from Postgres. Use `status='deleted'` and hide deleted templates from the user list. Variables such as `{ник_комментатора}` must remain literal text for downstream automation, not be substituted in the app.

## 2026-08-14 - First Message Link Ban

- Area: frontend/backend
- Symptoms: First-message validation allowed up to two links, but links in the first message create a high Instagram account-ban risk.
- Root cause: The validation treated links as a quantity limit instead of a hard safety rule.
- Fix: Changed frontend and backend validation to reject any link-like text (`http://`, `https://`, `www.`), disabled the save button while links are present, and showed a clear user warning about the ban risk.
- Files changed: `backend/firstMessages.js`, `frontend/src/firstMessages.jsx`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`; local API save with a link returned the ban-risk validation error.
- Do not regress: Never allow links in first-message templates unless the user explicitly accepts the account-safety risk and the product has a separate approved safety mode for it.

## 2026-08-14 - First Message Bare Domain Link Detection

- Area: frontend/backend
- Symptoms: The first-message link ban caught `https://example.com` and `www.example.com`, but would miss bare domains such as `google.com`, which Instagram still recognizes as links.
- Root cause: Link detection only checked URL prefixes and did not detect domain-shaped text without a protocol.
- Fix: Expanded frontend and backend link detection to block bare domains and paths such as `google.com`, `site.ru/path`, `t.me/name`, and `example.co.uk`.
- Files changed: `backend/firstMessages.js`, `frontend/src/firstMessages.jsx`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`; local API save with `google.com` returned the ban-risk validation error.
- Do not regress: Treat protocol-less domains as links in first-message templates, because Instagram can auto-link them and increase account risk.

## 2026-08-14 - Project Memory Updated After Base And First-Message Work

- Area: docs
- Symptoms: The implemented collection-base and first-message decisions were spread across several bug-log entries and could be missed by future sessions.
- Root cause: `AGENTS.md` did not yet summarize the current product rules for Postgres-backed bases, first-message templates, soft delete, literal variables, link blocking, and non-technical UI language.
- Fix: Added concise permanent rules to `AGENTS.md` and kept the detailed implementation history in this bug log.
- Files changed: `AGENTS.md`, `docs/BUG_FIX_LOG.md`
- Verification: Documentation-only change; no runtime test needed.
- Do not regress: Future agents must read both the concise rules in `AGENTS.md` and the detailed entries in this log before changing base collection, first-message templates, activity text, or Postgres storage.

## 2026-08-14 - Safe Mailing Dry-Run Foundation

- Area: frontend/backend/automation/storage
- Symptoms: The `Рассылка` tab only created a local decorative queue, while the older worker still contained code that could send prewritten messages through Instagram.
- Root cause: Base collection and first-message templates were product-backed, but mailing launch, recipient queue creation, profile checks, statuses, pause/stop/resume, and future N8N payload preparation were not implemented as backend state. The legacy worker still clicked Direct, filled text, and pressed Enter.
- Fix: Added persistent `mailings` and `mailing_recipients` tables, backend `/mailings` routes, recipient queue creation from Postgres commenters, `Только новые` filtering, safe dry-run profile inspection, prepared future N8N payload JSON, status counters, pause/stop/continue controls, and real mailing status rendering in the UI. Disabled the legacy direct-send worker path so `/worker/start` cannot send real Instagram messages.
- Files changed: `backend/storage.js`, `backend/postgresBases.js`, `backend/mailings.js`, `backend/server.js`, `automation/mailingDryRunWorker.js`, `automation/instagramWorker.js`, `frontend/src/api.js`, `frontend/src/main.jsx`, `frontend/src/workspacePages.jsx`, `frontend/src/mailing.css`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`; local dev server on `http://127.0.0.1:5173`; `/mailings?instagramProfileId=...` returned an empty list; `/worker/start` returned without sending and dashboard showed `Реальная отправка отключена. Используйте безопасный запуск рассылки`.
- Do not regress: Do not re-enable real message insertion/click/send until the user explicitly approves the N8N message-generation and sending stage. Safe mailing dry-run may open profiles, inspect DOM, and screenshot, but must not click Direct, fill text, or press Enter.

## 2026-08-14 - Current N8N Message Adapter Workflow Draft

- Area: n8n/integration/docs
- Symptoms: The current `skrin_i_opisanie_123` N8N workflow accepted a screenshot and called a vision model, but the AI Agent was still trying to return a structured JSON result instead of doing only message adaptation.
- Root cause: Responsibilities were mixed: the AI Agent was asked to produce app-facing JSON, while the final code node tried to parse that JSON and referenced a non-existing `Готовим финальный запрос` node.
- Fix: Added an importable corrected copy at `docs/n8n/skrin_i_opisanie_123_fixed_current.json`. The workflow keeps the user's existing node shape. `AI Agent` now receives the original message, commenter/person data, profile DOM data, and screenshot analysis, and returns only the adapted message text. `Формируем ответ приложению` validates the text for links/length and assembles the final JSON for `Respond to Webhook`.
- Files changed: `docs/n8n/skrin_i_opisanie_123_fixed_current.json`, `docs/BUG_FIX_LOG.md`
- Verification: Parsed the workflow JSON with Node; confirmed it has 9 nodes, 8 connections, no `pinData`, keeps webhook path `skrin_i_opisanie_123`, has no reference to `Готовим финальный запрос`, and `Respond to Webhook` returns `={{ $json }}`.
- Do not regress: Keep responsibilities separated: `AI Agent` returns only message text; the following code/set node assembles app-facing JSON. The workflow must not perform Instagram actions and must reject generated text containing links.

## 2026-08-14 - App Receives N8N Message Without Sending

- Area: frontend/backend/automation/storage/integration
- Symptoms: N8N could generate an adapted `message_text`, but the app did not persist that response or move a recipient to a prepared state before any real Instagram send.
- Root cause: The safe mailing worker only inspected profiles and prepared a future payload. It did not POST to the saved N8N workflow, store the generated text, or distinguish generated/ready state from actually sent state.
- Fix: The dry-run worker now sends screenshot/profile/comment/template payloads to `MESSAGE_ADAPTER_WEBHOOK_URL`, stores `generated_message_text`, `generation_status`, N8N response JSON, and Postgres sync status on `mailing_recipients`, and marks successful recipients as `ready_to_send`. Added a separate `postgresGeneratedMessages` writer module for a future limited Postgres role/table `komentatory.generated_messages`; it fails closed when credentials are absent.
- Files changed: `automation/mailingDryRunWorker.js`, `backend/mailings.js`, `backend/postgresGeneratedMessages.js`, `backend/storage.js`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`; manual safe run created a local mailing recipient, sent the profile/screenshot payload to N8N, received an adapted message, stored it locally with `status='ready_to_send'`, updated mailing counters to `ready_count=1` and `sent_count=0`, and performed no Instagram send. Postgres sync reported `Postgres writer для сгенерированных сообщений не настроен`.
- Do not regress: `ready_to_send` means message text has been generated and saved, not sent. Do not increment `sent_count` or dashboard sent stats until the browser worker actually sends the message. Do not add broad Postgres/N8N admin credentials to the app; use a limited writer role for generated-message persistence.

## 2026-08-14 - Commenter Collection Max Limit

- Area: frontend/backend/integration
- Symptoms: Choosing `Все` in base collection sent `commenters_limit=1000000` to N8N, but the collection side can accept only up to 10000 commenters.
- Root cause: The frontend used one million as a sentinel value for “all”, and the backend forwarded it without clamping.
- Fix: Changed the `Все` mode to send `9999`, added `max=9999` to the manual number input, and clamped `commenters_limit` to `9999` on the backend before webhook submission.
- Files changed: `frontend/src/workspacePages.jsx`, `backend/services.js`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`.
- Do not regress: Never send more than `9999` as `commenters_limit` to the commenter-base N8N workflow unless that upstream limit is explicitly changed and retested.

## 2026-08-14 - Stale Collecting Bases Fail Instead Of Spinning Forever

- Area: frontend/storage
- Symptoms: Bases such as `один ак два`, `новая база`, and `приветики` could stay in the local UI as `collecting` with spinning indicators long after the N8N workflow had finished or failed.
- Root cause: Local optimistic base rows were kept when no matching Postgres row replaced them. They had no launch timestamp or timeout rule, so a missing/failed Postgres confirmation left them spinning forever. The first timeout fix only ran after successful Postgres refresh, so it did not help when read-only Postgres credentials were missing.
- Fix: New local base rows now store `launchedAt`. During Postgres refresh/merge, and also when Postgres refresh fails, local-only `collecting` rows older than 30 minutes, or legacy rows without a launch timestamp, are converted to `failed` with a user-facing error. Failed preview modals now show that reason.
- Files changed: `frontend/src/main.jsx`, `frontend/src/workspacePages.jsx`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`.
- Do not regress: Local optimistic `collecting` bases must have a timeout path to `failed`; only Postgres rows may keep a base authoritatively collecting.

## 2026-08-14 - Local Postgres Reader Env Discovery

- Area: backend/storage
- Symptoms: The app showed `Postgres read-only пароль не настроен` on a local Mac even though the server still had the `rassilka_app_reader` role and `/root/rassilka_app_reader.env`.
- Root cause: `backend/postgresBases.js` only read the server path `/root/rassilka_app_reader.env` or a manually supplied `RASSILKA_APP_READER_ENV`, so a local installation had no default place for read-only credentials.
- Fix: The Postgres reader config now merges env values from `/root/rassilka_app_reader.env`, `storage/rassilka_app_reader.env`, `.env`, `RASSILKA_APP_READER_ENV`, and process env, with later sources overriding earlier ones. Added env-file ignore rules so local reader secrets are not committed.
- Files changed: `backend/postgresBases.js`, `.gitignore`, `docs/BUG_FIX_LOG.md`
- Verification: `pnpm check`; `pnpm build`.
- Do not regress: The app may use a read-only local reader env for Postgres reads, but never commit this file and never replace it with N8N/admin/write credentials.

## 2026-08-19 - Controlled Mailing Preparation And Manual Approval

- Area: frontend/backend/automation/storage/integration
- Symptoms: A real launch had no enforceable hourly cap, per-recipient text review, reliable recovery after restart, or safely gated DOM sender. Account switching could carry stale form data into another Instagram profile, and saving partial settings could erase hidden Meta fields. First-message edits also failed locally when the separate Postgres writer was unavailable.
- Root cause: Mailing preparation, review, and future sending shared incomplete state; limits existed mostly in the UI; template identity was globally unique in SQLite; partial integration updates replaced absent values; the current header still controlled the legacy worker.
- Fix: Added fixed 08:00–22:00 Moscow hours, maximum/default 20 per rolling hour, configurable daily maximum 100, configurable random 1–10 minute intervals, duplicate suppression only inside one mailing, per-recipient edit/approve/exclude/retry, interrupted-state recovery, per-account worker locking, manual-review UI, and a conservative DOM sender behind `REAL_INSTAGRAM_SEND_ENABLED=true` (off by default). First-message writes are now local-first with pending Postgres sync, template uniqueness is scoped by workspace/profile/template, account-specific pages reset on profile switch, hidden Meta settings are preserved, old demo bases are removed, and the header reflects the actual mailing queue. Added a Postgres table migration draft without applying it.
- Files changed: `backend/productMigrations.js`, `backend/mailingPolicy.js`, `backend/mailingReview.js`, `backend/mailings.js`, `backend/firstMessages.js`, `backend/profileStore.js`, `backend/services.js`, `backend/server.js`, `backend/storage.js`, `automation/mailingDryRunWorker.js`, `automation/mailingSendWorker.js`, `frontend/src/api.js`, `frontend/src/main.jsx`, `frontend/src/ui.jsx`, `frontend/src/profileLibrary.js`, `frontend/src/workspacePages.jsx`, `frontend/src/mailingPage.jsx`, `frontend/src/settingsVisualPage.jsx`, `frontend/src/firstMessages.jsx`, `frontend/src/mailing.css`, `scripts/check.mjs`, `docs/sql/2026-08-19-generated-messages.sql`, `docs/BUG_FIX_LOG.md`.
- Verification: `pnpm check`; `pnpm build`; `git diff --check`; production bundle built; migration succeeded against a temporary copy of the existing `storage/agent.sqlite`. No Instagram message, N8N request, server mutation, or real-send browser test was performed.
- Do not regress: Never deduplicate recipients across different mailings; suppress the same username only within one mailing. Keep real Instagram sending disabled until a controlled integration test explicitly enables it. Never mark a recipient sent until the exact message appears in the intended Direct conversation. Keep the official Meta reply-agent workflow and webhook protection separate; webhook protection was explicitly deferred by the user.

## 2026-08-19 - Read-Only Audit Of Active Mailing Workflows

- Area: server/N8N/Postgres/integration
- Symptoms: The user needed an exact review of the two published active workflows used by the mailing application, especially their Postgres commands, without changing the server.
- Root cause: The workflow behavior and current database state had to be checked directly instead of inferred from local workflow drafts.
- Findings: Confirmed that the published versions of `Адаптация сообщения` and `Поиск Инста доноров` match their saved active versions. `Поиск Инста доноров` has four Postgres nodes whose queries interpolate values directly into SQL instead of using query parameters. Its HTTP error branch does not cover Postgres failures, a successful empty Apify result can stop the flow before base finalization, and final status updates filter only by `base_id`. The empty `Limit` node is used to collapse commenter outputs before finalization. `Адаптация сообщения` contains a connected current branch plus an unconnected older duplicate branch; `AI Agent1` still contains a fallback reference to nonexistent `Webhook1`. It currently has no Postgres node. No workflow or database changes were made.
- Database verification: Live `komentatory.vse_komentatory` is the shared commenter table and contains the current contact, send, reply, lead, and payment state columns. It has 17 rows with no empty usernames or comment IDs. Ready bases have matching declared/actual counts of `1/1`, `3/3`, and `4/4`. Base `base-1786638622054-caaeb47213756` (`Новая база`) remains `collecting` with `collected_count=0` although 9 linked commenters exist, confirming that commenter insertion can succeed without final base-status update. `komentatory.generated_messages`, `prepared_message_text`, and `prepared_at` do not exist in live Postgres.
- Execution verification: Stored history contains 38 successful and 12 failed executions for `Поиск Инста доноров`, and 14 successful and 9 failed executions for `Адаптация сообщения`; the latest inspected webhook executions for both were successful. N8N, its worker, internal Postgres, and Redis were healthy during the read-only audit.
- Verification: Read-only queries against the internal N8N database and system Postgres schema/data; no payloads, credential secrets, source files, workflow definitions, or database rows were changed.
- Do not regress: Parameterize dynamic Postgres values before a real collection launch, ensure zero-result and Postgres-error paths finalize the base, and scope mutations by `workspace_id + instagram_profile_id + base_id`. Do not edit the live workflows or reconcile the stale base without explicit user approval.

## 2026-08-19 - Postgres Storage Decision For Adapted Messages Deferred

- Superseded on 2026-08-20: The user later explicitly authorized updating the live adaptation and collection workflows to remove DOM/profile payload data and profile-picture persistence. The prohibition below still applies only to the separate, still-deferred proposal for storing generated messages in Postgres.
- Area: architecture/N8N/Postgres
- Symptoms: Several conflicting proposals were discussed for persisting adapted messages: adding a Postgres node to `Адаптация сообщения`, adding prepared-message columns to `vse_komentatory`, or introducing a separate `generated_messages` table.
- Decision: The user explicitly instructed the team to ignore the latest proposed N8N Postgres-node solution for now. No Postgres node placement, SQL command, prepared-message columns, or generated-message table design from that discussion is approved for implementation. The live `Адаптация сообщения` workflow must remain unchanged until this decision is revisited explicitly.
- Current factual state: The application reads recipients from shared table `komentatory.vse_komentatory`, snapshots the selected mailing recipients into local SQLite, sends profile/screenshot data to N8N, receives the adapted text, and stores generation/review state locally. The local code also contains an unapplied draft migration and an optional app-side Postgres writer for `generated_messages`; live Postgres has neither that table nor its writer setup, so these files are preparation only, not the accepted final storage architecture.
- Files changed: `docs/BUG_FIX_LOG.md` only.
- Verification: Documentation-only decision entry; confirmed live Postgres has neither `komentatory.generated_messages` nor `prepared_message_text`/`prepared_at` columns.
- Do not regress: Do not implement or recommend the deferred N8N persistence proposal as if it were approved. Before any future persistence change, choose one authoritative model with the user, reconcile it with repeated mailings and manual edits, then update the workflow, application, schema migration, and this log together.

## 2026-08-20 - Manual Username Bases And Minimal Screenshot Payload

- Area: frontend/backend/automation/storage/integration/N8N
- Symptoms: Commenter rows retained expiring profile-picture URLs and the app sent large DOM/profile objects and raw Postgres rows to the message-adaptation workflow. Users could only create recipient bases by parsing Reels, not upload a prepared list of Instagram usernames.
- Root cause: The original profile probe and mailing dry-run treated DOM extraction as AI input, the collection workflow persisted avatar URLs in columns and raw JSON, and there was no limited Postgres write path for user-created bases.
- Fix: Removed DOM/profile/raw-row data from both app payload paths; message adaptation now receives the template, minimal Apify username/comment fields, screenshot, and matching IDs. Updated and republished the active `Адаптация сообщения` and `Поиск Инста доноров` N8N workflows. Removed `source_author_profile_pic_url` and `commenter_profile_pic_url` from live Postgres and recursively removed profile-picture keys from existing raw JSON. Added TXT/CSV/XLS/XLSX username import, case-insensitive deduplication and validation, `source_type='manual'` ready bases in the shared tables, a dedicated limited `rassilka_manual_bases` role, and a simplified preview for manual bases. No new recipient statuses were needed.
- Files changed: `automation/mailingDryRunWorker.js`, `automation/profileProbeWorker.js`, `backend/postgresBases.js`, `backend/postgresManualBases.js`, `backend/server.js`, `frontend/src/api.js`, `frontend/src/importUtils.js`, `frontend/src/main.jsx`, `frontend/src/manualBaseImport.jsx`, `frontend/src/workspacePages.jsx`, `frontend/src/visual.css`, `scripts/check.mjs`, `docs/n8n/skrin_i_opisanie_123_fixed_current.json`, `docs/sql/2026-08-20-remove-profile-pictures.sql`, `AGENTS.md`, `docs/BUG_FIX_LOG.md`.
- Verification: `pnpm check`; `pnpm build`; `git diff --check`; live PostgreSQL reports neither avatar column and zero raw JSON rows containing `profile_pic`; controlled two-username import created a ready manual base, read correctly through both base APIs, and was then fully removed; browser smoke test parsed a CSV into two unique usernames, reported one duplicate and one invalid row, enabled creation, and produced no console errors; both N8N containers are healthy and published workflow exports contain no DOM/profile-picture fields.
- Do not regress: Keep manual and Reels recipients in the same shared tables and mailing pipeline. Do not send DOM-derived profile content, `profile_url`, or raw commenter JSON to message adaptation. Do not restore avatar URLs. Keep the manual writer role limited to selecting/inserting the two base tables and updating only base-level state; never reuse N8N/admin credentials in the local app.

## 2026-08-20 - Manual Username Entry Without A File

- Area: frontend
- Symptoms: A user-created username base could only be supplied through TXT, CSV, or Excel, even when the user already had a short list ready to paste.
- Root cause: The manual-base modal exposed only a file picker.
- Fix: Added a multiline username field as an alternative to file upload. It accepts one username or Instagram profile URL per line and uses the same validation, case-insensitive deduplication, preview, and backend import path as uploaded files. Entering text clears the selected file result and selecting a file clears pasted text, so sources cannot be mixed accidentally.
- Files changed: `frontend/src/manualBaseImport.jsx`, `frontend/src/importUtils.js`, `frontend/src/visual.css`, `scripts/check.mjs`, `docs/BUG_FIX_LOG.md`.
- Verification: `pnpm check`; `pnpm build`; `git diff --check`; browser smoke test parsed two unique usernames, one duplicate, and one invalid pasted row, enabled the create button, and produced no console errors.
- Do not regress: Keep file upload and pasted input as equal alternatives that feed one normalized username list; do not create a separate database or mailing path for pasted usernames.

## 2026-08-20 - Consolidated Accepted Decisions For Recipient Bases

- Area: product architecture/frontend/backend/automation/Postgres/N8N
- Decision: Both Reels-parsed recipients and user-supplied recipients live in the same shared tables: base metadata in `komentatory.bazy` and people in `komentatory.vse_komentatory`. A user-supplied base is identified by `source_type='manual'`, is created immediately with `status='ready'`, and uses the existing mailing, profile-opening, screenshot, generation, review, and sending states. No parallel recipients table, workflow, or new recipient statuses are approved.
- Decision: A manual base can be supplied either by pasting one username/profile URL per line in the app or by uploading TXT, CSV, XLS, or XLSX. Both inputs must use the same username normalization, validation, case-insensitive deduplication, preview, backend endpoint, and Postgres transaction. Selecting one input source clears the other.
- Decision: The local application writes manual bases only through the dedicated limited Postgres role `rassilka_manual_bases`. It may select/insert the two base tables and update base-level state required by the import transaction. It must never receive N8N/admin credentials and must not gain delete or schema-management rights.
- Decision: Message adaptation may receive the chosen template, minimal parsed recipient fields (`username`, `comment_text`), screenshot data, and technical IDs required to match the response. Instagram DOM text, page title, metadata descriptions, visible buttons, profile URL, and raw commenter/Postgres JSON must not be sent to N8N or AI. The app may inspect minimal page booleans internally for login/profile/message-button safety, but those values are not transmitted or persisted as profile data.
- Decision: Profile-picture URLs are not product data. The live Postgres columns `source_author_profile_pic_url` and `commenter_profile_pic_url` were removed, existing profile-picture keys were removed recursively from raw JSON, and the active collection workflow must not recreate or write them.
- Decision: The existing active N8N workflows were updated in place, not replaced: `Поиск Инста доноров` no longer writes avatar fields, and `Адаптация сообщения` no longer expects DOM/profile payloads. Their pre-change exports remain the rollback artifacts; future edits must preserve the minimal payload and shared-table model.
- Decision: The proposal to persist generated/adapted messages in a new Postgres table or new columns remains deferred. The 2026-08-20 workflow authorization did not approve that separate persistence design.
- Verification: Consolidates the implemented and tested decisions from the two preceding 2026-08-20 entries; no additional runtime mutation was required for this documentation entry.
- Do not regress: Do not split manual recipients into a second data model, restore avatar data, send DOM/profile/raw rows to adaptation, broaden the manual writer role, or treat the deferred generated-message persistence proposal as approved.
