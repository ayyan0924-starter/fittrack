# MyFitnessTracker

A personal fitness tracker that runs as an installable, offline web app (PWA) on iPhone.
No backend, no account, no tracking. Everything is stored on your phone in IndexedDB.

## Features

- **Exercise library**: exercises grouped by muscle group (Chest, Back, Shoulders, Biceps, Triceps,
  Legs (including calves), Core; groups can be renamed, reordered, added and deleted). Each exercise has one
  primary muscle group and its own weight unit: **kg**, **plates** (total plates in the stack),
  **full stack + extra plates** or **full stack − plates** (plates removed; fewer removed = heavier).
  Units are never converted or mixed. Exercises with logs can't be deleted.
- **Log**: gym sets picked from the library, with reps and weight that can differ set by set (or
  "same for all sets"); walks/runs (km, duration, pace, optional calories); daily steps; custom
  activities. You can log for any past date. Every entry can be edited or deleted.
- **PRs**: heaviest weight, then most reps at that weight, per exercise and unit. You can enter a
  PR by hand; it stays until a later log beats it.
- **Goals**: daily, weekly (Mon–Sun) or monthly targets for a muscle group's sets, an exercise
  (sets × reps × weight, the same for every set or set by set), all sets, distance, duration,
  calories, steps, gym days or active days. A set counts when its reps and weight are at or above
  the target. Sets count toward both the exercise and its muscle group. Changing or deleting a
  goal applies from today; past days keep the goal they had.
- **Week plan**: give each weekday one or more of Push, Pull, Legs, Upper, Lower, muscle groups (Chest, Back, Shoulders, …), Cardio, your own day types or Rest, with
  planned muscle groups, exercises or cardio. Change a single date without touching the schedule.
- **Templates**: create, edit, duplicate and delete workout templates; apply one to any date
  (replace or add) or load it into a weekday. Editing a template never changes past days.
- **Calendar & day view**: past and future dates, each day type in its own colour *and* label,
  with planned (outline), completed (✓ filled), partly done (◐ half-filled) and missed (✕ dashed). Past days can be relabelled (Set day type) without changing their targets.
  Tap any date to see its plan, its goals as they were that day (target · done · remaining) and its log.
- **Body**: current and goal weight; measurements in cm with dated history.
- **Home**: today's plan; a progress dashboard for today / this week / this month split into Gym (sets per muscle group), Cardio (km and time per activity) and Steps, with active days and a comparison to the same point last period; goal rings; streaks; calendar.
- **Stats**: charts for weight, measurements, distance, sets, steps and top weight per exercise
  (in that exercise's unit only), with filters and history tables.
- **Settings**: light/dark/system theme, JSON backup and restore (all data, including the library,
  plans and templates), CSV export.

## Publish on GitHub Pages

1. Sign in at github.com and create a **new repository**, e.g. `fittrack`. It can be public, or
   private if your plan includes Pages for private repos.
2. Upload the files. Either:
   - **Web:** in the new repo click **Add file → Upload files**, drag in *the contents* of this
     folder (`index.html`, `sw.js`, `manifest.webmanifest`, `.nojekyll`, `css/`, `js/`, `icons/`,
     `tests/`, `README.md`), then **Commit changes**; or
   - **Git:** `git remote add origin https://github.com/<you>/fittrack.git && git push -u origin main`
3. In the repo go to **Settings → Pages**. Under *Build and deployment* choose
   **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
4. Wait a minute or two. The site appears at `https://<you>.github.io/fittrack/`.

## Add to your iPhone Home Screen

1. Open the URL in **Safari**. Installing must be done from Safari, not from Chrome or an in-app browser.
2. Tap **Share** (the square with an up arrow) → **Add to Home Screen**. Check that
   **Open as Web App** is on if you see that switch, then tap **Add**.
3. Launch MyFitnessTracker from its Home Screen icon. It opens full screen and works in airplane mode.

## Your data

- Data lives only on this phone, inside the Home Screen app. Safari and the Home Screen app
  keep **separate** storage, so always log from the icon.
- **Back up regularly:** Settings → *Export backup (JSON)* → *Save to Files* (e.g. iCloud Drive).
  The Home screen reminds you when you haven't backed up for 14 days.
- Deleting the Home Screen icon **deletes its data**. Export first.
- To move to a new phone: export on the old one, install on the new one, then Settings → *Import backup*.
- Upgrading from v1/v2 converts your data automatically (old backups too). Before converting, the app
  keeps a copy of the old data on the phone. Old exercise names land in an *Unassigned* group; the
  Exercises screen asks you to pick a muscle group for each.

## Updating the app

After changing any file, bump `VERSION` in `sw.js` (e.g. `fittrack-v4`) and push.
Tag each release (`git tag v4`) so `tests/sw-update.test.cjs` can test upgrading from the previous one.
Next time the app opens online it downloads the update and shows *“A new version is ready — tap to reload”*.

## Development

No build step. Serve the folder with any static server, e.g. `python3 -m http.server`.
Tests (Node 18+ with Playwright + Chromium): `bash tests/run-all.sh`.
