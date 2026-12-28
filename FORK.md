# Fork: NikNikolaenkov/webui

Stalwart WebUI (admin and account pages) for `mail.servgc.space`, **with Ukrainian**.
Upstream: [stalwartlabs/webui](https://github.com/stalwartlabs/webui). License: AGPL-3.0-only (fork files) on top of upstream `AGPL-3.0-only OR LicenseRef-SEL`; headers of upstream files are unchanged.

## Branches

- `main` — exact mirror of upstream `main` (pushed by the nightly workflow, never edited by hand).
- `uk` — default branch: upstream `main` + the fork changes below.

## Fork changes

| File | Why |
|---|---|
| `src/i18n/uk.json` | Ukrainian UI strings (i18next) |
| `src/i18n/schema/translate.ts` | client-side translation of the server schema (`/api/schema`) by a dictionary keyed by schema path; identifiers never change; a changed English original shows English |
| `src/i18n/schema/load.ts` | loads `schema/uk.json` lazily for accounts with locale `uk`/`uk-UA` |
| `src/i18n/schema/uk.json` | the schema dictionary: path → `{en, uk}` |
| `src/i18n/index.ts` | registers `uk`, default language `uk` (the account locale switches it after sign-in) |
| `src/data/session.ts` | sets the account language first, then translates the schema before it reaches the store |
| `src/components/layout/TopBar.tsx`, `Sidebar.tsx`, `src/stores/schemaStore.ts` (search breadcrumbs) | section names (Management/Settings/Account are route ids) shown through `t('layouts.<name>')` |
| `tests/**/*.test.ts` | `node --experimental-strip-types --test "tests/**/*.test.ts"` |
| `src/features/people/*` | section «Персонал» (people, card, phone lines, archive, org chart, import/export, custom fields, «Розбіжності» and the settings of the PeopleForce sync). The org chart (`org/`) is our own small renderer — tree layout, SVG connectors, HTML5 drag and drop, CSS-transform zoom/pan, print CSS for «PDF» — so no chart dependency enters the lock file. Reads and writes only through the people helper REST API (`${VITE_PEOPLE_HELPER_URL}/api/v1`, https only, loopback for local checks) with the admin's own Stalwart bearer — and only when the page's origin is in `VITE_PEOPLE_UI_ORIGINS` (other installations of this public release send nothing); shown when `GET /api/v1/me` returns a role (hr, support, admin); a helper policy refusal (403 `origin_not_allowed` / `client_not_allowed`) shows a configuration error in the section |
| `src/data/session.ts` (again), `src/extensions/pages.ts` | upstream touch points of «Персонал»: the role is fetched next to the schema and the section added to the layouts; `CustomComponent/People*` rendered by `PeopleSection` |
| `src/components/layout/Sidebar.tsx` (again), `src/components/common/ConfirmDialog.tsx` | upstream touch points of «Розбіжності»: the number of open items next to its menu link (`PeopleMenuBadge`); `confirmDisabled` (a rejection needs a comment) |
| `src/stores/authStore.ts` | the sign-in is stored per portal (`stalwart-auth:<base path>`): `/admin` and `/account` share the origin but are different OAuth clients, and the people helper accepts only tokens of `/admin` |
| `tools/people/demo-stalwart.ts` | local check of «Персонал»: stand-in for the three Stalwart endpoints the UI loads, used with the helper's demo mode (see the file header) |
| `tools/i18n/schema-sync.ts`, `ui-sync.ts` | coverage reports; `schema-sync --write` adds new schema strings to the dictionary |
| `docs/i18n/glossary.md` | terminology (main copy; NikNikolaenkov/webmail follows it) |
| `.github/workflows/uk-sync-release.yml` | nightly sync and release; builds with the repository variables `PEOPLE_HELPER_URL` → `VITE_PEOPLE_HELPER_URL` and `PEOPLE_UI_ORIGINS` → `VITE_PEOPLE_UI_ORIGINS` (not secrets; empty = no «Персонал») |

Upstream `build.yml` is disabled in this repository's Actions settings.

## How it updates

Every night at 02:00 UTC `uk-sync-release.yml` merges into `uk` the newest upstream `main` commit whose `stalwart.minServerVersion` our server (`STALWART_TAG`) satisfies (`tools/ci/newest-compatible.sh`), so a WebUI too new for the server is never released; on a conflict it opens an issue «Конфлікт злиття з апстрімом» and stops. Otherwise: typecheck, eslint, fork tests, coverage report (UI strings and the schema of `STALWART_TAG`, non-blocking — untranslated strings show in English), `npm run build`, release `uk-v<version>-<run>` and rolling `uk-latest` with `webui.zip`.
The mail server downloads `https://github.com/NikNikolaenkov/webui/releases/download/uk-latest/webui.zip`.

New server version: bump `STALWART_TAG` in the workflow after the server itself is upgraded (this also lets newer WebUI versions in), then
`node --experimental-strip-types tools/i18n/schema-sync.ts schema.json src/i18n/schema/uk.json --write` and translate the new entries (`uk: ""`).

Secret `SYNC_TOKEN`: fine-grained PAT on this repository with Contents and Workflows read/write.
