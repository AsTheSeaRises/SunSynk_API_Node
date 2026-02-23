#!/usr/bin/env node
/**
 * SunSynk API client — Node.js version
 *
 * Retrieves current solar power generation data from the SunSynk portal.
 * Zero external dependencies — uses only Node.js built-in modules.
 * Requires Node.js 18 or later.
 *
 * Auth flow (as of Feb 2026):
 *  1. Generate a millisecond nonce (timestamp)
 *  2. Compute publicKey sign = MD5("nonce={nonce}&source={source}POWER_VIEW")
 *  3. Fetch RSA public key from /anonymous/publicKey
 *  4. RSA-encrypt the password (PKCS1v15) with that key
 *  5. Compute token sign = MD5("nonce={nonce}&source={source}{pk[:10]}")
 *  6. POST encrypted credentials + nonce + sign to /oauth/token/new
 *  7. Use the returned bearer token to query /api/v1/plants
 */

import { createHash, publicEncrypt, constants } from "node:crypto";
import { parseArgs } from "node:util";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEFAULT_BASE_URL = "https://api.sunsynk.net";
const PUBLIC_KEY_PATH  = "/anonymous/publicKey";
const LOGIN_PATH       = "/oauth/token/new";
const PLANTS_PATH      = "/api/v1/plants?page=1&limit=10&name=&status=";
const SOURCE           = "sunsynk";
const CLIENT_ID        = "csp-web";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Returns the current time as a millisecond integer (nonce). */
function makeNonce() {
  return Date.now();
}

/**
 * Compute MD5 sign for the public key request.
 * Formula: MD5("nonce={nonce}&source={source}POWER_VIEW")
 */
function makePkSign(nonce, source) {
  return createHash("md5")
    .update(`nonce=${nonce}&source=${source}POWER_VIEW`)
    .digest("hex");
}

/**
 * Compute MD5 sign for the token login request.
 * Formula: MD5("nonce={nonce}&source={source}{first 10 chars of public key}")
 */
function makeTokenSign(nonce, source, rawKey) {
  return createHash("md5")
    .update(`nonce=${nonce}&source=${source}${rawKey.slice(0, 10)}`)
    .digest("hex");
}

/**
 * Fetch the RSA public key from the SunSynk API.
 * Returns { rawKey, pemKey } — rawKey is needed for the token sign computation.
 */
async function fetchPublicKey(baseUrl, nonce, sign) {
  const url = `${baseUrl}${PUBLIC_KEY_PATH}?nonce=${nonce}&source=${SOURCE}&sign=${sign}`;

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    console.error(`Error: Failed to fetch public key: ${err.message}`);
    process.exit(1);
  }

  if (!response.ok) {
    console.error(`Error: Public key fetch failed (HTTP ${response.status})`);
    process.exit(1);
  }

  let data;
  try {
    data = await response.json();
    if (!data?.data) throw new Error("Missing data field");
  } catch (err) {
    console.error(`Error: Unexpected public key response: ${err.message}`);
    process.exit(1);
  }

  const rawKey = data.data;
  const pemKey = `-----BEGIN PUBLIC KEY-----\n${rawKey}\n-----END PUBLIC KEY-----`;
  return { rawKey, pemKey };
}

/**
 * RSA-encrypt a plaintext password with the given PEM public key (PKCS1v15).
 * Returns a base64-encoded ciphertext string.
 */
function encryptPassword(pemKey, plaintext) {
  const encrypted = publicEncrypt(
    { key: pemKey, padding: constants.RSA_PKCS1_PADDING },
    Buffer.from(plaintext, "utf8")
  );
  return encrypted.toString("base64");
}

// ---------------------------------------------------------------------------
// Core API functions
// ---------------------------------------------------------------------------

/**
 * Authenticate with SunSynk and return an access token.
 */
