// Decap CMS → GitHub login (step 2): exchange the code for a token and hand it to the CMS window.
export default async function handler(req, res) {
  const { code, state } = req.query || {};
  const cookieState = /(?:^|;\s*)decap_oauth_state=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1];
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const origin = `https://${host}`;

  const reply = (status, payload) => {
    const msg = `authorization:github:${status}:${JSON.stringify(payload)}`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Set-Cookie', 'decap_oauth_state=; Path=/api; Max-Age=0');
    res.end(`<!doctype html><meta charset="utf-8"><title>Σύνδεση…</title><body style="font:16px system-ui;padding:2rem">Σύνδεση… μπορείτε να κλείσετε αυτό το παράθυρο.
<script>
(function () {
  var origin = ${JSON.stringify(origin)};
  function receive(e) {
    if (e.origin !== origin) return;
    window.opener.postMessage(${JSON.stringify(msg)}, origin);
    window.removeEventListener('message', receive, false);
  }
  window.addEventListener('message', receive, false);
  window.opener && window.opener.postMessage('authorizing:github', origin);
})();
</script></body>`);
  };

  if (!code || !state || state !== cookieState) return reply('error', { message: 'Invalid login state — δοκιμάστε ξανά.' });
  try {
    const r = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: process.env.GITHUB_CLIENT_ID, client_secret: process.env.GITHUB_CLIENT_SECRET, code, redirect_uri: `${origin}/api/callback/` }),
    });
    const data = await r.json();
    if (!data.access_token) return reply('error', { message: data.error_description || 'GitHub login failed' });
    return reply('success', { token: data.access_token, provider: 'github' });
  } catch (e) {
    return reply('error', { message: 'GitHub login failed' });
  }
}
