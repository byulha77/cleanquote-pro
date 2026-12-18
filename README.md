# CleanQuote Pro

**Instant, accurate cleaning quotes for solo house cleaners, maid services and Airbnb turnover cleaners — with branded PDF invoices and a simple client CRM. 100% offline, no account, no subscription.**

A mobile-first PWA. Open it on a phone, price a job in about 20 seconds, tap **Copy text quote**, and paste it straight into a text message to the homeowner.

---

## What's in this folder

| File | Purpose |
| --- | --- |
| `index.html` | The whole app shell (4 tabs: Quote, Invoice, Clients, Settings) |
| `styles.css` | Design system — slate/emerald/white, big tap targets, print stylesheet |
| `app.js` | Pricing engine, quote/invoice rendering, CRM, license check, backup |
| `db.js` | Storage layer — IndexedDB first, `localStorage` fallback |
| `manifest.json` | PWA manifest (installable, standalone, theme color) |
| `sw.js` | Service worker — offline caching of the app shell |
| `icon-192.png`, `icon-512.png` | App icons (also used as maskable icon) |
| `icon-180.png` | Apple touch icon (extra, used for “Add to Home Screen” on iOS) |
| `og-image.png` | 1200×630 social share card (Open Graph / Twitter) |
| `robots.txt`, `sitemap.xml` | Search engine crawl and sitemap for the GitHub Pages URL (app + pricing guide) |
| `guide/index.html`, `guide/guide.css` | SEO pricing guide: *How Much to Charge for House Cleaning* — 2026 rates, multipliers, $45–$60/hr examples, free cleaning invoice template, FAQ + Article/Breadcrumb/FAQPage JSON-LD |
| `mockups/` | Marketing screenshots + a sample printed invoice PDF |
| `LAUNCH_COPY.md` | Gumroad, Etsy and Reddit/Facebook copy, ready to paste |

There is **no build step and no dependency**. It is static HTML/CSS/JS.

---

## Run it

```bash
# any static server works
cd cleanquote-pro
python3 -m http.server 8000
# → http://localhost:8000
```

Opening `index.html` directly with `file://` also works, except the service worker (offline install) — that needs `http(s)://`.

### Deploy free (HTTPS is required for install + service worker)

Any of these gives you a free HTTPS URL in under two minutes:

- **Netlify Drop** — drag the `cleanquote-pro` folder onto https://app.netlify.com/drop
- **Cloudflare Pages** — "Upload assets", drop the folder
- **GitHub Pages** — push the folder to a repo, Settings → Pages → deploy from branch
- **Vercel** — `vercel` CLI, no framework preset

After deploying, open the URL on an iPhone (Safari → Share → Add to Home Screen) and on Android (Chrome → ⋮ → Install app). Both then launch full-screen and work with no signal.

---

## How the pricing engine works

All amounts are whole dollars, rounded per line, so the itemized quote always adds up exactly. Order of operations:

1. **Base**
   `baseFee + bedrooms × perBedroom + bathrooms × perBathroom + sqft × perSqft`
   Defaults: `$35 + $15/bed + $20/bath + $0.05/sq ft`
   → 3 bed / 2 bath / 1,800 sq ft = **$210**
2. **Service multiplier**
   Standard ×1.00 · Airbnb turnover ×1.15 · Deep ×1.35 · Move-in/out ×1.55
3. **Condition multiplier**
   Light ×0.90 · Average ×1.00 · Heavy ×1.20
4. **Minimum job price** — the service line never goes below `minimum job` (default $99)
5. **Add-ons** — flat dollars: inside fridge $35, inside oven $35, interior windows $45, laundry $30, pet hair $25, baseboards & blinds $40
6. **Frequency discount** — applied to subtotal (services + add-ons): weekly −15%, bi-weekly −10%, monthly −5%, one-time 0
7. **Estimate** — `hours = (1.2 + 0.45·bed + 0.55·bath + 0.6·sqft/1000) × service × condition`, and an **effective $/hr** line so the owner can sanity-check the price against their hourly target

Every rate in step 1 and 4 is editable on the Quote tab (**Your pricing**). Add-on prices are editable in **Settings → Add-on prices**. Nothing is hard-coded to a market: the defaults are a US average starting point.

Worked example (used in the mockups): deep clean, 3 bed / 2 bath / 1,850 sq ft, average condition, fridge + oven + pet hair, bi-weekly.
`base 212.50 → ×1.35 = 287`, `+ add-ons 95 = 382`, `−10% = −38` → **$344 per visit**, about 6.4 hours, $53.75/hr.

---

## Free vs Pro

