# SmartCampus production-readiness assessment

**Assessment date:** 2026-12-01  
**Repository baseline:** `main` at `283ed73fb9ff8b9752177bf8156f31b8e7a377ce`  
**Supabase project:** `YunusaBah_SmartCampus_LMS` (`aodrmsplhwajbcbjexth`)  
**Vercel project:** `smartcampus`

This is an evidence-based readiness assessment, not a security certification.
Read-only database inspection and source review were performed. No production
schema, permission, storage, or application data was changed during this
assessment because a verified backup and restore point were not available.

## Executive decision

**Do not invite a larger UTG cohort yet.** The application code has useful
hardening and CI coverage, but the connected production database is behind the
current repository schema and has database permission findings that must be
resolved. Vercel also reports the project as not live, and the current
production deployment does not match the assessed `main` commit.

The immediate safe sequence is:

1. Create and integrity-check an encrypted database export and a separate
   Storage export.
2. Apply the repository's controlled production-preparation step during a
   maintenance window.
3. Re-run Supabase security/performance checks and verify the expected schema,
   privileges, and bucket restrictions.
4. Run PostgreSQL concurrency and Storage authorization tests against an
   isolated staging database/bucket.
5. Restore a backup in staging and verify the recovery procedure.
6. Restore Vercel service, deploy the exact approved `main` commit, and run
   live health and smoke tests before opening access to a larger cohort.

## Verified environment state

| Area | Observed state | Readiness |
|---|---|---|
| Supabase organization | Free plan | Manual backup process required |
| Supabase project | Active/healthy; PostgreSQL 17.11; region `eu-west-3` | Database reachable |
| Database size | Approximately 20 MB | Small current footprint |
| Core records | 67 users, 14 courses, 30 enrollments, 13 assignments, 5 submissions | Existing data must be protected |
| Schema migration history | 44 entries; latest applied at 2026-11-08 01:54 UTC | Behind current repository |
| Storage bucket | `smartcampus-files`; private; 20 MB object limit | Private flag verified |
| Storage MIME allowlist | `allowed_mime_types` is NULL | Restriction migration not applied |
| Storage objects | 0 at assessment time | No current object bytes to export |
| Storage quota table | `StorageUploadReservations` is missing | Current upload/quota code is not schema-ready |
| Vercel project | `live: false`; latest deployment record is READY but not production | Not production-ready |
| Current Vercel production revision | `3e0e44fcf132a3a106ab06bd161b326bcdd0991b` | Older than assessed `main` |
| Assessed repository revision | `21e1fe9b2e8cccad7e3477329f8b58f76f3630a8` | CI previously passed |

The Vercel project currently lists `smartcampus-navy.vercel.app` and
`smartcampus-yunusa-bah.vercel.app` as domains. The earlier
`smartcampuslms.vercel.app` address was not listed on this project during the
inspection; confirm which domain should be canonical before communicating a
production URL.

## Findings requiring action

### 1. Production database preparation has not been completed

The live `SchemaMigrations` table has 44 records and its latest applied
timestamp is November 8, 2026. The current repository contains the later
production-preparation work, but the following markers are absent:

- `20261127_01_storage_quota_reservations`
- `20261127_02_foreign_key_indexes`
- `20261127_03_storage_bucket_mime_allowlist`

The `StorageUploadReservations` table is also absent. The application storage
quota code reads and writes this table, so uploads relying on the current quota
implementation may fail until the controlled migration is applied.

**Action:** after creating and verifying a backup, run the repository's
`npm run migrate:deploy` from the `backend` directory against the intended
production database. This script runs the repository migrations and chat
security preparation. Do not run it against production until the backup is
verified and a maintenance window is agreed.

### 2. Supabase database privileges and callable functions need remediation

The live database inspection found:

- RLS is enabled on all 49 public tables.
- 44 of those tables have no RLS policies.
- `anon` has table privileges on 42 public tables; `authenticated` has
  privileges on 44–45 tables, including broad write privileges.
- Four public `SECURITY DEFINER` functions are executable by both `anon`
  and `authenticated`: `rls_auto_enable()`,
  `smartcampus_chat_can_access_course(...)`,
  `smartcampus_chat_can_view_profile(...)`, and
  `smartcampus_chat_profiles_share_course(...)`.

