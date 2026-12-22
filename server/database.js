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
    try {
      const res = await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='rooms'");
      const row = res.rows && res.rows.length > 0 ? res.rows[0] : undefined;
      const roomsSql = row && row.sql ? row.sql : '';
      const hasPending = roomsSql.includes("'Pending'");
      const hasUnderReview = roomsSql.includes("'Under Review'");
      const needsRebuild = roomsSql.includes('CHECK') && (!hasPending || !hasUnderReview);
      if (needsRebuild) {
        const cols = 'id, gharbeti_id, owner_id, title, description, rent, tole_area, room_type, amenities, photos, status, tenant_preference, water_type, electricity_rate, latitude, longitude, last_confirmed_at, created_at';
        await client.execute(`PRAGMA foreign_keys=OFF`);
        await client.execute(`CREATE TABLE rooms_new (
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
        await client.execute(`INSERT INTO rooms_new (${cols}) SELECT ${cols} FROM rooms`);
        await client.execute(`DROP TABLE rooms`);
        await client.execute(`ALTER TABLE rooms_new RENAME TO rooms`);
        await client.execute(`PRAGMA foreign_keys=ON`);
        console.log('Rooms table rebuilt with expanded status CHECK constraint.');
      }
    } catch (e) {
      console.error('Rooms status migration error:', e);
    }

    // Run migrations safely
    try { await client.execute(`ALTER TABLE rooms ADD COLUMN tenant_preference TEXT DEFAULT 'Any'`); } catch (e) {}
    try { await client.execute(`ALTER TABLE rooms ADD COLUMN water_type TEXT DEFAULT '24hr Boring'`); } catch (e) {}
    try { await client.execute(`ALTER TABLE rooms ADD COLUMN electricity_rate REAL DEFAULT 13.0`); } catch (e) {}
    try { await client.execute(`ALTER TABLE rooms ADD COLUMN latitude REAL`); } catch (e) {}
    try { await client.execute(`ALTER TABLE rooms ADD COLUMN longitude REAL`); } catch (e) {}
    try { await client.execute(`ALTER TABLE rooms ADD COLUMN last_confirmed_at DATETIME DEFAULT CURRENT_TIMESTAMP`); } catch (e) {}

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
      UNIQUE(room_id, reporter_key)
    )`);

    // Check seed data
    const userCountRes = await client.execute("SELECT COUNT(*) as count FROM users");
    const count = userCountRes.rows[0].count;
    if (count === 0) {
      const hashedPassword = await bcrypt.hash('password123', 10);
      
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

      await client.execute({
        sql: `INSERT INTO users (name, email, password, role, phone) VALUES (?, ?, ?, ?, ?)`,
        args: ['Admin Moderator', 'admin@dhangadhi.com', hashedPassword, 'admin', '9800000000']
      });

      console.log('Default demo data seeded successfully.');
    }
  } catch (err) {
    console.error('Database initialization error:', err);
  }
}

initDb();

module.exports = db;
