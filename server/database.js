const { createClient } = require('@libsql/client');
const path = require('path');
const bcrypt = require('bcryptjs');

const dbUrl = process.env.TURSO_DATABASE_URL || `file:${path.resolve(__dirname, 'database.sqlite')}`;
const authToken = process.env.TURSO_AUTH_TOKEN;

const client = createClient({
  url: dbUrl,
  authToken: authToken
});

console.log(`Connected to database via @libsql/client (${dbUrl.startsWith('file:') ? 'Local SQLite' : 'Turso Cloud'})`);

// Wrapper object to maintain backward compatibility with sqlite3 callback syntax
const db = {
  serialize(cb) {
    if (typeof cb === 'function') cb();
  },
  run(sql, params = [], cb) {
    if (typeof params === 'function') {
      cb = params;
      params = [];
    }
    client.execute({ sql, args: params })
      .then(result => {
        const context = {
          lastID: Number(result.lastInsertRowid || 0),
          changes: Number(result.rowsAffected || 0)
        };
        if (cb) cb.call(context, null);
      })
      .catch(err => {
        if (cb) cb.call({}, err);
        else console.error('DB Run Error:', err);
      });
  },
  get(sql, params = [], cb) {
    if (typeof params === 'function') {
      cb = params;
      params = [];
    }
    client.execute({ sql, args: params })
      .then(result => {
        const row = result.rows && result.rows.length > 0 ? { ...result.rows[0] } : undefined;
        if (cb) cb(null, row);
      })
      .catch(err => {
        if (cb) cb(err);
        else console.error('DB Get Error:', err);
      });
  },
  all(sql, params = [], cb) {
    if (typeof params === 'function') {
      cb = params;
      params = [];
    }
    client.execute({ sql, args: params })
      .then(result => {
        const rows = result.rows ? result.rows.map(r => ({ ...r })) : [];
        if (cb) cb(null, rows);
      })
      .catch(err => {
        if (cb) cb(err);
        else console.error('DB All Error:', err);
      });
  }
};

