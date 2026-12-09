# The Art of Us

A private website for two. Its first feature is **Our Love Journey**: a timeline of
your relationship where every heart is a chapter.

## Start it

You need Node.js 22.13 or newer (this computer has Node 26).

```powershell
cd C:\Users\user\Documents\the-art-of-us
npm install
npm start
```

Open <http://127.0.0.1:4321>. On the first visit you create **your** administrator
account (you choose the password). Then, in **Admin → Settings**:

1. Set your official relationship start date.
2. Create her account (she can change her password later only through you; use
   "Reset her password" if needed).

## What's included

| Area | What it does |
|---|---|
| Timeline | Rounded cards, numbered dark-pink hearts, serif titles, start/end dates, Completed / Now / Yet to come, romantic background drawings. |
| Our Time Together | Years, months and days since your official date (short months and leap years handled). |
| Countdown | Days, hours, minutes, seconds to the next **confirmed** date in Our Little Memories. Uses the server clock. |
| Chapters | Click a card: envelope opens, parchment letter (burnt edges, typewriter text, stitching, stamp "In every lifetime, I would still find my way to you."), photos, videos, voice notes, memorable moments, special messages, attached dates, reflections. |
| Upcoming chapters | She sees them sealed ("not written yet"). Letters and photos stay hidden until you mark the chapter Now or Completed. |
| Our Little Memories | Dates and invitations: invitation letter, her reply (she can write it), activities, after-date letter, shared reflections, media. Planned dates stay hidden from her until confirmed. |
| Admin → Chapters | Create, edit, delete, publish/hide, move up/down, sort by date, and generate monthly chapters from the start date (never duplicates). |
| Admin → Chapter editor | Letter, dates, status, upload photos/videos/voice files, record a voice note in the browser, reuse library media, moments & messages, attach memories, **Preview as her**. |
| Admin → Photos & media | Library of every file. The same file uploaded twice is stored once. |
| Her view | Published chapters only, letters, memories, her own reflections and replies. No admin pages or admin actions (enforced by the server, not just hidden). |
| Ending | "Our story is still being written…", animated heart and floating Cupid arrows. Motion turns off when the device asks for reduced motion. |

## Security

- Passwords are hashed (scrypt). Sessions use an HTTP-only, SameSite=Strict cookie.
- Every change needs the site's own request header, and admin routes check the role on the server.
- Media lives in `data/media/` (not a public folder). She can open a file only if it belongs to a published, non-upcoming chapter or a confirmed/completed memory.
- Sign-in is limited to 8 wrong tries per 15 minutes.
- The site listens only on this computer (127.0.0.1). To put it online, run it behind HTTPS
  and set `HOST=0.0.0.0` and `COOKIE_SECURE=1`.

## Data

Everything is in `data/` (SQLite database + media). Back up that folder. It is not in git.

## Tests

```powershell
npm test
```

They cover monthly date generation, leap years, durations, creating/editing/reordering/deleting
chapters, sealed upcoming chapters, uploads and duplicate detection, private media access,
memory attachment, the countdown target, reflections, and admin-vs-her permissions.

### Trying it with test data

`node scripts/seed-preview.js` builds a separate **TEST** database in `.preview-data/`
(labelled TEST, with throwaway logins in `.preview-data/test-accounts.json`). Run it with
`node server.js --data=.preview-data --port=4322`. Your real `data/` is never touched.

## Files

- `server.js` – starts the site.
- `src/app.js` – all web routes and permission rules.
- `src/db.js` – database tables.
- `src/auth.js` – passwords and sessions.
- `src/dates.js` – calendar maths (shared with the browser).
- `public/` – the pages: `js/journey.js` (timeline + chapters), `js/admin.js`, `js/memories.js`, `css/style.css`.
- `tests/` – automated tests.