RLS with no matching policy denies ordinary row access, so the broad grants do
not by themselves prove that those 44 tables are readable or writable through
the Data API. However, the grants are not least-privilege, and the callable
security-definer helpers expose functionality that should not be public.

The repository's `backend/src/utils/chatSecurity.js` contains the intended
remediation: move chat helper functions into the non-exposed `private` schema,
revoke public execution, revoke broad `anon`/`authenticated` table and
sequence privileges, and grant only the required chat access. Supabase's
security advisor currently reports the four public security-definer functions.

**Action:** apply this existing, reviewed preparation code only after backup.
Then verify that the four public functions are no longer callable by
`anon`/`authenticated`, the private helper grants are correct, and the
frontend chat Realtime flow still works. Do not manually add blanket RLS
policies to all LMS tables; the Express API is the intended access path for
LMS data.

### 3. Storage bucket restrictions are incomplete

The bucket is private and has a 20 MB limit, but its Storage-level MIME
allowlist is NULL. The backend validates file extensions and MIME types, but
the bucket-level restriction provides an additional control. The repository
contains a migration that sets the expected allowlist and verifies the result.

There were no Storage objects and no Storage RLS policies at inspection time.
The application creates signed upload grants with its backend-only Supabase
service-role client and performs authorization in the Express API. This design
must be validated with real signed-upload and signed-download tests; do not
make the bucket public or expose the service-role key.

**Action:** after migration, verify the bucket remains private, is limited to
20 MB, and has the expected MIME allowlist. Test valid upload, invalid MIME,
oversized upload, authorized download, expired/invalid grant, and denial for
an unrelated account in staging.

### 4. Database performance findings

Supabase's performance advisor reported:

- 6 RLS initialization-plan warnings where `auth.uid()` is evaluated per row.
- 24 unindexed foreign keys.
- 33 indexes reported as unused.

The repository contains a migration for the foreign-key indexes, but its
migration marker is absent in the live database. The current chat security
preparation uses scalar subqueries for auth helper calls, which should address
the relevant chat policy pattern once applied.

**Action:** apply the reviewed index migration after backup, then re-run the
advisor. Do not drop the 33 indexes based only on the unused-index report;
collect representative workload data first.

### 5. Backups and recovery are not yet demonstrated

The Supabase organization is on the Free plan. Supabase documentation advises
Free-plan users to create logical database exports and retain off-site copies;
do not assume downloadable managed daily backups or PITR are available.
Database exports do not include Storage object bytes.

No completed manual backup archive or successful restore exercise was available
to verify during this assessment.

**Action:** follow `BACKUP-RECOVERY.md` to create a custom-format
`pg_dump`, verify it with `pg_restore --list`, record its SHA-256 hash, and
store it encrypted and outside the provider account. Maintain a separate
Storage export as soon as objects exist. Complete a staging restore before
calling recovery ready.

### 6. Concurrency verification is incomplete

The assignment-submission code now locks the parent assignment row inside a
database transaction before the authoritative duplicate-submission check.
The existing regression test verifies that the lock option is requested, but
it uses mocks; it is not a live PostgreSQL concurrency/load test.

**Action:** run two simultaneous submission requests against a dedicated
staging PostgreSQL database using separate connections and confirm exactly one
submission is accepted. Also test concurrent quota reservations and concurrent
chat subscriptions. Never use real student records for destructive load tests.

### 7. Deployment health and monitoring are not verified

Vercel reports the project as not live. The latest deployment record was
READY but was a preview, while the latest listed production deployment points
to an older commit than current `main`. Recent Hobby runtime logs returned no
request-path records, and no runtime errors were found in the available
seven-day error window. This does not establish that the application is
healthy; Hobby log retention is short and the project is not live.

The backend defines `/api/health/live` and `/api/health` endpoints. The
first is a liveness check; the second authenticates the database connection
and reports database readiness.

