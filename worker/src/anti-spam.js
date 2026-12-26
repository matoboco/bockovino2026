const MAX_BYTES = 32768;

export async function readContactBody(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError('Missing body');
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new RangeError('Request too large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function verifyContactToken(env, token, ip) {
  if (!env.TURNSTILE_SECRET_KEY) return 'unavailable';
  if (typeof token !== 'string' || !token || token.length > 2048) return 'invalid';
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      console.error('Turnstile unavailable:', response.status);
      return 'unavailable';
    }
    const result = await response.json();
    const hosts = (env.TURNSTILE_HOSTNAMES || '').split(',').map(host => host.trim());
    if (result.success === true && result.action === 'contact' && hosts.includes(result.hostname)) return 'valid';
    // No personal data here, only why the token was refused.
    console.warn('Turnstile rejected:', JSON.stringify({ codes: result['error-codes'], action: result.action, hostname: result.hostname }));
    return 'invalid';
  } catch (error) {
    console.error('Turnstile unavailable:', error.name);
    return 'unavailable';
  }
}

export async function submissionHash(email, message) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([email, message])));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}
