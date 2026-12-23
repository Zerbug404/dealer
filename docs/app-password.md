# Replacing the app's database password

The live site signs in to the database as `dealer_app`, with the password inside `DATABASE_URL` in Vercel. The founder replaces it with `scripts/app-password.mjs`, on their own computer. For production, this needs the founder's approval each time (decision 0015).

The script makes a random password and never shows it. It puts what to paste on the clipboard, and it tests the new login before the live site is redeployed. Supabase receives only the scrambled form that Postgres stores, so the password isn't in its query history.

**Choose a quiet time.** Between running the SQL and the end of the redeployment, usually 2 to 3 minutes, pages that need the database may not load. No data changes.

## Before starting

- Docker Desktop is open.
- In Windows, Settings > System > Clipboard: **Clipboard history** and **Sync across your devices** are off, so no copy of the password is kept.
- Vercel is open on the project's environment variables, and Supabase on the right project.

## Steps

1. In Supabase, open the project, click **Connect**, and copy the **Transaction pooler** address (port 6543). Leave `[YOUR-PASSWORD]` in it as it is.
2. In PowerShell, with the address between single quotes:

   ```powershell
   cd "$HOME\dealer-backup-tool"
   git pull
   node scripts/app-password.mjs 'PASTE THE ADDRESS HERE'
   ```

3. Follow its three steps: save `DATABASE_URL` in Vercel for **Production only**, run the SQL in Supabase, and wait for **PASSED**.
4. In Vercel, open **Deployments**, then **Redeploy** on the current production deployment. When it is ready, check that a store page loads and that you can sign in.

## If something goes wrong

- **It stops before step 2, or you stop it there:** the old password still works on the live site, but `DATABASE_URL` in Vercel no longer matches it. Don't redeploy or merge anything. Run the script again from the start.
- **Anything fails after step 2:** run the script again from the start, then redeploy. A new password replaces the unfinished one. The old password can't be brought back, and it isn't needed.
- **Afterwards, don't use Vercel's Instant Rollback to a release made before the change.** It holds the old password. Revert the pull request instead.
