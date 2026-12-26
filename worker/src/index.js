// Web www.bockovino.sk a jeho kontaktný formulár. Rovnaký postup ako na grapestack.sk:
// správa sa uloží do D1, príde mailom vinárstvu a AI k nej pripraví návrh odpovede.
// Na mail stačí odpovedať: "ok" pošle návrh zákazníkovi, iný text návrh upraví.
// Bez schválenia zákazníkovi nič neodíde.

import PostalMime from 'postal-mime';
import { readContactBody, verifyContactToken, submissionHash } from './anti-spam.js';
import { sendEmail } from './smtp2go.js';
import { formatReplyWithAI } from './ai.js';
import { stripQuotedReply, htmlToText, basicFormatFallback, isApprovalMessage } from './reply-processing.js';
import { escapeHtml } from './utils.js';

// contact@grapestack.sk patrí workeru GrapeStacku, preto má vinárstvo vlastnú predponu.
const PREFIX = 'vino+';

const replyAddress = (env, token) => `${PREFIX}${token}@${env.REPLY_DOMAIN}`;

function jsonResponse(data, status, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

function validate(body) {
  if (!body || typeof body !== 'object') return { error: 'Neplatná požiadavka.' };
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const name = text(body.name).replace(/\s+/g, ' ');
  const email = text(body.email).toLowerCase();
  const message = text(body.message);
  const errors = [];
  if (!name || name.length > 200) errors.push('Meno je povinné (max. 200 znakov).');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Zadajte platný e-mail.');
  if (!message || message.length > 5000) errors.push('Správa je povinná (max. 5000 znakov).');
  return errors.length ? { error: errors.join(' ') } : { name, email, message };
}

// --- Maily vinárstvu ---

async function sendNotificationEmail(env, contact, message, isFollowUp = false) {
  const { name, email, reply_token: token } = contact;
  const lastSent = isFollowUp && contact.last_sent_reply;
  const heading = isFollowUp ? 'Nová odpoveď zákazníka' : 'Nová správa z webu bockovino.sk';
  const note = 'O chvíľu príde samostatným mailom návrh odpovede na schválenie. Kým ho neschválite, zákazníkovi nič nepôjde.';
  try {
    await sendEmail(env, {
      to: env.CONTACT_EMAIL_TO,
      subject: `Bočkovino kontakt: ${name}`,
      replyTo: replyAddress(env, token),
      textBody: [
        `${heading}:`, '', `Meno: ${name}`, `E-mail: ${email}`, '', 'Správa:', message, '',
        ...(lastSent ? ['Naša posledná odoslaná odpoveď:', lastSent, ''] : []),
        `(${note})`,
      ].join('\n'),
      htmlBody: [
        `<h2 style="color:#17181f;">${heading}</h2>`,
        `<p><strong>Meno:</strong> ${escapeHtml(name)}</p>`,
        `<p><strong>E-mail:</strong> <a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></p>`,
        '<hr style="border:none;border-top:1px solid #c1c7d3;">',
        `<p>${escapeHtml(message)}</p>`,
        ...(lastSent ? [
          '<h3>Naša posledná odoslaná odpoveď</h3>',
          `<blockquote style="border-left:3px solid #9c2429;margin:0;padding-left:12px;">${escapeHtml(lastSent)}</blockquote>`,
        ] : []),
        `<p style="color:#4d5262;font-size:13px;">${note}</p>`,
      ].join('\n'),
    });
  } catch (err) {
    console.error('Notification email error:', err);
  }
}

async function prepareDraft(env, contact, { ownerInput, previousDraft } = {}) {
  let draft;
  try {
    draft = await formatReplyWithAI(env, {
      clientName: contact.name,
      clientMessage: [contact.message, contact.conversation_history].filter(Boolean).join('\n\n'),
      ownerInput,
      previousDraft,
    });
  } catch (err) {
    console.error('AI formatting failed:', err);
    draft = basicFormatFallback(contact.name, ownerInput, previousDraft);
  }

  await env.DB.prepare('UPDATE contacts SET draft_reply = ? WHERE id = ?').bind(draft, contact.id).run();

  const help = [
    'Ak je to v poriadku, odpovedzte napr. „ok“ alebo „odošli“ a pošle sa to zákazníkovi presne v tomto znení.',
    'Ak chcete niečo zmeniť alebo doplniť, napíšte to do odpovede a príde nový návrh na schválenie.',
  ];
  await sendEmail(env, {
    to: env.CONTACT_EMAIL_TO,
    subject: `Bočkovino, návrh odpovede pre ${contact.name} - schváliť?`,
    replyTo: replyAddress(env, contact.reply_token),
    textBody: [`Návrh odpovede pre ${contact.name} (${contact.email}):`, '', '---', draft, '---', '', ...help].join('\n'),
    htmlBody: [
      `<p>Návrh odpovede pre <strong>${escapeHtml(contact.name)}</strong> (${escapeHtml(contact.email)}):</p>`,
      `<blockquote style="border-left:3px solid #c1c7d3;margin:0;padding-left:12px;color:#17181f;">${escapeHtml(draft)}</blockquote>`,
      `<p style="color:#4d5262;font-size:13px;">${help.join(' ')}</p>`,
    ].join('\n'),
  });
}

// --- Schválený návrh zákazníkovi ---

async function sendApprovedReply(env, contact) {
  const notice = 'Ak chcete pokračovať v konverzácii, kliknite na „Odpovedať“ na tento e-mail. História konverzácie zostane zachovaná, takže predchádzajúce informácie nemusíte opakovať.';
  await sendEmail(env, {
    to: contact.email,
    subject: 'Re: Vaša správa pre Vinárstvo BOČKO',
    replyTo: replyAddress(env, contact.reply_token),
    senderName: 'Vinárstvo BOČKO',
    textBody: `${contact.draft_reply}\n\n---\n${notice}`,
    htmlBody: `<p>${escapeHtml(contact.draft_reply)}</p><p style="padding:16px;background-color:#eef0f4;border-left:4px solid #9c2429;">${escapeHtml(notice)}</p>`,
  });
  const history = [contact.conversation_history, `Vinárstvo (odoslaná odpoveď):\n${contact.draft_reply}`].filter(Boolean).join('\n\n');
  await env.DB.prepare("UPDATE contacts SET conversation_history = ?, last_sent_reply = ?, draft_reply = NULL, replied_at = datetime('now') WHERE id = ?")
    .bind(history, contact.draft_reply, contact.id).run();
}

// --- Prichádzajúce odpovede (Cloudflare Email Routing) ---

async function handleReplyEmail(message, env) {
  const localPart = (message.to || '').split('@')[0].toLowerCase();
  if (!localPart.startsWith(PREFIX)) {
    message.setReject('Unknown recipient.');
    return;
  }
  // Automatická odpoveď ("som na dovolenke") nesmie spustiť ďalší návrh.
  const auto = message.headers?.get('auto-submitted');
  if (auto && auto.trim().toLowerCase() !== 'no') return;

  const contact = await env.DB.prepare(
    'SELECT id, name, email, message, draft_reply, reply_token, conversation_history, last_sent_reply FROM contacts WHERE reply_token = ?'
  ).bind(localPart.slice(PREFIX.length)).first();
  if (!contact) {
    message.setReject('Unknown contact.');
    return;
  }

  // Obálkového odosielateľa môže relay prepísať, autor sa preto určuje podľa hlavičky From.
  const parsed = await PostalMime.parse(message.raw);
  const sender = (parsed.from?.address || '').trim().toLowerCase();
  const admins = [env.CONTACT_EMAIL_TO, ...(env.ADMIN_REPLY_EMAILS || '').split(',')]
    .map((value) => (value || '').trim().toLowerCase()).filter(Boolean);
  const isAdmin = admins.includes(sender);
  if (!isAdmin && sender !== contact.email) {
    message.setReject('Unknown sender.');
    return;
  }

  const text = stripQuotedReply(parsed.text || htmlToText(parsed.html || ''));
  if (!text) {
    console.error('Empty reply body after stripping quotes for contact', contact.id);
    return;
  }

  if (!isAdmin) {
    // Aj "ok" od zákazníka je len správa, nikdy nie schválenie.
    contact.conversation_history = [contact.conversation_history, `Zákazník:\n${text}`].filter(Boolean).join('\n\n');
    await env.DB.prepare('UPDATE contacts SET conversation_history = ?, draft_reply = NULL WHERE id = ?')
      .bind(contact.conversation_history, contact.id).run();
    await sendNotificationEmail(env, contact, text, true);
    await prepareDraft(env, contact);
    return;
  }

  try {
    if (contact.draft_reply && isApprovalMessage(text)) {
      await sendApprovedReply(env, contact);
    } else {
      await prepareDraft(env, contact, { ownerInput: text, previousDraft: contact.draft_reply || undefined });
    }
  } catch (err) {
    // Nech sa schvaľovateľ dozvie, že sa nič neodoslalo: mail sa mu vráti.
    console.error('Reply processing error:', err);
    message.setReject('Odpoved sa nepodarilo spracovat, zakaznikovi nic neodislo. Skuste to znova.');
  }
}

// --- Formulár ---

async function handleContact(request, env, ctx) {
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!(await env.CONTACT_RATE_LIMITER.limit({ key: ip || 'unknown' })).success) {
    return jsonResponse({ success: false, error: 'Príliš veľa pokusov. Skúste to o minútu.' }, 429, { 'Retry-After': '60' });
  }

  let body;
  try {
    body = await readContactBody(request);
  } catch (error) {
    return error instanceof RangeError
      ? jsonResponse({ success: false, error: 'Správa je príliš dlhá.' }, 413)
      : jsonResponse({ success: false, error: 'Neplatná požiadavka.' }, 400);
  }

  const { error, name, email, message } = validate(body);
  if (error) return jsonResponse({ success: false, error }, 400);

  const verification = await verifyContactToken(env, body.turnstileToken, ip);
  if (verification !== 'valid') {
    return jsonResponse({ success: false, error: 'Overenie proti robotom sa nepodarilo.' }, verification === 'unavailable' ? 503 : 403);
  }

  const fingerprint = await submissionHash(email, message);
  const token = crypto.randomUUID().split('-').slice(0, 2).join('');
  // Rovnaká správa do 10 minút sa uloží aj odošle len raz, aj pri súbežnom odoslaní.
  const [, insert] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO contact_submission_claims (fingerprint, reply_token, expires_at)
      VALUES (?, ?, unixepoch() + 600)
      ON CONFLICT(fingerprint) DO UPDATE SET reply_token = excluded.reply_token, expires_at = excluded.expires_at
      WHERE contact_submission_claims.expires_at <= unixepoch()`).bind(fingerprint, token),
    env.DB.prepare(`INSERT INTO contacts (name, email, message, ip_address, user_agent, reply_token)
      SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS
      (SELECT 1 FROM contact_submission_claims WHERE fingerprint = ? AND reply_token = ?)`)
      .bind(name, email, message, ip, request.headers.get('User-Agent') || '', token, fingerprint, token),
    env.DB.prepare('DELETE FROM contact_submission_claims WHERE expires_at <= unixepoch()'),
  ]);
  if (!insert.meta.changes) return jsonResponse({ success: true, duplicate: true }, 200);

  const contact = { id: insert.meta.last_row_id, name, email, message, reply_token: token };
  ctx.waitUntil(sendNotificationEmail(env, contact, message));
  ctx.waitUntil(prepareDraft(env, contact).catch((err) => console.error('Draft error:', err)));
  return jsonResponse({ success: true }, 200);
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname !== '/api' && !pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (pathname === '/api/contact/config' && request.method === 'GET') {
      return jsonResponse({ sitekey: env.TURNSTILE_SITE_KEY || null }, 200);
    }
    if (pathname !== '/api/contact') return jsonResponse({ success: false, error: 'Not found.' }, 404);
    if (request.method !== 'POST') {
      return jsonResponse({ success: false, error: 'Method not allowed.' }, 405, { Allow: 'POST' });
    }
    try {
      return await handleContact(request, env, ctx);
    } catch (err) {
      console.error('Worker error:', err);
      return jsonResponse({ success: false, error: 'Interná chyba servera.' }, 500);
    }
  },

  async email(message, env) {
    try {
      await handleReplyEmail(message, env);
    } catch (err) {
      console.error('Email handler error:', err);
    }
  },
};
