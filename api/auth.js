// Decap CMS → GitHub login (step 1): redirect the editor to GitHub's OAuth consent screen.
// Env (Vercel → Settings → Environment Variables): GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET
import crypto from 'node:crypto';

export default function handler(req, res) {
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) return res.status(500).send('GITHUB_CLIENT_ID is not configured.');
  const state = crypto.randomBytes(16).toString('hex');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const redirect = `https://${host}/api/callback/`; // trailing slash: vercel.json uses trailingSlash: true
  const url = new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirect);
  url.searchParams.set('scope', process.env.GITHUB_SCOPE || 'repo,user');
  url.searchParams.set('state', state);
  res.setHeader('Set-Cookie', `decap_oauth_state=${state}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
  res.writeHead(302, { Location: url.toString() });
  res.end();
}
