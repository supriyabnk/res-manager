// Manager project: called by the dashboard after "Mark paid and close". Needs the manager's login token.
const { sendBill } = require('../lib/bill.js');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const { SUPABASE_URL: U, SUPABASE_KEY: K } = process.env;
  const h = { apikey: K, Authorization: req.headers.authorization || '' };
  const me = await fetch(U + '/auth/v1/user', { headers: h });
  if (!me.ok) return res.status(401).json({ error: 'not logged in' });
  const { session_id } = req.body || {};
  if (!session_id) return res.status(400).json({ error: 'session_id missing' });
  try { res.json(await sendBill(session_id, h)); } catch (e) { res.status(500).json({ error: 'could not send the bill' }); }
};
