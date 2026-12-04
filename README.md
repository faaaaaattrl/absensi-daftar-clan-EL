# Clan EL — Supabase Attendance

Static frontend for GitHub Pages + Supabase Auth/Postgres. This package is designed to be uploaded from a phone.

## Important security notes
- `SUPABASE_URL` and the Supabase publishable/anon key are public client configuration. The workflow writes them into `config.js` at build time. Never put a `service_role` or secret key in GitHub Secrets used by this frontend.
- Database RLS is the actual security boundary. Hiding buttons in JavaScript is not authorization.
- New signups are always `Member`; never allow public self-registration to become Owner.
- Keep the previous `index.html` backup until the new deployment and permission tests pass.
- This project is not a guarantee of being "unhackable". Review RLS and test with separate Member/Admin accounts before production use.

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

## Fixes in this revision
- Prevents login and signup from calling `supabase.auth` before the client is initialized.
- Shows a clear message if the Supabase CDN library or public configuration is unavailable.
- Keeps the app hidden until the signed-in user's profile and initial data load successfully.
- Avoids duplicate dashboard initialization during auth state changes.
- Removes manual member-code entry; signup sends the display name and relies on the existing database profile trigger to create the member code.
- Makes CSV downloads more reliable on mobile browsers and uses an explicit Jakarta date formatter.

The current Auth account remains email/password because the existing Supabase Auth user is registered with an email address and the visible `profiles` schema has no username column. A secure username-only login requires a server-side lookup/Edge Function and database changes; it must not expose the Auth email directory or a service-role key in the website.

## Current limits
- The rekap page reads up to 2,000 attendance rows in one request; pagination should be added for larger clans.
- Attendance deadline enforcement depends on the database RPC and the schema's Asia/Jakarta timezone assumptions.
- This is a migration baseline; test role changes, signup confirmation, RLS, and deadline behavior before relying on it.


## Password recovery and member editing
- The login page includes a password-reset request. Supabase sends the recovery email; the callback uses the deployed GitHub Pages URL and `?reset=1`.
- In Supabase → Authentication → URL Configuration, add the exact deployed project URL plus its `?reset=1` callback to Redirect URLs. Set Site URL to the production GitHub Pages URL. Never use localhost for production.
- Member editing calls `public.update_member_profile(uuid,text,text)` from `supabase/MEMBER_PROFILE_EDIT.sql`. Run that SQL in Supabase SQL Editor before using Edit data.
- The UI limits Admin to managing Members, Co-owner to Admin/Member, and Owner to all non-Owner accounts. The database RPC must independently enforce the same policy; the UI is not the security boundary.
- Role changes still call the existing `set_member_role` RPC. Verify its database authorization before production use.
