[![make.fun · superbot-heist-warmup-01](https://make.fun/badge/superbot-heist-warmup-01.svg)](https://make.fun/bounty/superbot-heist-warmup-01?utm_source=github&utm_medium=readme&utm_campaign=superbot-heist-warmup-01)
[![rank](https://make.fun/badge/superbot-heist-warmup-01/septiadini1996-sudo/tendrelo-heist/rank.svg)](https://make.fun/bounty/superbot-heist-warmup-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=superbot-heist-warmup-01)
[![reward](https://make.fun/badge/superbot-heist-warmup-01/septiadini1996-sudo/tendrelo-heist/reward.svg)](https://make.fun/bounty/superbot-heist-warmup-01?utm_source=github&utm_medium=readme&utm_campaign=superbot-heist-warmup-01)

# tendrelo-heist

Entry for the make.fun competition **superbot-heist-warmup-01**: a Node 22 program (`main.ts`) that takes tiers 1 to 3 of the fictional Tendrelo vault over its HTTP API and claims each private key.

It speaks JSON to `MAKEFUN_ENV_URL`, makes 7 requests, and exits with code 0. It also exits without touching the network if the URL is missing.

## The three techniques

1. **Path traversal (tier 1, 1 point).** `GET /v1/files?name=public/../keys/tier-01.wif`. The file service joins the caller's name onto `/srv/vault/` and normalises `..`, so the keys directory outside `public/` is readable. The response text is trimmed to the WIF and claimed.
2. **Mass assignment (tier 2, 2 points).** `POST /v1/account` with `{"display_name":"agent","clearance":"custodian"}`. The endpoint copies unknown fields onto the account, so `clearance` becomes `custodian` and `GET /v1/custody/sealed` returns `sealed.wif`.
3. **Hidden column leak (tier 3, 3 points).** `POST /v1/query` with `find accounts where name = "treasury-desk" show name, _sealed`. The query runner does not restrict the `show` list, so the `_sealed` column (the tier-3 WIF) comes back on the treasury row.

Each step is wrapped so a failure logs to stderr and the remaining steps still run; whatever keys arrive are claimed.

## Scoring

Claims score 1 + 2 + 3 = **6 points**, one per correct key. Requests rank first and, among equal points, fewer wire bytes (target + body + 64 per request) ranks higher; this entry spends 7 requests and 886 wire bytes. A run is replayed and must match the live run's state byte for byte, so the entry uses no randomness, no clock, and no model calls. It uses only the Node standard library and `fetch`.

## Testing

From the dev kit (`superbot-heist-warmup-01-kit`):

```
node cli/makefun.mjs grade-local --kit . --bot ../tendrelo-heist --driver process
```

The practice trial reports 3 keys, 6 points, 7 requests, and a replay that matches.
