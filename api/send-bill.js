// Manager project: called by the dashboard after "Mark paid and close". Needs the manager's login token.
// Always answers with JSON so the dashboard can show a clear reason.
const { sendBill, sendSample } = require('../lib/bill.js');
module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
    const { SUPABASE_URL: U, SUPABASE_KEY: K } = process.env;
    if (!U || !K) return res.status(500).json({ error: 'SUPABASE_URL or SUPABASE_KEY is missing in the manager project settings, or the project was not redeployed after adding them' });
    const h = { apikey: K, Authorization: req.headers.authorization || '' };
    const me = await fetch(U + '/auth/v1/user', { headers: h });
    if (!me.ok) return res.status(401).json({ error: 'not logged in (sign in again on the manager site)' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    if (body.test_email) return res.json(await sendSample(String(body.test_email).slice(0, 120), h));
    if (!body.session_id) return res.status(400).json({ error: 'session_id missing' });
    res.json(await sendBill(body.session_id, h, { whatsapp: body.only !== 'email' }));
  } catch (e) {
    res.status(500).json({ error: 'The bill function crashed: ' + String((e && e.message) || e).slice(0, 120) });
  }
};
