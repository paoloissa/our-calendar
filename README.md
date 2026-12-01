# Our Calendar

Shared calendar for Paolo and Taline, installable on both phones.

- **App:** served by GitHub Pages from this repo's root.
- **Notifications:** `.github/workflows/notify.yml` runs `notifier/notify.js` every ~5 minutes. It sends reminders before plans, a summary at 8:00 Beirut time, and an alert to the other person when a plan is added, changed or removed.
- **Data:** Firebase (project `our-calendar-28241`, free Spark plan). Firestore rules restrict access to the two accounts.
- **Secret:** `FIREBASE_SERVICE_ACCOUNT` (repo secret) holds the Firebase service account JSON.
