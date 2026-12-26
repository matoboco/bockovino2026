import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';

const ADMIN = 'vinar@example.com';
const HOST = 'www.bockovino.sk';
const form = { name: 'Eva Nováková', email: 'Eva@Example.com', message: 'Máte Pálavu?', turnstileToken: 'token' };

// Skutočné migrácie a dopyty v SQLite, von zo siete nejde nič.
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), 'utf8'));
  const run = (sql, args) => {
    const { changes, lastInsertRowid } = db.prepare(sql).run(...args);
    return { meta: { changes: Number(changes), last_row_id: Number(lastInsertRowid) } };
  };
  const bound = (sql, args) => ({ sql, args, run: async () => run(sql, args), first: async () => db.prepare(sql).get(...args) ?? null });
  return {
    db,
    prepare: (sql) => ({ ...bound(sql, []), bind: (...args) => bound(sql, args) }),
    batch: async (statements) => statements.map(({ sql, args }) => run(sql, args)),
  };
}

function harness(t, { ai = (n) => `Návrh ${n}`, turnstile = {}, smtp = () => ({ data: { succeeded: 1, failed: 0 } }) } = {}) {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
  const mails = [];
  const prompts = [];
  const h = {
    mails, prompts,
    env: {
      DB: database(), TURNSTILE_SITE_KEY: 'sitekey', TURNSTILE_SECRET_KEY: 'secret', TURNSTILE_HOSTNAMES: HOST,
      CONTACT_RATE_LIMITER: { limit: async () => ({ success: true }) },
      CONTACT_EMAIL_TO: ADMIN, ADMIN_REPLY_EMAILS: 'druhy@example.com', REPLY_DOMAIN: 'grapestack.sk',
    },
    get contact() { return h.env.DB.db.prepare('SELECT * FROM contacts ORDER BY id DESC').get(); },
    get count() { return h.env.DB.db.prepare('SELECT count(*) AS n FROM contacts').get().n; },
    async submit(body = form, init = {}) {
      const pending = [];
      const response = await worker.fetch(new Request(`https://${HOST}/api/contact`, {
        method: 'POST', headers: { 'CF-Connecting-IP': '192.0.2.1' }, body: typeof body === 'string' ? body : JSON.stringify(body), ...init,
      }), h.env, { waitUntil: (promise) => pending.push(promise) });
      await Promise.all(pending);
      return response;
    },
    async reply(text, from = ADMIN, { to = `vino+${h.contact.reply_token}@grapestack.sk`, headers = {} } = {}) {
      let rejected;
      const raw = new TextEncoder().encode([
        `From: Niekto <${from}>`, `To: ${to}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', text,
      ].join('\r\n'));
      await worker.email({ from: 'bounce@relay.example', to, raw, headers: new Headers(headers), setReject: (reason) => { rejected = reason; } }, h.env, {});
      return rejected;
    },
  };
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    const data = JSON.parse(body);
    if (url.includes('siteverify')) return Response.json({ success: true, hostname: HOST, action: 'contact', ...turnstile });
    if (url.includes('openrouter.ai')) {
      prompts.push(data.messages);
      const content = ai(prompts.length);
      return content ? Response.json({ choices: [{ message: { content } }] }) : new Response('', { status: 503 });
    }
    assert.equal(url, 'https://api.smtp2go.com/v3/email/send');
    const result = smtp(data);
    if (result.data?.succeeded) mails.push(data);
    return Response.json(result);
  });
  return h;
}

test('web ide zo statických súborov, neznáme API adresy vrátia 404', async () => {
  const env = { ASSETS: { fetch: async () => new Response('web') } };
  for (const path of ['/', '/assets/logo.svg', '/apiary']) {
    assert.equal(await (await worker.fetch(new Request(`https://${HOST}${path}`), env)).text(), 'web');
  }
  for (const path of ['/api', '/api/x', '/api/contact/x']) assert.equal((await worker.fetch(new Request(`https://${HOST}${path}`), env)).status, 404);
  assert.equal((await worker.fetch(new Request(`https://${HOST}/api/contact`), env)).status, 405);
  const config = await worker.fetch(new Request(`https://${HOST}/api/contact/config`), { TURNSTILE_SITE_KEY: 'verejny' });
  assert.deepEqual(await config.json(), { sitekey: 'verejny' });
});

test('správa sa uloží a vinárstvu prídu dva maily, zákazníkovi nič', async (t) => {
  const h = harness(t);
  assert.deepEqual(await (await h.submit()).json(), { success: true });
  assert.equal(h.contact.email, 'eva@example.com');
  assert.match(h.contact.reply_token, /^[0-9a-f]{12}$/);
  assert.equal(h.contact.draft_reply, 'Návrh 1');
  assert.equal(h.mails.length, 2);
  for (const mail of h.mails) {
    assert.deepEqual(mail.to, [ADMIN]);
    assert.equal(mail.sender, `vino+${h.contact.reply_token}@grapestack.sk`);
    assert.deepEqual(mail.custom_headers, [{ header: 'Reply-To', value: mail.sender }]);
  }
  assert.match(h.prompts[0][1].content, /Máte Pálavu\?/);
  assert.match(h.prompts[0][0].content, /Pálava, polosuché/);
});

test('oprava vráti nový návrh, až schválenie ho pošle zákazníkovi', async (t) => {
  const h = harness(t);
  await h.submit();
  assert.equal(await h.reply('Dopíš, že máme otvorené do šiestej.\n\npi 26. 12. 2026 o 11:00 Vinárstvo <vino+x@grapestack.sk>\nnapísal(a):\n\n> Návrh 1'), undefined);
  assert.match(h.prompts[1][1].content, /Predchádzajúci návrh odpovede:\nNávrh 1/);
  assert.match(h.prompts[1][1].content, /do šiestej\.$/);
  assert.deepEqual(h.mails.at(-1).to, [ADMIN]);
  await h.reply('Ok.\n\npi 26. 12. 2026 o 11:05 Vinárstvo <vino+x@grapestack.sk> napísal(a):\n> Návrh 2');
  const sent = h.mails.at(-1);
  assert.deepEqual(sent.to, ['eva@example.com']);
  assert.ok(sent.text_body.startsWith('Návrh 2\n'));
  assert.match(sent.sender, /^Vinárstvo BOČKO <vino\+[0-9a-f]{12}@grapestack\.sk>$/);
  assert.equal(h.contact.draft_reply, null);
  assert.equal(h.contact.last_sent_reply, 'Návrh 2');
  assert.ok(h.contact.replied_at);
});

test('zákazník odpovie na mail a konverzácia pokračuje, jeho „ok“ nič neschváli', async (t) => {
  const h = harness(t);
  await h.submit();
  await h.reply('ok', 'druhy@example.com');
  const before = h.mails.length;
  assert.equal(await h.reply('ok', 'EVA@example.com'), undefined);
  assert.equal(h.mails.length, before + 2);
  assert.ok(h.mails.slice(before).every((mail) => mail.to[0] === ADMIN));
  assert.match(h.mails[before].text_body, /Naša posledná odoslaná odpoveď:\nNávrh 1/);
  assert.match(h.prompts.at(-1)[1].content, /Vinárstvo \(odoslaná odpoveď\):\nNávrh 1\n\nZákazník:\nok/);
});

test('cudzí odosielateľ, neznámy kód a iná adresa sa odmietnu', async (t) => {
  const h = harness(t);
  await h.submit();
  assert.equal(await h.reply('ok', 'cudzi@example.com'), 'Unknown sender.');
  assert.equal(await h.reply('ok', ADMIN, { to: 'vino+000000000000@grapestack.sk' }), 'Unknown contact.');
  assert.equal(await h.reply('ok', ADMIN, { to: 'vino@grapestack.sk' }), 'Unknown recipient.');
  assert.equal(h.mails.length, 2);
});

test('automatická odpoveď nespustí ďalší návrh', async (t) => {
  const h = harness(t);
  await h.submit();
  await h.reply('Som na dovolenke.', ADMIN, { headers: { 'Auto-Submitted': 'auto-replied' } });
  assert.equal(h.mails.length, 2);
});

test('keď sa schválená odpoveď neodošle, mail sa vráti a návrh ostane', async (t) => {
  const h = harness(t, { smtp: ({ to }) => ({ data: to[0] === ADMIN ? { succeeded: 1, failed: 0 } : { succeeded: 0, failed: 1, failures: ['x'] } }) });
  await h.submit();
  assert.match(await h.reply('ok'), /nepodarilo/);
  assert.equal(h.contact.draft_reply, 'Návrh 1');
  assert.equal(h.contact.replied_at, null);
});

test('výpadok AI nič nezahodí', async (t) => {
  const h = harness(t, { ai: () => null });
  await h.submit();
  assert.match(h.contact.draft_reply, /^Dobrý deň Eva Nováková,[\s\S]+Vinárstvo BOČKO$/);
  await h.reply('Pálava bude v marci.');
  assert.match(h.contact.draft_reply, /Pálava bude v marci\.$/);
});

test('rovnaká správa sa do 10 minút spracuje len raz', async (t) => {
  const h = harness(t);
  await Promise.all([h.submit(), h.submit()]);
  assert.equal(h.count, 1);
  assert.equal(h.mails.length, 2);
  h.env.DB.db.exec('UPDATE contact_submission_claims SET expires_at = 0');
  await h.submit();
  assert.equal(h.count, 2);
});

test('neplatné, prirýchle a neoverené požiadavky sa neuložia', async (t) => {
  const h = harness(t);
  for (const body of ['nie json', '{}', 'null', { ...form, email: 'zle' }, { ...form, message: ' ' }, { ...form, message: 'x'.repeat(5001) }]) {
    assert.equal((await h.submit(body)).status, 400);
  }
  assert.equal((await h.submit({ ...form, message: 'x'.repeat(33000) })).status, 413);
  assert.equal((await h.submit({ ...form, turnstileToken: undefined })).status, 403);
  h.env.CONTACT_RATE_LIMITER.limit = async ({ key }) => ({ success: key !== '192.0.2.1' });
  assert.equal((await h.submit()).status, 429);
  h.env.CONTACT_RATE_LIMITER.limit = async () => ({ success: true });
  delete h.env.TURNSTILE_SECRET_KEY;
  assert.equal((await h.submit()).status, 503);
  assert.equal(h.count, 0);
});

test('token z iného webu alebo akcie neprejde', async (t) => {
  for (const turnstile of [{ success: false }, { hostname: 'www.grapestack.sk' }, { action: 'login' }]) {
    const h = harness(t, { turnstile });
    assert.equal((await h.submit()).status, 403);
    assert.equal(h.count, 0);
    t.mock.restoreAll();
  }
});
