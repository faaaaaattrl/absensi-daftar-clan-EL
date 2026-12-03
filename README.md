# Clan EL — Supabase Attendance

Static frontend for GitHub Pages + Supabase Auth/Postgres. This package is designed to be uploaded from a phone.

## Important security notes
- `SUPABASE_URL` and the Supabase publishable/anon key are public client configuration. The workflow writes them into `config.js` at build time. Never put a `service_role` or secret key in GitHub Secrets used by this frontend.
- Database RLS is the actual security boundary. Hiding buttons in JavaScript is not authorization.
- New signups are always `Member`; never allow public self-registration to become Owner.
- Keep the previous `index.html` backup until the new deployment and permission tests pass.
- This project is not a guarantee of being "unhackable". Review RLS and test with separate Member/Admin accounts before production use.

## Username-only login
- Members enter a username and password; the browser maps the username to an internal synthetic Auth address: `username@login.clanel.invalid`.
- Supabase Auth itself does not natively authenticate arbitrary usernames. The reserved `.invalid` domain is intentionally non-deliverable and is not a real mailbox.
- Run `supabase/USERNAME_LOGIN_MIGRATION.sql` after the existing schema.
- In Supabase → Authentication → Providers → Email, turn **Confirm email** off. Since these are synthetic addresses, email confirmation and email-based password recovery cannot work.
- Provide a secure account-recovery process controlled by the Owner before production. Do not expose service-role credentials in the browser.
- Usernames are 3–24 characters, lowercase letters, numbers, and underscore; uniqueness is case-insensitive.
- For the already-created Owner account: first inspect its username from the migration query. Then in Supabase → Authentication → Users, edit that user's email to `<username>@login.clanel.invalid` and mark it confirmed if the dashboard offers that control. Do not create a second Owner account. If Supabase dashboard does not permit this safely, pause and use a server-side Admin API migration instead.

## Existing Supabase schema expected
This frontend expects the SQL schema previously installed in Supabase:
- `profiles(id, display_name, member_code, role)`
- `attendance(id, user_id, work_date, check_in, check_out)`
- `app_settings(id, attendance_in_deadline, attendance_out_deadline)`
- RPC `record_attendance(p_action text)`
- RPC `set_member_role(p_target uuid, p_role member_role)`
- RPC `update_attendance_settings(p_in time, p_out time)`

## GitHub mobile upload
1. In your repository, create a branch named `feature/supabase-migration` from `main`.
2. Upload the contents of this ZIP into the repository root. Do not upload the outer `clan-el-supabase` folder itself.
3. Keep the old app source as a backup first, e.g. `legacy/index-old.html`. Do not overwrite `index.html` on `main` until tested.
4. Open a pull request from the feature branch to `main`, review changed files, then merge when ready.

## GitHub Actions secrets
Repository → Settings → Secrets and variables → Actions → New repository secret:
- `SUPABASE_URL`: Project URL
- `SUPABASE_ANON_KEY`: Supabase publishable key (or legacy anon public key)

Do not add `service_role`, secret API keys, database password, or personal access tokens.

## Enable GitHub Pages
Repository → Settings → Pages → Build and deployment → Source: GitHub Actions.
After merging to `main`, Actions deploys the site. If the workflow is already enabled, use Actions → Deploy Clan EL to GitHub Pages → Run workflow.

## Supabase Auth
In Supabase → Authentication → URL Configuration:
- Site URL: your GitHub Pages URL, e.g. `https://OWNER.github.io/REPOSITORY/`
- Add that same URL to Redirect URLs.
- For GitHub Pages project sites, use the full repository path including trailing slash.

For easier first testing, you may temporarily disable email confirmation in Supabase Auth settings, then enable it again after configuring SMTP/email delivery. Do not share passwords or keys in chat.

## Initial Owner
The initial Owner should be set manually using the exact Auth user UUID in SQL Editor, only after verifying that it belongs to your account. Never publish an Owner bootstrap endpoint.

## Current limits
- The rekap page reads up to 2,000 attendance rows in one request; pagination should be added for larger clans.
- Attendance deadline enforcement depends on the database RPC and the schema's Asia/Jakarta timezone assumptions.
- This is a migration baseline; test role changes, signup confirmation, RLS, and deadline behavior before relying on it.