async function initDb() {
  try {
    await client.execute(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT CHECK(role IN ('gharbeti', 'bhada_basne', 'admin')) NOT NULL,
      phone TEXT
    )`);

    await client.execute(`CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gharbeti_id INTEGER,
      owner_id INTEGER,
      title TEXT NOT NULL,
      description TEXT,
      rent REAL NOT NULL,
      tole_area TEXT NOT NULL,
      room_type TEXT DEFAULT 'Single Room',
      amenities TEXT,
      photos TEXT,
      status TEXT CHECK(status IN ('Available', 'Rented', 'Pending', 'Under Review')) DEFAULT 'Available',
      verification_status TEXT DEFAULT 'Pending',
      availability_status TEXT DEFAULT 'Available',
      tenant_preference TEXT DEFAULT 'Any',
      water_type TEXT DEFAULT '24hr Boring',
      electricity_rate REAL DEFAULT 13.0,
      latitude REAL,
      longitude REAL,
      last_confirmed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(gharbeti_id) REFERENCES users(id),
      FOREIGN KEY(owner_id) REFERENCES users(id)
    )`);

    // Migration: rebuild rooms table if its CHECK constraint omits 'Pending' or 'Under Review'
    const res = await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='rooms'");
    const row = res.rows && res.rows.length > 0 ? res.rows[0] : undefined;
    const roomsSql = row && row.sql ? row.sql : '';
    const hasPending = roomsSql.includes("'Pending'");
    const hasUnderReview = roomsSql.includes("'Under Review'");
    const needsRebuild = roomsSql.includes('CHECK') && (!hasPending || !hasUnderReview);
    if (needsRebuild) {
      const info = await client.execute(`PRAGMA table_info(rooms)`);
      const existingCols = new Set((info.rows || []).map(r => r.name));
      const targetCols = [
        'id', 'gharbeti_id', 'owner_id', 'title', 'description', 'rent', 'tole_area', 'room_type', 'amenities', 'photos', 'status',
        'verification_status', 'availability_status', 'tenant_preference', 'water_type', 'electricity_rate', 'latitude', 'longitude', 'last_confirmed_at', 'created_at'
      ];
      const defaults = {
        verification_status: "'Pending'",
        availability_status: "'Available'",
        tenant_preference: "'Any'",
        water_type: "'24hr Boring'",
        electricity_rate: '13.0',
        last_confirmed_at: 'CURRENT_TIMESTAMP',
        created_at: 'CURRENT_TIMESTAMP',
        status: "'Available'",
        room_type: "'Single Room'"
      };
      const selectExprs = targetCols.map(col => {
        if (existingCols.has(col)) return col;
        if (Object.prototype.hasOwnProperty.call(defaults, col)) return `${defaults[col]} AS ${col}`;
        return `NULL AS ${col}`;
      });

      await client.execute(`PRAGMA foreign_keys=OFF`);
      let rebuildErr;
      try {
        await client.executeMultiple(`
          BEGIN IMMEDIATE;
          DROP TABLE IF EXISTS rooms_new;
          CREATE TABLE rooms_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            gharbeti_id INTEGER,
            owner_id INTEGER,
            title TEXT NOT NULL,
            description TEXT,
            rent REAL NOT NULL,
            tole_area TEXT NOT NULL,
            room_type TEXT DEFAULT 'Single Room',
            amenities TEXT,
            photos TEXT,
            status TEXT CHECK(status IN ('Available', 'Rented', 'Pending', 'Under Review')) DEFAULT 'Available',
            verification_status TEXT DEFAULT 'Pending',
            availability_status TEXT DEFAULT 'Available',
            tenant_preference TEXT DEFAULT 'Any',
            water_type TEXT DEFAULT '24hr Boring',
            electricity_rate REAL DEFAULT 13.0,
            latitude REAL,
            longitude REAL,
            last_confirmed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(gharbeti_id) REFERENCES users(id),
            FOREIGN KEY(owner_id) REFERENCES users(id)
          );
          INSERT INTO rooms_new (${targetCols.join(', ')}) SELECT ${selectExprs.join(', ')} FROM rooms;
          DROP TABLE rooms;
          ALTER TABLE rooms_new RENAME TO rooms;
          COMMIT;
        `);
        console.log('Rooms table rebuilt with expanded status CHECK constraint.');
      } catch (e) {
        rebuildErr = e;
        try { await client.execute(`ROLLBACK`); } catch (_) {}
      } finally {
        try {
          await client.execute(`PRAGMA foreign_keys=ON`);
        } catch (fkErr) {
          if (!rebuildErr) throw fkErr;
          console.error('Failed to restore foreign_keys after rooms rebuild error:', fkErr);
        }
      }
      if (rebuildErr) throw rebuildErr;
    }

    // Safe migration helper: add column only when missing; propagate genuine failures.
    function isDuplicateColumnError(err) {
      return Boolean(err && err.message && /duplicate column name/i.test(err.message));
    }
    async function addColumnIfMissing(sql) {
      try { await client.execute(sql); } catch (e) { if (!isDuplicateColumnError(e)) throw e; }
    }

    // Run migrations safely
    await addColumnIfMissing(`ALTER TABLE rooms ADD COLUMN tenant_preference TEXT DEFAULT 'Any'`);
    await addColumnIfMissing(`ALTER TABLE rooms ADD COLUMN water_type TEXT DEFAULT '24hr Boring'`);
    await addColumnIfMissing(`ALTER TABLE rooms ADD COLUMN electricity_rate REAL DEFAULT 13.0`);
    await addColumnIfMissing(`ALTER TABLE rooms ADD COLUMN latitude REAL`);
    await addColumnIfMissing(`ALTER TABLE rooms ADD COLUMN longitude REAL`);
    await addColumnIfMissing(`ALTER TABLE rooms ADD COLUMN last_confirmed_at DATETIME DEFAULT CURRENT_TIMESTAMP`);

    // New verification/availability columns (idempotent; old `status` column preserved)
    await addColumnIfMissing(`ALTER TABLE rooms ADD COLUMN verification_status TEXT DEFAULT 'Pending'`);
    await addColumnIfMissing(`ALTER TABLE rooms ADD COLUMN availability_status TEXT DEFAULT 'Available'`);

    // Conservative migration: existing records keep ambiguous verification (require admin review).
    // Do NOT auto-mark existing Available listings as Verified.
    await client.execute(`UPDATE rooms SET verification_status = 'Pending' WHERE verification_status IS NULL`);

    // Track applied schema migrations so the legacy availability_status backfill runs exactly once.
    // The migration-record check, backfill, and record insert run atomically in a single LibSQL
    // write transaction so manual availability_status changes are never overwritten on restart,
    // and any failure rolls back and propagates to initDb() (causing dbReady to reject).
    const tx = await client.transaction();
    try {
      await tx.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, migration TEXT UNIQUE NOT NULL, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);

      const applied = await tx.execute(`SELECT 1 FROM schema_migrations WHERE migration = 'availability_status_backfill' LIMIT 1`);
      if (!applied.rows || applied.rows.length === 0) {
        await tx.execute(`UPDATE rooms SET availability_status = 'Rented' WHERE status = 'Rented' AND (availability_status IS NULL OR availability_status = 'Available')`);
        await tx.execute(`INSERT INTO schema_migrations (migration) VALUES ('availability_status_backfill')`);
      }

      await tx.commit();
    } catch (e) {
      try { await tx.rollback(); } catch (_) {}
      throw e;
    }

    await client.execute(`CREATE TABLE IF NOT EXISTS inquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER,
      sender_id INTEGER,
      recipient_id INTEGER,
      message TEXT NOT NULL,
      phone TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(room_id) REFERENCES rooms(id),
      FOREIGN KEY(sender_id) REFERENCES users(id),
      FOREIGN KEY(recipient_id) REFERENCES users(id)
    )`);

    await client.execute(`CREATE TABLE IF NOT EXISTS room_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL,
      reason TEXT NOT NULL,
      reporter_key TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      status TEXT DEFAULT 'pending',
      resolved_by INTEGER,
      resolved_at TEXT,
      resolution_note TEXT,
      UNIQUE(room_id, reporter_key)
    )`);

    // Safe migration: add moderation columns to existing room_reports table if missing.
    // An already-existing column is an expected idempotent condition; genuine failures propagate.
    await addColumnIfMissing(`ALTER TABLE room_reports ADD COLUMN status TEXT DEFAULT 'pending'`);
    await addColumnIfMissing(`ALTER TABLE room_reports ADD COLUMN resolved_by INTEGER`);
    await addColumnIfMissing(`ALTER TABLE room_reports ADD COLUMN resolved_at TEXT`);
    await addColumnIfMissing(`ALTER TABLE room_reports ADD COLUMN resolution_note TEXT`);

    // No automatic demo data seeding.
    // Development-only seeding: call seedDemoData() with SEED_DEMO_DATA=true (NODE_ENV != production).
    // Secure one-time admin bootstrap: call bootstrapAdmin() with ADMIN_EMAIL/ADMIN_PASSWORD env vars (idempotent).
  } catch (err) {
    console.error('Database initialization error:', err);
    throw err;
  }
}

async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

// Database readiness tracking
let initDone = false;
let initFailed = false;
let initErr = null;

const dbReady = new Promise((resolve, reject) => {
  initDb()
    .then(() => {
      initDone = true;
      resolve();
    })
    .catch(err => {
      initFailed = true;
      initErr = err;
      console.error('Database initialization error:', err);
      reject(err);
    });
});

async function seedDemoData() {
  await dbReady;
  if (initFailed) {
    throw new Error('Demo seeding skipped: database initialization failed.');
  }

  // Strict development-only seeding: NODE_ENV === 'development' AND SEED_DEMO_DATA === 'true'
  if (process.env.NODE_ENV !== 'development' || process.env.SEED_DEMO_DATA !== 'true') {
    return;
  }

  try {
    const userCountRes = await client.execute("SELECT COUNT(*) as count FROM users");
    const count = Number(userCountRes.rows[0].count);
    if (count > 0) {
      console.log('Demo seeding skipped: users already exist.');
      return;
    }

    const demoPassword = process.env.DEMO_PASSWORD || 'demopassword123';
    const hashedPassword = await hashPassword(demoPassword);

    const u1 = await client.execute({
      sql: `INSERT INTO users (name, email, password, role, phone) VALUES (?, ?, ?, ?, ?)`,
      args: ['Ram Gharbeti', 'gharbeti@dhangadhi.com', hashedPassword, 'gharbeti', '9848412345']
    });
    const gharbetiId = Number(u1.lastInsertRowid);

    await client.execute({
      sql: `INSERT INTO rooms (gharbeti_id, owner_id, title, description, rent, tole_area, room_type, amenities, photos, status, tenant_preference, water_type, electricity_rate, latitude, longitude, last_confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      args: [gharbetiId, gharbetiId, 'Spacious 1RK Flat near Campus Road', 'Peaceful environment, 24/7 water supply, parking space available for bikes. Ideal for students and office staff.', 7500, 'Campus Road', '1RK Flat', 'Water, WiFi, Bike Parking', JSON.stringify(['https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80']), 'Available', 'Student/Bachelor', '24hr Boring', 13.0, 28.6942, 80.5898]
    });

    await client.execute({
      sql: `INSERT INTO rooms (gharbeti_id, owner_id, title, description, rent, tole_area, room_type, amenities, photos, status, tenant_preference, water_type, electricity_rate, latitude, longitude, last_confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      args: [gharbetiId, gharbetiId, 'Single Room near Traffic Chowk', 'Prime location in the heart of Dhangadhi bazaar. Walking distance to market and bus station.', 5000, 'Traffic Chowk', 'Single Room', 'Electricity, Water', JSON.stringify(['https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=800&q=80']), 'Available', 'Any', 'Drinking + Boring', 12.0, 28.6915, 80.5784]
    });

    await client.execute({
      sql: `INSERT INTO rooms (gharbeti_id, owner_id, title, description, rent, tole_area, room_type, amenities, photos, status, tenant_preference, water_type, electricity_rate, latitude, longitude, last_confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      args: [gharbetiId, gharbetiId, 'Furnished 2BHK Flat in Hasanpur', 'Brand new building with modern amenities, attached bathroom, modular kitchen, and inverter backup.', 15000, 'Hasanpur', '2BHK Flat', 'Water, WiFi, Parking, Backup Power', JSON.stringify(['https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=800&q=80']), 'Available', 'Family', '24hr Boring', 14.0, 28.7010, 80.5950]
    });

    await client.execute({
      sql: `INSERT INTO users (name, email, password, role, phone) VALUES (?, ?, ?, ?, ?)`,
      args: ['Sita BhadaBasne', 'tenant@dhangadhi.com', hashedPassword, 'bhada_basne', '9868987654']
    });

    console.log('Demo data seeded successfully.');
  } catch (err) {
    console.error('Demo seeding error:', err.message);
  }
}