**Action:** after Vercel access is restored, deploy the approved `main` SHA,
verify the production deployment SHA, and test both health endpoints. Add an
external uptime check for the liveness endpoint and monitor database
availability, function CPU/duration, 5xx rates, and storage usage. Confirm the
canonical custom domain and deployment-protection settings.

## Existing safeguards worth retaining

- Vercel's backend uses a small Sequelize pool by default; the example
  production configuration sets `DB_POOL_MAX=1`.
- Database migrations are intended to run as a controlled preparation step,
  not as part of normal Vercel request handling.
- Supabase Storage is private and uploads use short-lived signed grants.
- The application quota implementation has an 800 MB project-wide safety cap
  and reserves capacity for pending uploads.
- The assignment-submission flow uses a transaction and row lock to prevent
  duplicate concurrent submissions.
- Chat SSE connections are limited per backend process and the events route
  is rate-limited.
- CI checks backend tests, dependency audits, frontend lint, and production
  build. It does not currently provision PostgreSQL for integration/load tests.

## Release gate

Do not invite a larger cohort until all of the following are checked and
recorded:

- [ ] Encrypted database export completed; SHA-256 and archive manifest saved.
- [ ] Separate Storage backup/export process documented and tested.
- [ ] Production migrations and chat security preparation applied after backup.
- [ ] Supabase security advisor re-run; no unintended public security-definer
      functions or broad public table grants remain.
- [ ] Storage bucket private, 20 MB limit, MIME allowlist verified.
- [ ] Signed upload/download and cross-account denial tests pass in staging.
- [ ] Real PostgreSQL concurrent assignment submission test passes in staging.
- [ ] Backup restored to staging and application smoke tests pass.
- [ ] Vercel production deployment is live and points to the approved `main`
      SHA.
- [ ] Liveness and database readiness checks pass from the public production
      domain.
- [ ] Monitoring and incident/restore ownership are documented.

## Scope and limitations

This assessment used source review, read-only Supabase database inspection,
Supabase advisors, Vercel project/deployment metadata, and prior CI results.
No production writes, migrations, permission changes, uploads, or load tests
were performed. No secrets were retrieved. Production pen-testing, actual
restore validation, live Storage authorization testing, and production
concurrency testing remain outstanding.


## Follow-up audit — 2026-12-01 (02:40 UTC)

This follow-up rechecked the repository, live Supabase project, Vercel project,
deployment metadata, environment-variable names (without decrypting secrets),
GitHub Actions, and the available provider logs.

### Current evidence

| Check | Latest evidence | Result |
|---|---|---|
| Repository | `main` baseline `283ed73fb9ff8b9752177bf8156f31b8e7a377ce` | Current source reviewed |
| GitHub CI | Run `46554485792` on the baseline commit | Backend tests, backend npm audit, frontend npm audit, lint, and Vite production build all passed |
| Supabase project | Active/healthy; PostgreSQL 17.11 | Database reachable |
| Supabase health advisor | No health findings returned | Pass for the checks that ran |
| Supabase security advisor | Four public SECURITY DEFINER function findings; 44 RLS-enabled tables without policies | Not cleared |
| Supabase performance advisor | 6 RLS initialization-plan warnings; 24 unindexed foreign keys; 33 unused-index notices | Optimization work remains |
| Application migration history | 44 rows; latest applied timestamp 2026-11-08 01:54 UTC | Behind current source |
| Storage quota schema | `public."StorageUploadReservations"` absent | Upload quota flow is not ready |
| Storage bucket | Private; 20 MB limit; MIME allowlist is NULL; 0 objects | Bucket hardening incomplete |
| Vercel project | `live: false` | Not confirmed live |
| Vercel production deployment | READY, but commit `3e0e44fcf132a3a106ab06bd161b326bcdd0991b` | Behind reviewed source |
| Vercel runtime error clusters | No clusters returned for the last 7 days | No observed clusters; not proof of uptime |
| Vercel request logs | No logs in the most recent 30-minute query; Hobby retention prevented a 24-hour log query | Traffic and runtime health cannot be inferred |
| Supabase logs | 24-hour query found 41 workflow, 28 PgBouncer, 19 Postgres, 14 Edge, 9 Storage, 7 Realtime, and 7 PostgREST records; no `event_message` rows matched error/fatal/exception text | Limited log sample; not a full application error audit |

