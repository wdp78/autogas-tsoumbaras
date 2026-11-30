// Booking form → email (via Resend, https://resend.com).
// Env (Vercel → Settings → Environment Variables):
//   RESEND_API_KEY  — API key from Resend (secret)
//   BOOKING_TO      — where requests are delivered, e.g. autogas.tsoumbaras@gmail.com
//   BOOKING_FROM    — optional sender, e.g. "AutoGas Tsoumbaras <site@autogastsoumbaras.gr>" (domain must be verified in Resend)
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clip = (s, n) => String(s ?? '').trim().slice(0, n);

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ ok: false }); }
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};

  // spam trap: real people never fill this hidden field
  if (b.company) return res.status(200).json({ ok: true });

  const f = {
    name: clip(b.name, 120), phone: clip(b.phone, 40), email: clip(b.email, 160), car: clip(b.car, 160),
    service: clip(b.serviceLabel || b.service, 160), date: clip(b.date, 20), time: clip(b.time, 60), message: clip(b.message, 3000),
  };
  if (!f.name || f.phone.replace(/\D/g, '').length < 10 || !b.consent) return res.status(400).json({ ok: false, error: 'invalid' });
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) f.email = '';

  const key = process.env.RESEND_API_KEY, to = process.env.BOOKING_TO;
  if (!key || !to) return res.status(503).json({ ok: false, error: 'not-configured' });

  const rows = [['Ονοματεπώνυμο', f.name], ['Τηλέφωνο', f.phone], ['E-mail', f.email], ['Αυτοκίνητο', f.car], ['Υπηρεσία', f.service], ['Ημέρα', f.date], ['Ώρα', f.time], ['Μήνυμα', f.message]].filter(r => r[1]);
  const html = `<div style="font:15px/1.5 system-ui,Segoe UI,Arial;color:#111">
  <h2 style="margin:0 0 12px">Νέο αίτημα ραντεβού</h2>
  <table cellpadding="8" style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="background:#f4f2ee;font-weight:600;vertical-align:top">${k}</td><td style="white-space:pre-wrap">${esc(v)}</td></tr>`).join('')}</table>
  <p style="margin-top:16px"><a href="tel:${esc(f.phone.replace(/[^\d+]/g, ''))}" style="background:#e32b2b;color:#fff;padding:10px 16px;border-radius:999px;text-decoration:none">Κλήση ${esc(f.phone)}</a></p>
  <p style="color:#777;font-size:12px">Από τη φόρμα του autogastsoumbaras.gr</p></div>`;
  const text = rows.map(([k, v]) => `${k}: ${v}`).join('\n');

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.BOOKING_FROM || 'AutoGas Tsoumbaras <onboarding@resend.dev>',
        to: to.split(',').map(s => s.trim()).filter(Boolean),
        reply_to: f.email || undefined,
        subject: `Ραντεβού: ${f.name}${f.service ? ' · ' + f.service : ''}`,
        html, text,
      }),
    });
    if (!r.ok) { console.error('resend', r.status, await r.text()); return res.status(502).json({ ok: false, error: 'send-failed' }); }
    const sent = await r.json().catch(() => ({}));
    // log the Resend id + masked recipients so a delivery can be looked up in the Resend dashboard
    const mask = a => a.replace(/^(.{2})[^@]*(@.*)$/, '$1***$2');
    console.log('booking sent', { resendId: sent.id, to: to.split(',').map(s => mask(s.trim())) });
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ ok: false, error: 'send-failed' });
  }
}
