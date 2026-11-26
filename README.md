# Brief tracking test (GitHub Pages + Mixpanel, no server)

Post-demo briefs as static pages on GitHub Pages, with named view tracking and a
forward gate, all in the visitor's browser. Data goes to Mixpanel. No AWS, no server.
The customer ("Acme Robotics") and the people in the test are fictional.

## How it works

- **Personal link per recipient:** `<site>/<brief>/?r=<token>`. The token is random; who it
  belongs to is kept only in the sales repo's `recipients.json`. Nothing about any person is
  published with the page.
- **First open on any device:** everyone, the recipient included, gives name and work email
  once. The browser makes a token for that device and sends name, email and the link they
  came in on (`via_token`) to Mixpanel. Later visits on that device open straight away.
- **Events:** `Brief Viewed`, `Section Viewed`, `Brief Left` (seconds, scroll),
  `Gate Shown`, `Gate Submitted`, each with `brief` and `visitor_token`
  (`token` is reserved by Mixpanel).
- **R8** matches emails: the recipient's own email = the recipient; any other email =
  forwarded by whoever owns the link they used; the same email on several devices = one person.

## Layout

- `docs/` is the GitHub Pages site (Settings → Pages → Deploy from branch `main`, folder `/docs`).
  The Pages site must stay **public**; the repo itself can be private.
- `docs/<brief>/index.html` is one brief. `docs/northwind-mobility-7e3b91/` is a test brief on the real brief design with a fictional customer. `docs/assets/` holds the tracking script and Mixpanel.
- `tools/make-links.js` makes personal links (R17). `tools/r8-report.js` is the R8 report.
- `test/e2e.js` drives Chromium through the visitor scenarios.

## Run the test

```bash
npm install
node test/e2e.js                      # local only, nothing leaves the machine
NODE_USE_ENV_PROXY=1 MP_TOKEN=<test project token> MP_FORWARD=https://api-js.mixpanel.com node test/e2e.js
```

`server/local-server.js` plays GitHub Pages. In the test only, it relays the browser's
Mixpanel calls (the sandbox browser cannot reach Mixpanel itself); on GitHub Pages the
page calls Mixpanel directly and nothing else is involved.

## Known limits

1. **The recipient fills in the form too,** once per device.
2. **Ad blockers drop events** from visitors who run them; those visits are missing, not wrong.
3. **The gate blurs the page; it does not hide it.** The text is in the page source.
4. **The GitHub Pages site must stay public** (the repo can be private). A private Pages
   site requires a GitHub login, which leads do not have.
5. **Mixpanel connector:** an `equals` filter on `brief` returned partial rows in testing;
   breaking down by `brief` returns everything. R8 should use breakdowns.
