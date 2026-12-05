// Loads .env from the project root using Node's built-in parser (Node >= 20.12).
// Existing environment variables always take precedence; missing .env is ignored.
const fs = require('fs');
const path = require('path');

const envPath = process.env.ENV_FILE || path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envPath);
  } catch (err) {
    console.warn(`[env] Could not parse ${envPath}: ${err.message}`);
  }
}
