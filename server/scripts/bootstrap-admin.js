require('dotenv').config();
const db = require('../database');

(async () => {
  try {
    // Wait for database initialization before running bootstrap
    await db.dbReady;
    await db.bootstrapAdmin();
    process.exit(0);
  } catch (err) {
    console.error('Bootstrap error:', err.message);
    process.exit(1);
  }
})();
