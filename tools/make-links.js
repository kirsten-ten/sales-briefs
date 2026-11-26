// What R17 will do when it drafts the recap: one token per external recipient.
//   node tools/make-links.js <brief> <baseUrl> '<json array of {name,email,role}>'
// Writes one entry per recipient to data/recipients.json (in production: the sales repo,
// accounts/<slug>/assets/briefs/post-demo/recipients.json). Nothing is published with the page.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function newToken() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  return [...crypto.randomBytes(8)].map((b) => alphabet[b % alphabet.length]).join('');
}

const [brief, base, peopleJson] = process.argv.slice(2);
const ROOT = path.join(__dirname, '..');
const recFile = path.join(ROOT, 'data', 'recipients.json');
fs.mkdirSync(path.dirname(recFile), { recursive: true });
const recipients = fs.existsSync(recFile) ? JSON.parse(fs.readFileSync(recFile, 'utf8')) : [];

const out = [];
for (const p of JSON.parse(peopleJson)) {
  let token;
  do { token = newToken(); } while (recipients.some((r) => r.token === token));
  const entry = { token, brief, name: p.name, email: p.email.toLowerCase(), role: p.role || null,
    hubspot_contact_id: p.hubspot_contact_id || null, source: 'recap', invited_by: null, created: new Date().toISOString() };
  recipients.push(entry);
  out.push({ ...entry, link: `${base}/${brief}/?r=${token}` });
}
fs.writeFileSync(recFile, JSON.stringify(recipients, null, 2));
console.log(JSON.stringify(out, null, 2));
