// One-time authorization for production photo uploads (Media API) and view counts (Analytics API).
// Run from the project root: node scripts/ebay-auth.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'

const ENV_FILE = '.env.local'
const SCOPE = [
  'https://api.ebay.com/oauth/api_scope/sell.inventory',
  'https://api.ebay.com/oauth/api_scope/sell.analytics.readonly',
].join(' ')
process.loadEnvFile(ENV_FILE)

const { EBAY_PROD_CLIENT_ID: clientId, EBAY_PROD_CLIENT_SECRET: clientSecret, EBAY_PROD_RUNAME: ruName } = process.env
if (!clientId || !clientSecret || !ruName) {
  console.error(`EBAY_PROD_CLIENT_ID, EBAY_PROD_CLIENT_SECRET and EBAY_PROD_RUNAME must be set in ${ENV_FILE}.`)
  console.error('The RuName is at https://developer.ebay.com/my/auth/?env=production&index=0')
  process.exit(1)
}

const state = randomUUID()
const query = new URLSearchParams({ client_id: clientId, redirect_uri: ruName, response_type: 'code', scope: SCOPE, state })
console.log(`\n1. Open this link, sign in with your seller account and agree:\n\nhttps://auth.ebay.com/oauth2/authorize?${query}\n`)
console.log('2. Copy the full address of the page you land on (even if it fails to load).\n')

const rl = createInterface({ input: process.stdin, output: process.stdout })
const pasted = (await rl.question('Paste it here: ')).trim()
rl.close()

const params = URL.canParse(pasted) ? new URL(pasted).searchParams : new URLSearchParams()
const code = params.get('code')
if (!code || params.get('state') !== state) {
  console.error('That address has no code from this run. Start again and paste the whole address.')
  process.exit(1)
}

const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
  method: 'POST',
  headers: {
    Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  },
  body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: ruName }),
})
const data = await res.json()
if (!data.refresh_token) {
  console.error(`eBay refused the code: ${data.error_description ?? data.error ?? res.status}`)
  process.exit(1)
}

const kept = readFileSync(ENV_FILE, 'utf8').split('\n').filter(l => !l.startsWith('EBAY_PROD_REFRESH_TOKEN='))
// Quoted because eBay tokens contain "#", which starts a comment in env files
writeFileSync(ENV_FILE, `${kept.join('\n').trimEnd()}\nEBAY_PROD_REFRESH_TOKEN="${data.refresh_token}"\n`)
console.log(`\nSaved to ${ENV_FILE}. Restart the app, then refresh the dashboard.`)
