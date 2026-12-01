# SmartCampus backup and recovery

Database backups and uploaded files are separate recovery concerns. A PostgreSQL
dump does **not** include objects stored through the Supabase Storage API.

## Current hosting-plan constraint

The connected SmartCampus Supabase organization is on the **Free** plan. Supabase
documentation states that downloadable managed daily database backups are for
paid plans; Free-plan projects should create regular logical exports with the
Supabase CLI or `pg_dump` and keep an off-site copy. Do not describe the current
Free project as having verified automated managed backups or point-in-time
recovery.

The current production bucket is private and was empty during the December 1,
2026 readiness audit. That is only a point-in-time observation: as soon as files
are uploaded, the Storage objects need a separate backup/export process.

## Production requirements

- Create a manual encrypted database backup before every production schema or
  permission change, and maintain a regular off-site backup schedule. A daily
  export is a reasonable starting point; confirm the final recovery-point and
  retention targets with the institution.
- Keep database backups and object-storage exports outside the application
  repository and outside the same provider account. Store them on an encrypted
  drive or in encrypted backup storage.
- Restrict backup and object-storage access to the deployment team. Backups
  contain personal information, submissions, and grade history; never put them
  in Git or an unencrypted shared drive.
- Course materials, assignment files, submissions, and chat attachments use
  the private Supabase Storage bucket configured in `DEPLOYMENT.md`. A database
  dump contains Storage metadata, not the uploaded object bytes.
- Do not treat Vercel's `/tmp` or `UPLOADS_DIR` as persistent storage.
- Configure password-reset delivery secrets only after the reset-delivery
  endpoint is deployed and verified. The endpoint must authenticate
  `X-Reset-Delivery-Secret` and send the HTTPS link only to the supplied account
  email.

## Create a database backup (Windows PowerShell)

Run this from a trusted workstation with PostgreSQL client tools compatible
with the Supabase PostgreSQL major version. Use a BitLocker-encrypted drive or
another encrypted backup destination for `$backupRoot`. Load
`DATABASE_URL` from your secret manager or a protected local environment; do
not paste the connection URI into chat, Git, or a shared terminal transcript.

```powershell
$backupRoot = Join-Path $HOME "SmartCampus-Encrypted-Backups"
New-Item -ItemType Directory -Force -Path $backupRoot | Out-Null

if (-not $env:DATABASE_URL) {
    throw "Set DATABASE_URL from your secret manager before running pg_dump."
}

$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$dumpFile = Join-Path $backupRoot "smartcampus-$timestamp.dump"
$manifestFile = "$dumpFile.list"

pg_dump --dbname="$env:DATABASE_URL" --no-password --format=custom --file="$dumpFile"
if ($LASTEXITCODE -ne 0) {
    throw "pg_dump failed; do not proceed with production migrations."
}

pg_restore --list "$dumpFile" | Out-File -FilePath $manifestFile -Encoding utf8
if ($LASTEXITCODE -ne 0) {
    throw "The backup archive could not be read by pg_restore."
}

Get-FileHash -Algorithm SHA256 -Path $dumpFile
Get-Item $dumpFile, $manifestFile | Select-Object Name, Length, LastWriteTimeUtc
```

Keep the dump, its SHA-256 hash, and the generated table-of-contents manifest
together. A successful `pg_dump` exit code and readable `pg_restore --list`
manifest are minimum archive-integrity checks; they are not a substitute for a
restore exercise.

## Storage-object backup

Export or replicate the private `smartcampus-files` bucket separately using a
trusted Storage API or S3-compatible client. Preserve object paths and verify
object counts and sizes after export. Do not make the bucket public to simplify
backup. During the December 1, 2026 audit, the bucket contained zero objects, so
there were no object bytes to export at that time.

## Restore exercise

At least quarterly, and before a major release or database-provider change:

1. Restore the newest database dump to an isolated staging database, never
   directly over production. Use a separate staging connection URI.
2. Verify the archive manifest and compare the restored database schema and
   key table counts with the backup record.
3. Set staging environment variables to that database and run the backend
   production-preparation command only after confirming the staging target.
4. Sign in with dedicated test student and lecturer accounts. Verify courses,
   enrollments, assignments, submissions, grades, calendar events, chat, and
   audit entries.
5. Restore representative objects from the separate Storage export. Verify
   authenticated downloads for an enrolled student and the owning lecturer,
   and verify denial for an unrelated account.
6. Record the backup timestamp, archive hash, object-export count, restore
   duration, checks performed, and any recovery defects in the operational log.

Do not declare recovery ready until both database records and their associated
private files have been restored and verified.