async function authenticate(baseUrl, username, password) {
  // Step 1: fetch public key with its own nonce + sign
  const pkNonce = makeNonce();
  const pkSign  = makePkSign(pkNonce, SOURCE);
  const { rawKey, pemKey } = await fetchPublicKey(baseUrl, pkNonce, pkSign);
  const encryptedPassword = encryptPassword(pemKey, password);

  // Step 2: new nonce + sign for the login request
  const loginNonce = makeNonce();
  const loginSign  = makeTokenSign(loginNonce, SOURCE, rawKey);

  const payload = {
    username,
    password:   encryptedPassword,
    grant_type: "password",
    client_id:  CLIENT_ID,
    nonce:      loginNonce,
    sign:       loginSign,
    source:     SOURCE,
  };

  let response;
  try {
    response = await fetch(`${baseUrl}${LOGIN_PATH}`, {
      method:  "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body:    JSON.stringify(payload),
      signal:  AbortSignal.timeout(30_000),
    });
  } catch (err) {
    console.error(`Error: Failed to connect to ${baseUrl}${LOGIN_PATH}: ${err.message}`);
    process.exit(1);
  }

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    console.error(`Error: Authentication failed (HTTP ${response.status})`);
    if (text) console.error(`Response: ${text}`);
    process.exit(1);
  }

  let data;
  try {
    data = await response.json();
  } catch (err) {
    console.error(`Error: Could not parse login response as JSON: ${err.message}`);
    process.exit(1);
  }

  if (!data?.data) {
    const msg = data?.msg || data?.message || "unknown error";
    console.error(`Error: Authentication rejected by API: ${msg}`);
    console.error(`Full response: ${JSON.stringify(data)}`);
    process.exit(1);
  }

  const token = data.data.access_token;
  if (!token) {
    console.error(`Error: No access_token in response: ${JSON.stringify(data)}`);
    process.exit(1);
  }

  return token;
}

/**
 * Retrieve current power generation for all plants.
 * Returns an array of { id, pac } objects (pac = watts).
 */
async function getPlantGeneration(baseUrl, token, verbose = false) {
  let response;
  try {
    response = await fetch(`${baseUrl}${PLANTS_PATH}`, {
      headers: {
        "Content-Type": "application/json",
        Accept:         "application/json",
        Authorization:  `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    console.error(`Error: Failed to connect to ${baseUrl}${PLANTS_PATH}: ${err.message}`);
    process.exit(1);
  }

  if (!response.ok) {
    console.error(`Error: Failed to retrieve plants (HTTP ${response.status})`);
    process.exit(1);
  }

  let data;
  try {
    data = await response.json();
    if (!Array.isArray(data?.data?.infos)) throw new Error("Missing data.infos array");
  } catch (err) {
    console.error(`Error: Unexpected plants response: ${err.message}`);
    process.exit(1);
  }

  const plants = data.data.infos;

  if (plants.length === 0) {
    console.warn("Warning: No plants found for this account.");
    return [];
  }

  const results = [];
  for (const plant of plants) {
    const id  = plant.id;
    const pac = plant.pac ?? 0;
    results.push({ id, pac });
    if (verbose) console.log(`Plant ID: ${id}`);
    console.log(`Current power generation: ${pac}W`);
  }

  return results;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseCliArgs() {
  const { values } = parseArgs({
    options: {
      username: { type: "string",  short: "u", default: process.env.SUNSYNK_USERNAME },
      password: { type: "string",  short: "p", default: process.env.SUNSYNK_PASSWORD },
      "base-url": { type: "string", default: process.env.SUNSYNK_BASE_URL ?? DEFAULT_BASE_URL },
      verbose:  { type: "boolean", short: "v", default: false },
      help:     { type: "boolean", short: "h", default: false },
    },
    strict: true,
  });
  return values;
}

function printHelp() {
  console.log(`
Usage: node sunsynk_get_generation.js [options]

Options:
  -u, --username   SunSynk account email  (or set SUNSYNK_USERNAME env var)
  -p, --password   SunSynk account password (or set SUNSYNK_PASSWORD env var)
      --base-url   API base URL (default: ${DEFAULT_BASE_URL})
  -v, --verbose    Show access token and plant IDs
  -h, --help       Show this help message
  `.trim());
}

async function main() {
  const args = parseCliArgs();

  if (args.help) {
    printHelp();
    process.exit(0);
  }

  if (!args.username || !args.password) {
    console.error(
      "Error: Username and password are required.\n" +
      "Provide via --username / --password flags or " +
      "SUNSYNK_USERNAME / SUNSYNK_PASSWORD environment variables."
    );
    process.exit(1);
  }

  const baseUrl = args["base-url"];

  const token = await authenticate(baseUrl, args.username, args.password);

  if (args.verbose) {
    console.log(`Access token: ${token}`);
    console.log("-".repeat(40));
  }

  const results = await getPlantGeneration(baseUrl, token, args.verbose);

  if (results.length > 1) {
    const total = results.reduce((sum, p) => sum + p.pac, 0);
    console.log(`Total generation across ${results.length} plants: ${total}W`);
  }
}

main();