The project lists `smartcampus-navy.vercel.app` and
`smartcampus-yunusa-bah.vercel.app`; only the former was returned as a
verified production domain by the current domain query. The Vercel project
continues to report `live: false`, and its GitHub deployment status points to
Vercel's blocked-account guidance. A READY deployment record is not the same
as an active production site. The public health endpoints could not be
verified from this environment, so no live health PASS is claimed.

### More precise database security interpretation

All 49 public tables have RLS enabled, but only 6 public RLS policies were
found; 44 tables have no policy. The database also has broad `anon` and
`authenticated` table grants and permissive default privileges for new
public-schema objects. With RLS enabled and no matching policy, normal
Data-API row access is denied; the grants are still not least-privilege and
must be corrected. No blanket policies should be added to LMS tables:
the intended design is backend-only access for LMS data, with narrowly
granted Realtime reads for chat.

The four public SECURITY DEFINER functions are:
`rls_auto_enable()`,
`smartcampus_chat_can_access_course(...)`,
`smartcampus_chat_can_view_profile(...)`, and
`smartcampus_chat_profiles_share_course(...)`.
The `ensure_rls` PostgreSQL event trigger invokes `rls_auto_enable()`.
The database confirms that both `anon` and `authenticated` have EXECUTE
privileges on that function. The repository's chat-security preparation
revokes public execution, moves the three chat helpers into `private`, and
revokes broad public table/sequence grants. This has not been run against
production because the backup gate remains open.

The Storage bucket has no Storage RLS policies. The current design uses a
backend-only service-role client to create signed upload grants and to serve
authorized private downloads; that design is not equivalent to a verified
end-to-end authorization test. Keep the bucket private and never expose the
service-role key to Vite.

### Migration runner review

The production-preparation script runs the repository's custom idempotent
migration routine, then calls `sequelize.sync()`, then applies chat security.
The Vercel request handler itself only initializes a database connection; it
does not run migrations on requests. Do not use automatic sync as a substitute
for an audited migration plan. The missing storage quota, foreign-key-index,
and bucket MIME steps are handled by the repository migration routine, but
they have not been applied to production. The script's sync behavior and
complete schema diff must be reviewed before the production run.

The missing quota table is a functional blocker for signed upload reservations:
the current code queries `StorageUploadReservations` during upload/quota
operations. Avoid testing uploads against production until the schema has
been brought up to date and the signed-upload flow has been tested in staging.

### AI remains deferred

The source tree reviewed for this follow-up contained no frontend AI assistant
component or active AI route. It did contain stale AI setup documentation,
an unused `@anthropic-ai/sdk` backend dependency, and Vercel environment
configuration for `VITE_ENABLE_AI_ASSISTANT` and `OPENAI_API_KEY`.
The Vercel flag has now been set to `false`, and the unused OpenAI key value
has been cleared without retrieving it. PR #16 removes the unused SDK and
stale AI setup instructions; it is awaiting CI at the time of this update.
Do not reintroduce AI functionality as part of this production-readiness work.

### Actions still blocked by the backup/recovery gate

No production database writes, migrations, privilege changes, storage changes,
or data changes were made during this follow-up. No database export or restore
was available to verify. Therefore:

1. Create an encrypted PostgreSQL export and validate the archive.
2. Store the archive off-provider and retain its SHA-256 digest.
3. Export Storage object bytes separately when objects exist (the bucket
   contained zero objects during this audit).
4. Test a restore into an isolated staging database.
5. Run the reviewed migrations and chat-security preparation during a
   maintenance window.
6. Verify migration markers, the reservation table, bucket MIME allowlist,
   function grants, table grants, and advisors.
7. Run signed-upload/download authorization tests and real PostgreSQL
   concurrency tests in staging.
8. Restore Vercel access without upgrading the plan, deploy the approved
   source SHA, verify the exact production SHA, and pass both health endpoints.

**Release decision remains NO-GO for a larger UTG cohort.** The source CI
passes, but production database hardening, backup/restore, storage validation,
and an active Vercel production deployment are still unverified.
