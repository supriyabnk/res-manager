// Shared by the payment and bill-sending functions. Prices are in rupees; GST is added on top of the menu price.
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const get = async (U, h, p) => { const r = await fetch(U + '/rest/v1/' + p, { headers: h }); return r.ok ? r.json() : []; };

async function totals(U, h, sid) {
  const orders = await get(U, h, `orders?session_id=eq.${sid}&status=neq.cancelled&select=items,total&order=created_at`);
  const [c] = await get(U, h, 'settings?id=eq.1&select=restaurant_name,gstin,gst_percent');
  const cfg = c || { restaurant_name: 'Our Restaurant', gstin: null, gst_percent: 5 };
  const subP = Math.round(orders.reduce((a, o) => a + Number(o.total), 0) * 100);
  const gstP = Math.round(subP * Number(cfg.gst_percent) / 100);
  return { orders, cfg, sub: subP / 100, gst: gstP / 100, total: (subP + gstP) / 100, totalP: subP + gstP };
}

async function sendBill(sid, h) {
  const { SUPABASE_URL: U, RESEND_API_KEY: R, BREVO_API_KEY: BK, MAIL_FROM: F, MAIL_FROM_NAME: FN = 'Cafetra', WHATSAPP_TOKEN: WT, WHATSAPP_PHONE_ID: WP, WHATSAPP_TEMPLATE: WTPL = 'restaurant_bill', WHATSAPP_LANG: WL = 'en', WHATSAPP_API_VERSION: WV = 'v25.0' } = process.env;
  const out = { emails: 0, whatsapp: 0, notes: [] };
  const SITE = (process.env.SITE_URL || '').replace(/\/$/, '');
  const [s] = await get(U, h, `sessions?id=eq.${sid}&select=*`);
  if (!s) { out.notes.push('table session not found'); return out; }
  const guests = await get(U, h, `guests?session_id=eq.${sid}&select=name,email,phone`);
  const t = await totals(U, h, sid), N = t.cfg.restaurant_name, mode = (s.pay_method || '').toUpperCase();
  const money = n => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(+n) ? 0 : 2, maximumFractionDigits: 2 });
  const items = t.orders.flatMap(o => o.items);

  const emails = [...new Set(guests.map(g => g.email).filter(Boolean))];
  if (!emails.length) out.notes.push('no guest gave an email');
  else if (!(BK || R) || !F) out.notes.push('email is not set up');
  else {
    const half = t.cfg.gst_percent / 2, tax = t.gst / 2;
    const rows = items.map(i => `<tr><td style="padding:4px 0">${i.qty} x ${esc(i.name)}</td><td style="text-align:right">${money(i.qty * i.price)}</td></tr>`).join('');
    const line = (a, b, bold) => `<tr><td style="padding:3px 0">${bold ? '<b>' + a + '</b>' : a}</td><td style="text-align:right">${bold ? '<b>' + b + '</b>' : b}</td></tr>`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto">${SITE ? `<p style="text-align:center"><img src="${SITE}/img/logo.png" width="130" alt="Cafetra"></p>` : `<h2>${esc(N)}</h2>`}${t.cfg.gstin ? `<p>GSTIN: ${esc(t.cfg.gstin)}</p>` : ''}<p style="font-weight:bold;font-size:16px">Thanks for visiting us. Hope you liked the food. Here's your bill.</p><p>Table ${s.table_no}</p>${s.bill_no?`<p>Bill no: ${esc(s.bill_no)}</p>`:''}${SITE?`<p><a href="${SITE}/invoice.html?s=${sid}">View or download your bill</a></p>`:''}<table style="width:100%;border-collapse:collapse">${rows}<tr><td colspan="2"><hr></td></tr>${line('Subtotal', money(t.sub))}${t.cfg.gst_percent > 0 ? line(`CGST ${half}%`, money(tax)) + line(`SGST ${half}%`, money(tax)) : ''}${line('Total', money(s.total ?? t.total), true)}</table><p>Paid by ${esc(mode || 'cash')}.</p><p>Please allow us to serve you again.</p></div>`;
    let lastErr = '';
    const subject = `Your bill from ${N}`;
    for (const to of emails) {
      // Brevo (free, no domain needed: verify one sender address) is used when BREVO_API_KEY is set; otherwise Resend.
      const r = BK
        ? await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': BK, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ sender: { name: FN, email: F }, to: [{ email: to }], subject, htmlContent: html }) })
        : await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + R, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: F, to: [to], subject, html }) });
      if (r.ok) out.emails++; else lastErr = (await r.text().catch(() => '')).slice(0, 160);
    }
    if (!out.emails) out.notes.push('email was rejected' + (lastErr ? ': ' + lastErr : ''));
  }

  const phones = [...new Map(guests.filter(g => g.phone).map(g => [g.phone, g])).values()];
  if (WT && WP && phones.length) {
    const summary = items.map(i => `${i.qty} x ${i.name}`).join(', ').slice(0, 600) || 'your order';
    for (const g of phones) {
      const body = { messaging_product: 'whatsapp', to: String(g.phone).replace(/\D/g, ''), type: 'template', template: { name: WTPL, language: { code: WL }, components: [{ type: 'body', parameters: [g.name, N, String(s.table_no), summary, money(s.total ?? t.total) + ' incl. GST', mode || 'CASH'].map(text => ({ type: 'text', text: String(text).replace(/[\r\n\t]+/g, ' ') })) }] } };
      const r = await fetch(`https://graph.facebook.com/${WV}/${WP}/messages`, { method: 'POST', headers: { Authorization: 'Bearer ' + WT, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.ok) out.whatsapp++;
    }
    if (!out.whatsapp) out.notes.push('WhatsApp was rejected (check token, number id and approved template)');
  } else if (!WT || !WP) out.notes.push('WhatsApp is not set up');
  return out;
}
module.exports = { sendBill, totals };