| | Free | Pro ($14.99 one-time) |
| --- | --- | --- |
| Instant quote calculator, all inputs | ✅ | ✅ |
| Itemized quote card + Copy text quote | ✅ | ✅ |
| Editable rates and add-on prices | ✅ | ✅ |
| PDF invoice / estimate + Print / Save PDF | ✅ 5 a month, short watermark | ✅ unlimited, no watermark |
| Saved clients — gate codes, pet notes, job history, Draft/Sent/Paid | ✅ up to 3 clients | ✅ unlimited |
| Logo upload, payment instructions, invoice numbers, tax, due dates | ✅ | ✅ |
| JSON backup & restore | 🔒 | ✅ |

Since v1.0.4 the free plan opens the Invoice and Clients tabs, so people can try a real PDF invoice before paying — the short “CleanQuote Free” watermark is the main reason to upgrade. Free limits: 3 clients, 5 PDF invoices per calendar month. The counter lives on the device (IndexedDB); the monthly count resets on the 1st, and clearing browser data resets it too (no server). Free mode shows a short upgrade banner on the Invoice and Clients tabs and an upgrade bar on the Quote tab.

### License keys

Pro license keys are issued through Gumroad after purchase: your key (`CQP-XXXX-XXXX-XXXX`) arrives with the receipt, and pasting it in **Settings → Pro license** unlocks Pro on that device. Verification happens offline — no server, no account, works on a plane.

**Honest limitation:** the check is client-side. Someone technical could bypass it. For a $14.99 tool that trade-off buys “no server, works offline forever, zero running cost” — worth stating plainly rather than pretending otherwise.

---

## Branding & Gumroad wiring

1. The live Gumroad links are already wired in (v1.0.1):
   - Pro ($14.99) — `https://wnstn37.gumroad.com/l/cleanquote-pro`
   - Done-For-You Setup ($149) — `https://wnstn37.gumroad.com/l/cleanquote-pro-setup`

   The $14.99 buttons open the upgrade sheet, whose “Buy on Gumroad” link uses the Pro URL; the two $149 links point at the setup product. Both constants sit at the top of `app.js` (`GUMROAD_URL`, `GUMROAD_SETUP_URL`) and the same URLs appear in `index.html`.
2. On Gumroad, create two products: **CleanQuote Pro — $14.99** and **CleanQuote Pro + Done-For-You Setup — $149**. Copy is in `LAUNCH_COPY.md`.
3. Deliver the app as either (a) the deployed URL plus a license key in the receipt note, or (b) the zip of this folder plus the key. The key is what unlocks Pro.
4. Optional: Gumroad can generate a unique license key per sale. Because the app checks a checksum offline, either hand out one shared key per product tier, or use Gumroad's key as the *proof* and keep the app key fixed — simplest is a single `CQP-…` key per tier, rotated every few months.

---

## Data, backup, privacy

- All business settings, clients, quotes and the logo live in **IndexedDB** on the device. Nothing is sent anywhere; there is no backend, no analytics, no fonts or scripts from a CDN.
- iOS Safari can purge site storage after ~7 days of not opening the site, which is exactly why this app does **not** store business data in `localStorage` alone, and why **Export backup (.json)** is one tap away in Settings.
- `db.js` falls back to `localStorage` only if IndexedDB is blocked (private mode, locked-down browser) — it does not crash, and Settings shows which one is in use.
- Import replaces everything on the device after a confirmation, then reloads. Export includes `settings`, `clients` and `quotes`.
- The logo is resized to max 320 px and stored as a data URL, so it travels inside the backup file.

---

## Print / PDF

- **Print / Save PDF** fills a print-only copy of the invoice, hides all app chrome via `@media print`, and calls the phone's print sheet. iOS: “Save as PDF”. Android Chrome: “Save as PDF” in the print dialog.
- `@page { size: Letter; margin: 0.5in }` — one page for a normal job. The document title is set to `INV-1042 - Client Name` so the saved PDF is named sensibly.
- `mockups/invoice-sample.pdf` is a real capture from this build.

---

## Verification (this build)

Tested with Playwright (Chromium) against a local HTTP server — mobile 390×844 @3x, 320 px, and tablet 1024×1366.