let bootstrapping = false;

async function bootstrapAdmin() {
  await dbReady;
  if (initFailed) {
    throw new Error('Admin bootstrap skipped: database initialization failed.');
  }

  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  const adminName = process.env.ADMIN_NAME || 'Administrator';

  if (!adminEmail || !adminPassword) {
    return;
  }

  if (bootstrapping) {
    console.log('Admin bootstrap already in progress; skipping duplicate attempt.');
    return;
  }
  bootstrapping = true;

  try {
    const cleanEmail = String(adminEmail).trim().toLowerCase();
    const promoteExisting = process.env.ADMIN_PROMOTE_EXISTING === 'true';

    const existingUser = await client.execute({
      sql: "SELECT id, role FROM users WHERE email = ? LIMIT 1",
      args: [cleanEmail]
    });

    if (existingUser.rows && existingUser.rows.length > 0) {
      const row = existingUser.rows[0];
      if (row.role !== 'admin') {
        if (!promoteExisting) {
          console.log('Admin bootstrap aborted: configured email belongs to a non-admin account. No changes made.');
          return;
        }

        const hashedPassword = await hashPassword(adminPassword);
        const promoted = await client.execute({
          sql: "UPDATE users SET name = ?, password = ?, role = 'admin' WHERE id = ? AND role = ?",
          args: [adminName, hashedPassword, row.id, row.role]
        });
        if (Number(promoted.rowsAffected || 0) !== 1) {
          console.log('Admin bootstrap aborted: target account changed concurrently. No changes made.');
          return;
        }
        console.log('Administrator account promoted successfully.');
        return;
      }

      const hashedPassword = await hashPassword(adminPassword);
      await client.execute({
        sql: "UPDATE users SET name = ?, password = ?, role = 'admin' WHERE id = ?",
        args: [adminName, hashedPassword, row.id]
      });
      console.log('Administrator account updated successfully.');
      return;
    }

    const hashedPassword = await hashPassword(adminPassword);
    await client.execute({
      sql: `INSERT INTO users (name, email, password, role, phone) VALUES (?, ?, ?, ?, ?)`,
      args: [adminName, cleanEmail, hashedPassword, 'admin', '']
    });
    console.log('Administrator account bootstrapped successfully.');
  } finally {
    bootstrapping = false;
  }
}

module.exports = db;
module.exports.dbReady = dbReady;
module.exports.seedDemoData = seedDemoData;
module.exports.bootstrapAdmin = bootstrapAdmin;
module.exports.hashPassword = hashPassword;
