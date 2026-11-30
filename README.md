# AutoGas Tsoumbaras — νέο site + CMS

Στατικό, πολύ γρήγορο site (HTML/CSS/JS) με **Decap CMS** για εύκολες αλλαγές από φόρμες στα ελληνικά.

## Εκκίνηση (τοπικά)

```powershell
cd New-Site
npm install      # μόνο την πρώτη φορά
npm run dev
```

- Site: <http://localhost:5174>
- **Διαχείριση (CMS): <http://localhost:5174/admin/>** → «Σύνδεση» (τοπικά δεν ζητάει κωδικό)

Με κάθε «Δημοσίευση» στο CMS το site ξαναχτίζεται αυτόματα (1–2 δευτ.) και η σελίδα ανανεώνεται μόνη της.

## Τι αλλάζει από το CMS

| Ενότητα CMS | Τι περιέχει |
|---|---|
| ⚙️ Στοιχεία επιχείρησης | Τηλέφωνο, email, διεύθυνση, **ωράριο ανά ημέρα** (ενημερώνει και την ένδειξη «Ανοιχτά/Κλειστά»), αριθμοί (25+, 4K+…), μάρκες LPG, κείμενο footer |
| 📄 Σελίδες → Αρχική | **Διαφάνειες hero** (προσθήκη/αφαίρεση/σειρά), όλες οι ενότητες, τιμές υπολογιστή LPG |
| 📄 Σελίδες → υπόλοιπες | Hero εικόνα & τίτλοι κάθε σελίδας, SEO, ομάδα, αξίες, gallery (φωτογραφίες & κατηγορίες), κριτικές, συχνές ερωτήσεις, κείμενα φόρμας, πολιτική απορρήτου |
| 🔧 Υπηρεσίες | Νέα υπηρεσία / επεξεργασία κειμένου, φωτογραφίας, σειράς, κατηγορίας, εικονιδίου |
| 📰 Δουλειές μας | Άρθρα (π.χ. «Εγκατάσταση LPG σε …») με φωτογραφία και κείμενο |

**Μικρά κόλπα στα πεδία κειμένου τίτλων:** νέα γραμμή = αλλαγή γραμμής, `**λέξη**` = κόκκινο χρώμα.
Οι φωτογραφίες ανεβαίνουν σε οποιοδήποτε μέγεθος — το site φτιάχνει αυτόματα ελαφριές εκδόσεις (AVIF/WebP).

## Δομή

```
content/          ← όλο το περιεχόμενο (το αλλάζει το CMS)
  settings/site.json
  pages/*.json, pages/privacy.md
  services/*.md
  posts/*.md
static/           ← αρχεία που αντιγράφονται αυτούσια
  admin/          ← Decap CMS (index.html, config.yml)
  assets/css, js  ← design system & interactivity
  uploads/        ← φωτογραφίες (ανεβαίνουν από το CMS)
src/build.mjs     ← δημιουργεί το site στο dist/
src/dev.mjs       ← τοπικός server + CMS + auto rebuild
dist/             ← το τελικό site (αυτό ανεβαίνει στον server)
```

## Δημοσίευση (όταν εγκριθεί)

Το `dist/` είναι απλά αρχεία — ανεβαίνει οπουδήποτε. Για να δουλεύει **και το CMS online** χρειάζεται:

1. Το `New-Site/` σε ένα (ιδιωτικό) GitHub repository.
2. Hosting που χτίζει αυτόματα: **Netlify** ή **Cloudflare Pages** (δωρεάν) — build command `npm run build`, output `dist`.
3. Σύνδεση χρηστών του CMS: αλλαγή του `backend` στο `static/admin/config.yml` (GitHub OAuth ή Netlify Identity/Git Gateway).
4. Σύνδεση του domain autogastsoumbaras.gr και 301 redirects όπου χρειάζεται (τα URLs είναι ήδη ίδια με το σημερινό site).

## Δημοσίευση

- GitHub: `wdp78/autogas-tsoumbaras` (branch `main`) — συνδεδεμένο με το Vercel project `autogas-tsoumbaras`.
- Κάθε push στο `main` (ή «Δημοσίευση» από το CMS) χτίζει και ανεβάζει αυτόματα το site.

## Ενεργοποίηση CMS & φόρμας στο Vercel

Ο κώδικας είναι έτοιμος (`api/auth.js`, `api/callback.js`, `api/booking.js`). Χρειάζονται μόνο ρυθμίσεις:

**Φόρμα ραντεβού (Resend)**
1. Λογαριασμός στο <https://resend.com> → *API Keys* → *Create API key*.
2. Vercel → project *autogas-tsoumbaras* → *Settings → Environment Variables*:
   - `RESEND_API_KEY` = το κλειδί (Sensitive)
   - `BOOKING_TO` = το email που λαμβάνει τα ραντεβού
   - (αργότερα) `BOOKING_FROM` = π.χ. `AutoGas Tsoumbaras <site@autogastsoumbaras.gr>` αφού επαληθευτεί το domain στο Resend.
     Χωρίς επαλήθευση domain, το Resend στέλνει μόνο στο email του λογαριασμού Resend.

**CMS online (GitHub)**
1. Ιδιωτικό repository στο GitHub με τα περιεχόμενα του `New-Site/` και σύνδεσή του στο Vercel project (*Settings → Git*).
2. GitHub → *Settings → Developer settings → OAuth Apps → New*:
   - Homepage URL: `https://autogastsoumbaras.gr`
   - Authorization callback URL: `https://autogastsoumbaras.gr/api/callback/`
3. Vercel env vars: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` (Sensitive).
4. Repository: `wdp78/autogas-tsoumbaras` (ορισμένο στο `static/admin/config.yml`).
5. Οι συντάκτες χρειάζονται λογαριασμό GitHub με πρόσβαση στο repository.

## Κατάσταση (live)
- Domain: <https://autogastsoumbaras.gr> (DNS στο Cloudflare → Vercel, DNS only). Το `www` κάνει 308 στο κύριο domain.
- CMS: <https://autogastsoumbaras.gr/admin/> (GitHub OAuth App με callback `https://autogastsoumbaras.gr/api/callback/`).
- Φόρμα ραντεβού: Resend, domain επαληθευμένο, αποστολέας `site@autogastsoumbaras.gr` (`BOOKING_FROM`).

## Εκκρεμότητες
- Το MX του domain δείχνει στο `mail.autogastsoumbaras.gr`, που δεν υπάρχει στο DNS — έλεγχος αν χρησιμοποιείται email @autogastsoumbaras.gr.
- Υποβολή `sitemap.xml` στο Google Search Console.
- Τιμές υπολογιστή LPG: ενδεικτικές — επιβεβαίωση από την επιχείρηση (αλλάζουν από το CMS).
- Cookie banner / Google Analytics.
