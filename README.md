# FitTrack

A personal fitness tracker that runs as an installable, offline web app (PWA) on iPhone.
No backend, no account, no tracking. Everything is stored on your phone in IndexedDB.

## Features

- **Log**: gym (exercise, sets, reps, weight kg), walks/runs (km, duration, pace), daily steps,
  and your own custom activity types. Every entry can be edited or deleted. Picking an exercise you
  have done before fills in your last sets/reps/weight.
- **Goals**: daily, weekly (Mon–Sun) or monthly targets for sets, km, steps, gym days, duration or
  active days. Distance and duration goals can be limited to one activity, and sets goals to one
  exercise (e.g. 3 sets of bench press today); exercise names match ignoring capitals and extra
  spaces. Progress rings show what is done and what remains.
- **Body**: current and goal weight; current and goal measurements in cm (chest, waist, hips, arms,
  thighs, plus your own). Every entry is kept as dated history.
- **Home**: today / this week / this month progress, streaks, and a calendar of active days.
- **Stats**: charts for weight, measurements, distance, sets, steps, and top weight per exercise.
  Filter by date range, activity and exercise. Includes history tables.
- **Settings**: light/dark/system theme, JSON backup and restore, CSV export.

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
3. Launch FitTrack from its Home Screen icon. It opens full screen and works in airplane mode.

## Your data

- Data lives only on this phone, inside the Home Screen app. Safari and the Home Screen app
  keep **separate** storage, so always log from the icon.
- **Back up regularly:** Settings → *Export backup (JSON)* → *Save to Files* (e.g. iCloud Drive).
  The Home screen reminds you when you haven't backed up for 14 days.
- Deleting the Home Screen icon **deletes its data**. Export first.
- To move to a new phone: export on the old one, install on the new one, then Settings → *Import backup*.

## Updating the app

After changing any file, bump `VERSION` in `sw.js` (e.g. `fittrack-v3`) and push.
Tag each release (`git tag v3`) so `tests/sw-update.test.cjs` can test upgrading from the previous one.
Next time the app opens online it downloads the update and shows *“A new version is ready — tap to reload”*.

## Development

No build step. Serve the folder with any static server, e.g. `python3 -m http.server`.
Tests (Node 18+ with Playwright + Chromium): `bash tests/run-all.sh`.
