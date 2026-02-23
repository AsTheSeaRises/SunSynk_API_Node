# SunSynk API — Node.js

Retrieve your SunSynk solar inverter's plant ID and current power generation from the command line. Zero external dependencies — uses only Node.js built-ins.

> **Note:** This uses the unofficial SunSynk web portal API (`api.sunsynk.net`). SunSynk now offers an [official OpenAPI](https://openapi.sunsynk.net) which may be more stable for production use.

**Also available:** [Python version](https://github.com/AsTheSeaRises/SunSynk_API)

---

## Prerequisites

Before you start, make sure you have:

1. **Node.js 18 or later** — check with `node --version`
   - Download from [nodejs.org](https://nodejs.org) if needed
   - On macOS with Homebrew: `brew install node`

2. **A SunSynk account** at [sunsynk.net](https://sunsynk.net/)

3. **A SunSynk inverter** connected to the internet via the WiFi data logger
   ([remote monitoring setup](https://www.sunsynk.org/remote-monitoring))

---

## Setup

### Step 1 — Download the script

Clone the repository:

```bash
git clone https://github.com/AsTheSeaRises/SunSynk_API_Node.git
cd SunSynk_API_Node
```

Or download just the script directly:

```bash
curl -O https://raw.githubusercontent.com/AsTheSeaRises/SunSynk_API_Node/main/sunsynk_get_generation.js
```

### Step 2 — Set your credentials

**Option A: Environment variables (recommended)**

Keeps credentials out of your shell history:

```bash
export SUNSYNK_USERNAME="your_email@example.com"
export SUNSYNK_PASSWORD="your_password"
```

To make these persist across terminal sessions, add them to your shell profile (`~/.zshrc`, `~/.bashrc`, etc.).

**Option B: `.env` file**

```bash
cp .env.example .env
```

Open `.env` and fill in your details:

```
SUNSYNK_USERNAME=your_email@example.com
SUNSYNK_PASSWORD=your_password
```

Then load it before running:

```bash
source .env
```

---

## Running the script

### Basic usage

```bash
node sunsynk_get_generation.js
```

Expected output:

```
Current power generation: 3450W
```

### With verbose output

Shows your access token and plant ID — useful for debugging or if you need the token for other API calls:

```bash
node sunsynk_get_generation.js --verbose
```

```
Access token: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
----------------------------------------
Plant ID: 123456
Current power generation: 3450W
```

### Passing credentials as flags

If you prefer not to use environment variables:

```bash
node sunsynk_get_generation.js --username "your_email@example.com" --password 'your_password'
```

> **Tip:** Use single quotes around the password if it contains special characters like `!`, `$`, or `&` to prevent the shell from interpreting them.

### All available options

```
-u, --username   SunSynk account email  (or set SUNSYNK_USERNAME env var)
-p, --password   SunSynk account password (or set SUNSYNK_PASSWORD env var)
    --base-url   API base URL (default: https://api.sunsynk.net)
-v, --verbose    Show access token and plant IDs
-h, --help       Show help message
```

---

## Automating with cron

To check your generation every 5 minutes and log it to a file:

```bash
crontab -e
```

Add this line (replace the path with where you cloned the repo):

```
*/5 * * * * SUNSYNK_USERNAME="you@email.com" SUNSYNK_PASSWORD="yourpassword" node /path/to/sunsynk_get_generation.js >> /path/to/solar.log 2>&1
```

---

## Troubleshooting

**`node: command not found`**
Node.js is not installed or not on your PATH. Download from [nodejs.org](https://nodejs.org).

**`Error: Node.js 18+ required`**
Run `node --version`. If it's below 18, upgrade via [nodejs.org](https://nodejs.org) or `brew upgrade node`.

**`Error: Authentication rejected by API`**
Double-check your username (email) and password are correct by logging in at [sunsynk.net](https://sunsynk.net).

**Password contains special characters**
Use single quotes: `--password 'MyP@ss!word'`

**`Warning: No plants found for this account`**
Your account is authenticated but no inverter is linked to it. Check your inverter is online in the SunSynk app.

---

## How it works

The SunSynk portal uses a signed + encrypted authentication flow to protect credentials in transit:

1. A millisecond **nonce** (timestamp) is generated — unique per request
2. An MD5 **signature** is computed from the nonce to prove request freshness
3. An RSA **public key** is fetched from the SunSynk server
4. Your password is **RSA-encrypted** with that key before being sent — it never travels in plaintext
5. A second nonce + signature is computed for the login request (seeded with the public key)
6. The encrypted credentials are POSTed to get a **bearer token**
7. The token is used to query your plant's live generation data

---

## Security notes

- Your password is RSA-encrypted before it leaves your machine
- Environment variables are recommended to avoid credentials appearing in shell history
- The access token is hidden by default; only shown with `--verbose`
- Never commit your `.env` file (it's already in `.gitignore`)

---

## Related

- [SunSynk_API (Python version)](https://github.com/AsTheSeaRises/SunSynk_API)
- [solarsynkv3 — Home Assistant addon](https://github.com/martinville/solarsynkv3)
- [SunSynk Official OpenAPI](https://openapi.sunsynk.net)

---

## License

MIT
