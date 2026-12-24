# Backups

A backup holds customer names and phone numbers, and the project's sign-in accounts, which can include two-step sign-in secrets and open sessions. Its files are not encrypted. Treat it like a password: it never goes into this repository, a chat, a pull request or a shared folder.

## Make one and prove it restores

You need Docker Desktop running, Node.js 22 or later, and a Supabase sign-in on this computer (`npx supabase@3.7.0 login`, once; `npx supabase@3.7.0 logout` ends it). No database password is needed. The scripts need no `pnpm install`.

1. `node scripts/backup/backup.mjs production` saves the project to `dealer-backups` in your home folder: roles, structure, data (with sign-in accounts), what we added inside Supabase's own schemas, uploaded files, and `manifest.json` with row counts and fingerprints. It changes nothing in the project.
2. `node scripts/backup/restore-test.mjs` restores the newest backup into a throwaway database on this computer, compares every table, access rule and function with the manifest, and deletes the throwaway database. It never connects to a hosted project. Supabase's tool warns that its services listen on `0.0.0.0`: that is true while the database is still empty. The script takes the database off every network before it restores anything, and stops if it can't.

A backup counts only after step 2 prints `PASSED`. Then keep a second copy in private storage that is encrypted: a drive protected with BitLocker (Windows) or FileVault (Mac), or an archive with a strong password kept somewhere else. If a copy is lost or stolen, treat the accounts in it as exposed: end every session in Supabase, set up two-step sign-in again for each admin, and work out which customers were in it. To back up another project, give its 20-letter project id instead of `production`.

The end-to-end tests run both scripts on every pull request (`e2e/backup.spec.ts`).

## Restoring for real

Into a new project, in the order `restore-test.mjs` uses: `roles.sql`, `prepare.sql`, `schema.sql`, `data.sql`, `extras.sql`, then upload `files`. Before `data.sql`, run `set session_replication_role = replica;` in the same session, so no trigger changes what goes in. `data.sql` itself pauses the triggers that run even then (the admin access log) and turns them back on. Never skip `prepare.sql`: a new Supabase project gives its public API roles access to every new table, and the other files do not take that back.

A backup also brings back customer details that were deleted after it was made. Before anyone uses the restored project, delete them again: look for orders whose activity has a `customer_deleted` entry in the old project, or at the requests received since the backup.

It also brings back order links that a seller replaced after it was made. Replace them again before reopening: look for `link_replaced` entries in the old project's order activity. If that list is lost, ask each seller.

If a project has tables that belong to other roles (the old dealer-lk does; production does not), the restore test gives its login administrator rights inside the throwaway database, which a hosted project does not allow. A real restore of such a backup would first need each of those roles to get `create` on its schema.

## What a backup leaves out

- The `dealer_app` password. After a real restore, set a new one and put it in Vercel (`docs/app-password.md`).
- Supabase settings: Google sign-in, redirect addresses, email sign-up.
- Supabase's own migration list. Ours, `migrations.applied`, is included.

## When

Before every production migration, and weekly until the project is on a plan with daily backups. Supabase's own backups never include uploaded files, so keep a monthly copy after that too. Delete copies you no longer need, on every drive: each one keeps details that customers may since have asked to delete.