- **v1.0.4 lock line: 64/64 checks passed, 0 console errors, 0 page errors.** Regression suite: 45/45 checks passed.
- **Guide page (v1.0.3): 49/49 checks passed** — meta/OG/Twitter/canonical, JSON-LD (Article, BreadcrumbList, FAQPage matching visible FAQ), keyword counts, all CTAs → `../index.html`, anchor targets, copy-template button, print buttons, 390 / 320 / 1024 px overflow, app ⇄ guide navigation, SW cache `cleanquote-v1.0.3` with guide assets, offline app + offline guide loads, 0 console/page errors.
- Free mode (v1.0.4 lock line): calculator and text quote unlimited; Invoice tab opens with a “CleanQuote Free” watermark and 5 PDF invoices per month; Clients tab caps at 3 clients; the 6th print opens the upgrade sheet; at 4th client the add button opens the upgrade sheet; JSON export opens the upgrade sheet. Pro license removes watermark + limits.
- Quote math verified against an independent implementation for 13 scenarios: all four service types, three conditions, add-ons, all four frequencies, the $99 minimum, and a 6 bed / 5 bath / 6,000 sq ft move-out with every add-on (`$1,009`).
- Itemized lines re-added on every scenario to confirm they equal the headline total (no rounding drift).
- Free mode: upgrade bar + Gumroad CTA present on the Quote tab.
- Free-plan counters: usage saved in `settings.usage` (IndexedDB), survives reload, resets when the calendar month changes; 6th print / 4th client open the upgrade sheet.
- IndexedDB: branding, logo and 2 clients survive a reload; a valid license key unlocks Pro.
- Invoice: client selection, 8.25% tax, and total verified against the expected value ($372.38 for the mockup job).
- Save to job history → mark Paid → “Collected” stat updates.
- JSON export produces a valid backup (2 clients, 1 job); wipe → import restores both.
- Invalid key rejected, valid key unlocks Pro; deactivating brings the watermark and free-plan limits back and shows the upgrade bar again.
- Offline: with the service worker installed and the network cut, a reload still boots the app and shows the saved quote.
- No horizontal overflow at 390 px or 320 px; print media hides app chrome.

Screenshots: `mockups/01-quote-mobile.png`, `02-quote-card.png`, `03-invoice-mobile.png`, `04-invoice-preview.png`, `05-clients-mobile.png`, `06-tablet-overview.png`, `07-hero-4up.png` (four-panel listing hero), plus `invoice-sample.pdf`.

---

## SEO content: house cleaning pricing guide (v1.0.3)

- **`guide/index.html`** (live at `https://byulha77.github.io/cleanquote-pro/guide/`) targets `how much to charge for house cleaning`, `house cleaning pricing guide` and `free cleaning invoice template`.
- Content: quick answer, 2026 market rates (Angi, Thumbtack, HomeAdvisor, Jobber — cited with links), the CleanQuote recommended rate card and add-on prices, deep / move-out / Airbnb and condition multipliers, recurring discounts, worked $/hr examples (including the $344 → $53.75/hr deep clean), a copy-paste text invoice template, a printable blank invoice (print stylesheet), FAQ, and Article + BreadcrumbList + FAQPage JSON-LD.
- Every CTA reads **“Try our Free Cleaning Quote Calculator →”** and links to `../index.html`. The app links back from the Quote tab (FAQ heading link + promo card under the FAQ).
- `sitemap.xml` lists both `/` and `/guide/`. `sw.js` `cleanquote-v1.0.3` pre-caches the guide and keeps the app shell and guide cache keys separate during navigation, so a guide visit can never overwrite the cached app shell.

## SEO & social sharing (v1.0.2 / v1.0.3)

- **Title / description** target `house cleaning quote calculator`, `free cleaning estimate app` and `maid service invoice generator`.
- **Open Graph + Twitter Card** (`og:title`, `og:description`, `og:image` = `og-image.png` 1200×630, `twitter:card=summary_large_image`) plus a canonical URL.
- **Structured data** in `index.html`: `WebApplication` (free + $14.99 Pro offers) and `FAQPage` JSON-LD that mirrors the on-page FAQ text.
- **On-page FAQ**: seven collapsed `<details>` items at the bottom of the Quote tab, below the calculator and upgrade bar, so the free tool stays above the fold on mobile.
- `robots.txt` allows all crawlers and points to `sitemap.xml`. If you move to a custom domain, update the absolute URLs in `index.html`, `robots.txt`, `sitemap.xml` and `sw.js`.
- Release checklist: bump `CACHE_VERSION` in `sw.js` on every change to the shell.

---

## Customizing

- **Rates / add-ons** — in-app (Settings), no code needed.
- **Colors** — `:root` block at the top of `styles.css` (`--emerald`, `--ink`, `--bg`).
- **Labels** — `SERVICES`, `CONDITIONS`, `FREQUENCIES`, `ADDON_META` at the top of `app.js`.
- **More services** — add an entry to `SERVICES` with a `mult`; the UI chips live in `index.html` (`#serviceGroup`).
- **Cache busting on release** — bump `CACHE_VERSION` in `sw.js` so installed copies fetch the new files.

## Known limits (v1)

- Single device, no sync — that is the point (privacy + $0 running cost). Move data with backup/restore.
- The PDF is produced through the browser print pipeline, not a PDF library: pixel-perfect, but pagination beyond ~25 line items is left to the browser.
- No photo attachments or recurring-invoice automation yet; those are natural v2 additions.
