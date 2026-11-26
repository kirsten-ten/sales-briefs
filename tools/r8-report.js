// What R8 will do each morning: turn brief events into one line per person.
//
// Everyone gives name + email at the gate on each new device, so every identified view
// belongs to a "Gate Submitted" (visitor token -> name, email, via_token).
//   - email matches a recap recipient (recipients.json) -> that recipient
//   - any other email -> forwarded by whoever owns the link they came in on
//   - the same email on several devices -> one person
// Here events come from the local log; in production from Mixpanel through the connector.
//   node tools/r8-report.js [--json]
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data');
const recipients = JSON.parse(fs.readFileSync(path.join(DATA, 'recipients.json'), 'utf8'));
const events = fs.readFileSync(path.join(DATA, 'mixpanel-events.jsonl'), 'utf8').trim().split('\n').filter(Boolean)
  .map((l) => JSON.parse(l)).filter((e) => e.kind === 'event');
const SCANNER_UA = /(bot|crawler|spider|preview|scanner|safelinks|mimecast|proofpoint|barracuda)/i;

const people = {};      // email -> person
const tokenEmail = {};  // any token (recap or device) -> email
for (const r of recipients) {
  people[r.email] = { name: r.name, email: r.email, source: 'recap', via: null };
  tokenEmail[r.token] = r.email;
}
const submits = events.filter((e) => e.item.event === 'Gate Submitted').map((e) => e.item.properties);
for (const p of submits) tokenEmail[p.visitor_token] = String(p.email).toLowerCase();
for (const p of submits) {
  const email = String(p.email).toLowerCase();
  if (!people[email]) people[email] = { name: p.name, email, source: p.via_token ? 'forward' : 'no link', via: p.via_token };
}
const nameOfToken = (t) => (tokenEmail[t] && people[tokenEmail[t]] ? people[tokenEmail[t]].name : t ? `unknown link ${t}` : null);

const stats = {};
const gate = {}; // via token ('' = no link) -> {shown, passed}
for (const { ua, item } of events) {
  if (SCANNER_UA.test(ua)) continue;
  const p = item.properties || {};
  const via = p.via_token || '';
  if (item.event === 'Gate Shown') { (gate[via] = gate[via] || { shown: 0, passed: 0 }).shown++; continue; }
  if (item.event === 'Gate Submitted') { (gate[via] = gate[via] || { shown: 0, passed: 0 }).passed++; continue; }
  const email = tokenEmail[p.visitor_token];
  if (!email) continue;
  const s = (stats[email] = stats[email] || { views: 0, seconds: 0, sections: new Set(), devices: new Set() });
  if (item.event === 'Brief Viewed') { s.views++; s.devices.add(p.device); }
  if (item.event === 'Section Viewed') s.sections.add(p.section);
  if (item.event === 'Brief Left') s.seconds += p.seconds_on_page || 0;
}

const out = Object.entries(stats).map(([email, s]) => {
  const person = people[email];
  return {
    name: person.name, email, source: person.source,
    forwarded_by: person.source === 'forward' ? nameOfToken(person.via) : null,
    views: s.views, devices: s.devices.size, seconds: s.seconds, sections: [...s.sections],
  };
});
const left = Object.entries(gate).map(([t, g]) => ({ via: t ? nameOfToken(t) : 'no personal link', count: g.shown - g.passed })).filter((x) => x.count > 0);

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ people: out, gate_left: left }, null, 2));
} else {
  for (const p of out) {
    const how = p.forwarded_by ? ` (forwarded by ${p.forwarded_by})` : p.source === 'no link' ? ' (no personal link)' : '';
    console.log(`- ${p.name}${how}: ${p.views} view(s) on ${p.devices} device(s), ${p.seconds}s, read ${p.sections.join(', ') || 'nothing past the top'}`);
  }
  for (const a of left) console.log(`- Someone opened ${a.via === 'no personal link' ? 'the page without a personal link' : `${a.via}'s link`} and left at the form (${a.count}x)`);
}
