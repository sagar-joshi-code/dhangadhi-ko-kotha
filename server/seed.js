require('dotenv').config();
const db = require('./database');

(async () => {
  try {
    await db.seedDemoData();
    process.exit(0);
  } catch (err) {
    console.error('Seed error:', err.message);
    process.exit(1);
  }
})();
