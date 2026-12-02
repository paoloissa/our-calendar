// Our Calendar notification engine. GitHub Actions runs this every ~5 minutes.
// 1) Reminders before plans  2) 8:00 morning summary  3) "Taline added a plan" style alerts
const admin = require('firebase-admin');

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = admin.firestore();
const { FieldValue } = admin.firestore;

const [owner, repo] = (process.env.GITHUB_REPOSITORY || '/').split('/');
const APP_URL = process.env.APP_URL || `https://${owner.toLowerCase()}.github.io/${repo}/`;
const TZ = 'Asia/Beirut';
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function localNow(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).map(x => [x.type, x.value]));
  return { iso: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, wall: Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) };
}
const toUTC = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const isoAdd = (iso, n) => { const d = toUTC(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nice = iso => { const d = toUTC(iso); return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MO[d.getUTCMonth()]}`; };
function occurs(e, ds) {
  if (!e || typeof e.d !== 'string' || e.x) return false;
  if (ds === e.d) return true;
  if (!e.r || ds < e.d || (e.re && ds > e.re)) return false;
  const a = toUTC(e.d), b = toUTC(ds), n = Math.max(1, Number(e.ri) || 1);
  const days = Math.round((b - a) / 864e5);
  if (e.r === 'daily') return days % n === 0;
  if (e.r === 'weekly') {
    if (Array.isArray(e.wd) && e.wd.length) {
      if (!e.wd.includes(b.getUTCDay())) return false;
      const mon = x => { const y = new Date(x); y.setUTCDate(y.getUTCDate() - (y.getUTCDay() + 6) % 7); return y; };
      return Math.round((mon(b) - mon(a)) / (7 * 864e5)) % n === 0;
    }
    return days % (7 * n) === 0;
  }
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  if (e.r === 'monthly') return a.getUTCDate() === b.getUTCDate() && months % n === 0;
  if (e.r === 'yearly') return a.getUTCDate() === b.getUTCDate() && a.getUTCMonth() === b.getUTCMonth() && (months / 12) % n === 0;
  return false;
}
const targets = w => (w === 'a' || w === 'b') ? [w] : ['a', 'b'];
const once = async key => { try { await db.doc(`sent/${key}`).create({ at: Date.now() }); return true; } catch { return false; } };

async function send(whos, title, body, tag) {
  const snap = await db.collection('users').where('who', 'in', whos).get();
  const list = [];
  snap.forEach(d => (d.data().tokens || []).forEach(t => list.push({ t, ref: d.ref })));
  console.log(`→ ${whos.join('+')} (${list.length} device${list.length === 1 ? '' : 's'}): ${title} — ${body}`);
  if (!list.length) return;
  const res = await admin.messaging().sendEachForMulticast({
    tokens: list.map(x => x.t),
    notification: { title, body },
    webpush: { notification: { icon: APP_URL + 'icon-192.png', badge: APP_URL + 'icon-192.png', tag }, fcmOptions: { link: APP_URL } }
  });
  await Promise.all(res.responses.map((r, i) => {
    const code = r.error && r.error.code;
    if (r.error) console.log('  failed:', code);
    if (['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument'].includes(code)) {
      return list[i].ref.update({ tokens: FieldValue.arrayRemove(list[i].t) }).catch(() => {});
    }
    return null;
  }));
}
const lead = rm => {
  if (rm === 0) return 'Starting now';
  if (rm === 1440) return 'Tomorrow';
  if (rm === 10080) return 'In 1 week';
  if (rm >= 1440) return `In ${Math.round(rm / 1440)} days`;
  if (rm >= 60) return `In ${rm / 60} hour${rm === 60 ? '' : 's'}`;
  return `In ${rm} min`;
};
const spanDays = e => (e.de && typeof e.de === 'string' && e.de > e.d) ? Math.round((toUTC(e.de) - toUTC(e.d)) / 864e5) : 0;
const timeTxt = e => spanDays(e) ? `${e.tm} → ${nice(isoAdd(e.d, spanDays(e)))}${e.te ? ' ' + e.te : ''}` : (e.te ? `${e.tm}–${e.te}` : e.tm);
const covers = (e, ds) => { for (let k = 0; k <= spanDays(e); k++) if (occurs(e, isoAdd(ds, -k))) return k; return -1; };

async function main() {
  const now = localNow();
  const couple = await db.doc('meta/couple').get();
  const cv = couple.exists ? couple.data() : {};
  const n = { a: cv.a || 'Paolo', b: cv.b || 'Taline', us: 'Both of you' };
  const docs = (await db.collection('events').get()).docs;
  const events = docs.map(d => ({ id: d.id, ref: d.ref, ...d.data() }));

  // 1) Reminders — 30 min look-back covers late GitHub runs; "sent" docs stop repeats
  for (const e of events) {
    if (!e.tm || e.x) continue;
    const rms = [...new Set([Number.isFinite(e.rm) ? e.rm : 60, Number.isFinite(e.rm2) ? e.rm2 : -1])].filter(x => x >= 0);
    for (const rm of rms) for (let k = 0; k <= 8; k++) {
      const ds = isoAdd(now.iso, k);
      if (!occurs(e, ds)) continue;
      const [y, m, d] = ds.split('-').map(Number);
      const [hh, mm] = String(e.tm).split(':').map(Number);
      const fire = Date.UTC(y, m - 1, d, hh, mm) - rm * 60000;
      if (fire > now.wall || fire <= now.wall - 30 * 60000) continue;
      if (!(await once(`r_${e.id}_${ds}_${rm}`))) continue;
      await send(targets(e.w), String(e.t || 'Plan'), `${lead(rm)} · ${timeTxt(e)}${ds === now.iso ? '' : ' ' + nice(ds)} · ${n[e.w] || n.us}`, `r-${e.id}`);
    }
  }

  // 2) Morning summary — first run after 08:00
  if (now.hour >= 8 && now.hour < 12) {
    const today = events.filter(e => covers(e, now.iso) >= 0);
    for (const who of ['a', 'b']) {
      const mine = today.filter(e => e.w === who || e.w === 'us' || !e.w).sort((x, y) => String(x.tm || '').localeCompare(String(y.tm || '')));
      if (!mine.length || !(await once(`m_${now.iso}_${who}`))) continue;
      await send([who], `Today: ${mine.length} plan${mine.length > 1 ? 's' : ''}`, mine.map(e => covers(e, now.iso) > 0 ? `${e.t} (ongoing${e.te && covers(e, now.iso) === spanDays(e) ? ', ends ' + e.te : ''})` : `${e.tm ? timeTxt(e) : 'All day'} ${e.t}`).join(' · '), 'morning');
    }
  }

  // 3) Change alerts to the other person
  const stateRef = db.doc('meta/notifier');
  const state = await stateRef.get();
  const runStart = Date.now();
  if (state.exists) {
    const since = (state.data().last || runStart) - 10 * 60000;
    for (const e of events.filter(e => (e.at || 0) > since)) {
      const by = e.eb || e.by;
      if (by !== 'a' && by !== 'b') continue;
      const other = by === 'a' ? 'b' : 'a';
      const when = `${nice(e.d)}${e.tm ? ' at ' + e.tm : ''}`;
      if (await once(`c_${e.id}_${e.at}`)) {
        const verb = e.x ? 'removed' : (e.c && e.c === e.at) ? 'added' : 'changed';
        await send([other], `${n[by]} ${verb} a plan`, `${e.t} · ${when}`, `c-${e.id}`);
      }
      if (e.x) await e.ref.delete();
    }
  }
  // Removed plans whose alert already went out
  for (const e of events.filter(e => e.x && (e.at || 0) < runStart - 60 * 60000)) await e.ref.delete();
  await stateRef.set({ last: runStart });

  // Tidy old "sent" markers
  const old = await db.collection('sent').where('at', '<', Date.now() - 7 * 864e5).limit(200).get();
  await Promise.all(old.docs.map(d => d.ref.delete()));
  console.log(`Done: ${events.length} plans checked at ${now.iso} ${String(now.hour).padStart(2, '0')}h Beirut.`);
}

main().then(() => process.exit(0)).catch(err => { console.error(err); process.exit(1); });
