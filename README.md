# The Art of Us

A private website for two. Its first feature is **Our Love Journey**: a timeline of
your relationship where every heart is a chapter.

- **Pages** are served by **GitHub Pages** (free, always on).
- **Sign-in, data and private photos** live in **Supabase** (free tier).
- The privacy rules are inside the database (`supabase/schema.sql`), so they hold even
  though the page code itself is public.

## Put it online

### 1. Supabase (once)

1. Create a free account at supabase.com and a **new project** (any name, choose a strong database password and keep it yourself).
2. Open **SQL Editor → New query**, paste the whole of `supabase/schema.sql`, click **Run**.
   This creates the tables, the privacy rules, the private `media` storage and saves your date (21 August 2026).
3. **Authentication → Sign In / Providers → Email**: turn **off** "Allow new users to sign up".
4. **Authentication → Users → Add user**: add **yourself first** (you become the administrator),
   then **her** (she becomes the partner). Any later account gets no access.
5. **Project Settings → API**: copy the **Project URL** and the **anon public** key into
   `public/js/config.js`. (The anon key is designed to be public.)

### 2. GitHub Pages (once)

1. Sign in on this computer: `gh auth login --web`.
2. Create the repository and push (free GitHub Pages needs a **public** repository; only the code is public, never your letters or photos):
   ```powershell
   gh repo create the-art-of-us --public --source . --push
   gh api -X POST repos/{owner}/the-art-of-us/pages -f build_type=workflow
   ```
3. Every push to `main` runs the tests and publishes `public/` (see `.github/workflows/pages.yml`).
   The site appears at `https://<your-github-name>.github.io/the-art-of-us/`.
4. In Supabase → **Authentication → URL Configuration**, set **Site URL** to that address
   (password-reset emails lead there).

## Using it

- Sign in with your email. **Admin → Settings**: your date, names, change your password,
  email her a password reset.
- **Admin → Chapters → Create monthly chapters** builds each month from your start date
  (short months and leap years handled, never duplicates). New chapters start hidden.
- Edit a chapter for its letter, photos, videos, voice notes (upload or record), moments,
  special messages and attached dates. **Publish** when it is ready. **Preview as her**
  shows exactly what she will see.
- **Our Little Memories**: invitations, her replies, activities, after-date letters and
  reflections. A **confirmed** date with a time drives the countdown.

## What she can and cannot do (enforced by the database)

| She can | She cannot |
|---|---|
| Read published chapters and their letters, photos, videos and voice notes | See hidden chapters, or the contents of upcoming ("Yet to come") chapters |
| Read confirmed and completed dates | See planned (unconfirmed) dates |
| Write and remove her own reflections | Remove yours, or write as you |
| Write her reply to an invitation | Change anything else, upload, delete, reorder or change settings |

Files are stored once (matched by fingerprint), in a private bucket, opened through
short-lived signed links. Upload limit: 50 MB per file (Supabase free tier).

## On this computer

```powershell
npm install
npm start      # preview at http://127.0.0.1:4321 (uses the same Supabase project)
npm test       # date maths + every privacy rule, run inside a real Postgres
```

## Files

- `public/` – the website: `index.html`, `css/style.css`, `js/main.js` (pages and sign-in),
  `js/journey.js` (timeline and chapters), `js/admin.js`, `js/memories.js`,
  `js/data.js` (all Supabase reads and writes), `js/dates.js` (calendar maths),
  `js/config.js` (your Supabase address and anon key).
- `supabase/schema.sql` – database, privacy rules, storage.
- `tests/` – automated tests. `scripts/serve.js` – local preview.
- `.github/workflows/pages.yml` – publishing.
