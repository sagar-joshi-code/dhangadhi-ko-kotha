const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function loadApp() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dkktest-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-secret';
  process.env.TURSO_DATABASE_URL = `file:${dbPath}`;
  process.env.CLIENT_URL = 'http://localhost:3000';

  // fresh modules per load
  for (const k of Object.keys(require.cache)) {
    if (k.includes(`${path.sep}server${path.sep}index.js`) || k.includes(`${path.sep}server${path.sep}database.js`)) {
      delete require.cache[k];
    }
  }
  const app = require('./index');
  const db = require('./database');
  return { app, db, tmpDir, dbPath };
}

async function startServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function request(baseUrl, route, options = {}) {
  const res = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { res, data };
}

async function register(baseUrl, payload) {
  return request(baseUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
}
async function login(baseUrl, payload) {
  return request(baseUrl, '/api/auth/login', { method: 'POST', body: JSON.stringify(payload) });
}

async function createRoomAsLandlord(baseUrl, overrides = {}) {
  const reg = await register(baseUrl, {
    name: 'Landlord One',
    email: `landlord${Math.random()}@example.com`,
    password: 'password123',
    role: 'gharbeti',
    phone: '9848412345'
  });
  assert.equal(reg.res.status, 201);
  const token = reg.data.token;
  const roomPayload = {
    title: 'Test Room',
    description: 'Nice room',
    rent: 5000,
    tole_area: 'Campus Road',
    room_type: 'Single Room',
    amenities: ['Water'],
    photos: [],
    latitude: 28.6942,
    longitude: 80.5898,
    ...overrides
  };
  const create = await request(baseUrl, '/api/rooms', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(roomPayload)
  });
  return { token, create, landlord: reg.data.user };
}

test('backend API behaviors', async (t) => {
  const { app, db, tmpDir } = loadApp();
  await db.dbReady;
  const { server, baseUrl } = await startServer(app);

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    // best-effort cleanup of temp sqlite files
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  await t.test('auth validation: rejects invalid email and short password on register', async () => {
    const badEmail = await register(baseUrl, { name: 'A', email: 'bad', password: 'password123', role: 'bhada_basne' });
    assert.equal(badEmail.res.status, 400);
    assert.match(badEmail.data.error, /Invalid email/i);

    const shortPw = await register(baseUrl, { name: 'A', email: 'a@example.com', password: 'short', role: 'bhada_basne' });
    assert.equal(shortPw.res.status, 400);
    assert.match(shortPw.data.error, /at least 8/i);
  });

  await t.test('registration roles: accepts tenant/landlord and rejects admin role', async () => {
    const tenant = await register(baseUrl, { name: 'Tenant', email: 'tenant@example.com', password: 'password123', role: 'bhada_basne' });
    assert.equal(tenant.res.status, 201);
    assert.equal(tenant.data.user.role, 'bhada_basne');

    const landlord = await register(baseUrl, { name: 'Landlord', email: 'gharbeti@example.com', password: 'password123', role: 'gharbeti' });
    assert.equal(landlord.res.status, 201);
    assert.equal(landlord.data.user.role, 'gharbeti');

    const admin = await register(baseUrl, { name: 'Admin', email: 'admin@example.com', password: 'password123', role: 'admin' });
    assert.equal(admin.res.status, 400);
    assert.match(admin.data.error, /Invalid role/i);
  });

  await t.test('room creation validation and authz: rejects bad coords and non-landlord', async () => {
    const landlordReg = await register(baseUrl, { name: 'L2', email: 'l2@example.com', password: 'password123', role: 'gharbeti' });
    const landlordToken = landlordReg.data.token;

    const badCoords = await request(baseUrl, '/api/rooms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${landlordToken}` },
      body: JSON.stringify({ title: 'R', rent: 1000, tole_area: 'Hasanpur', latitude: 200, longitude: 80 })
    });
    assert.equal(badCoords.res.status, 400);
    assert.match(badCoords.data.error, /latitude|longitude/i);

    const tenantReg = await register(baseUrl, { name: 'T2', email: 't2@example.com', password: 'password123', role: 'bhada_basne' });
    const tenantToken = tenantReg.data.token;
    const forbidden = await request(baseUrl, '/api/rooms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tenantToken}` },
      body: JSON.stringify({ title: 'R', rent: 1000, tole_area: 'Hasanpur', latitude: 28.7, longitude: 80.6 })
    });
    assert.equal(forbidden.res.status, 403);
  });

  await t.test('room ownership authorization: other landlord cannot update/delete another owner room', async () => {
    const { token: ownerToken, create } = await createRoomAsLandlord(baseUrl);
    assert.equal(create.res.status, 201);
    const roomId = create.data.id;

    const other = await register(baseUrl, { name: 'Other', email: 'other@example.com', password: 'password123', role: 'gharbeti' });
    const otherToken = other.data.token;

    const update = await request(baseUrl, `/api/rooms/${roomId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${otherToken}` },
      body: JSON.stringify({ title: 'Hacked' })
    });
    assert.equal(update.res.status, 403);

    const del = await request(baseUrl, `/api/rooms/${roomId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${otherToken}` }
    });
    assert.equal(del.res.status, 403);

    // owner can still see own listing (private endpoint)
    const mine = await request(baseUrl, '/api/gharbeti/rooms', { headers: { Authorization: `Bearer ${ownerToken}` } });
    assert.equal(mine.res.status, 200);
    assert.ok(mine.data.some(r => r.id === roomId));
  });

  await t.test('inquiry availability: rejects missing/empty message and unavailable/unverified rooms', async () => {
    const { token: ownerToken, create } = await createRoomAsLandlord(baseUrl);
    const roomId = create.data.id;

    const tenant = await register(baseUrl, { name: 'Tenant3', email: 't3@example.com', password: 'password123', role: 'bhada_basne' });
    const tenantToken = tenant.data.token;

    const emptyMsg = await request(baseUrl, '/api/inquiries', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tenantToken}` },
      body: JSON.stringify({ roomId, message: '   ' })
    });
    assert.equal(emptyMsg.res.status, 400);
    assert.match(emptyMsg.data.error, /empty/i);

    // room is pending/unverified by default => cannot inquire
    const pending = await request(baseUrl, '/api/inquiries', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tenantToken}` },
      body: JSON.stringify({ roomId, message: 'Is this available?' })
    });
    assert.equal(pending.res.status, 409);

    // mark verified+available by simulating admin path directly through DB would be invasive; instead create via landlord then use admin bootstrap route? No admin. Use DB update through exported db wrapper.
    await new Promise((resolve, reject) => {
      db.run(`UPDATE rooms SET verification_status='Verified', availability_status='Available', status='Available', last_confirmed_at=CURRENT_TIMESTAMP WHERE id=?`, [roomId], (err) => err ? reject(err) : resolve());
    });

    const ok = await request(baseUrl, '/api/inquiries', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tenantToken}` },
      body: JSON.stringify({ roomId, message: '  Is this available?  ' })
    });
    assert.equal(ok.res.status, 201);

    // make rented then reject
    await new Promise((resolve, reject) => {
      db.run(`UPDATE rooms SET availability_status='Rented', status='Rented' WHERE id=?`, [roomId], (err) => err ? reject(err) : resolve());
    });
    const rented = await request(baseUrl, '/api/inquiries', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tenantToken}` },
      body: JSON.stringify({ roomId, message: 'Still free?' })
    });
    assert.equal(rented.res.status, 409);
  });

  await t.test('inquiry freshness: rejects stale Verified+Available room older than 21 days and does not insert inquiry', async () => {
    const { create } = await createRoomAsLandlord(baseUrl, { title: 'Stale Room' });
    assert.equal(create.res.status, 201);
    const roomId = create.data.id;

    const tenant = await register(baseUrl, { name: 'Tenant Stale', email: `stale${Math.random()}@example.com`, password: 'password123', role: 'bhada_basne' });
    const tenantToken = tenant.data.token;

    await new Promise((resolve, reject) => {
      db.run(
        `UPDATE rooms SET verification_status='Verified', availability_status='Available', status='Available', last_confirmed_at=datetime('now', '-22 days') WHERE id=?`,
        [roomId],
        (err) => (err ? reject(err) : resolve())
      );
    });

    const stale = await request(baseUrl, '/api/inquiries', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tenantToken}` },
      body: JSON.stringify({ roomId, message: 'Is this still available?' })
    });
    assert.equal(stale.res.status, 409);
    assert.match(stale.data.error, /not currently available/i);

    const countRow = await new Promise((resolve, reject) => {
      db.get(`SELECT COUNT(*) AS count FROM inquiries WHERE room_id = ?`, [roomId], (err, row) => (err ? reject(err) : resolve(row)));
    });
    assert.equal(countRow.count, 0);
  });

  await t.test('admin-only endpoints: require admin role and allow admin access', async () => {
    const tenant = await register(baseUrl, { name: 'Tenant4', email: 't4@example.com', password: 'password123', role: 'bhada_basne' });
    const tenantToken = tenant.data.token;

    const forbidden = await request(baseUrl, '/api/admin/rooms', { headers: { Authorization: `Bearer ${tenantToken}` } });
    assert.equal(forbidden.res.status, 403);

    // create an admin directly in DB (bootstrap path not exposed as API)
    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash('adminpass123', 10);
    await new Promise((resolve, reject) => {
      db.run(`INSERT INTO users (name,email,password,role,phone) VALUES (?,?,?,?,?)`, ['Admin', 'admin2@example.com', hash, 'admin', ''], function(err) { err ? reject(err) : resolve(this.lastID); });
    });
    const adminLogin = await login(baseUrl, { email: 'admin2@example.com', password: 'adminpass123' });
    assert.equal(adminLogin.res.status, 200);
    const adminToken = adminLogin.data.token;

    const ok = await request(baseUrl, '/api/admin/rooms', { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(ok.res.status, 200);
    assert.ok(Array.isArray(ok.data));
  });

  await t.test('room photo validation: accepts exactly 5 and empty array; rejects more than 5 on create', async () => {
    const fivePhotos = [
      'https://example.com/1.jpg',
      'https://example.com/2.jpg',
      'https://example.com/3.jpg',
      'https://example.com/4.jpg',
      'https://example.com/5.jpg'
    ];
    const created = await createRoomAsLandlord(baseUrl, { photos: fivePhotos, title: 'Five Photos' });
    assert.equal(created.create.res.status, 201);

    const row = await new Promise((resolve, reject) => {
      db.get(`SELECT photos FROM rooms WHERE id = ?`, [created.create.data.id], (err, r) => err ? reject(err) : resolve(r));
    });
    assert.deepEqual(JSON.parse(row.photos), fivePhotos);

    const empty = await createRoomAsLandlord(baseUrl, { photos: [], title: 'No Photos' });
    assert.equal(empty.create.res.status, 201);
    const emptyRow = await new Promise((resolve, reject) => {
      db.get(`SELECT photos FROM rooms WHERE id = ?`, [empty.create.data.id], (err, r) => err ? reject(err) : resolve(r));
    });
    assert.deepEqual(JSON.parse(emptyRow.photos), []);

    const tooMany = await createRoomAsLandlord(baseUrl, {
      title: 'Too Many',
      photos: ['1','2','3','4','5','6'].map(n => `https://example.com/${n}.jpg`)
    });
    assert.equal(tooMany.create.res.status, 400);
    assert.match(tooMany.create.data.error, /maximum of 5/i);
  });

  await t.test('room photo validation on update: rejects more than 5 and preserves photos when omitted', async () => {
    const initialPhotos = ['https://example.com/a.jpg', 'https://example.com/b.jpg'];
    const { token, create } = await createRoomAsLandlord(baseUrl, { photos: initialPhotos, title: 'Update Photos' });
    assert.equal(create.res.status, 201);
    const roomId = create.data.id;

    const tooMany = await request(baseUrl, `/api/rooms/${roomId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ photos: ['1','2','3','4','5','6'].map(n => `https://example.com/${n}.jpg`) })
    });
    assert.equal(tooMany.res.status, 400);
    assert.match(tooMany.data.error, /maximum of 5/i);

    const omitPhotos = await request(baseUrl, `/api/rooms/${roomId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: 'Updated Title Only' })
    });
    assert.equal(omitPhotos.res.status, 200);

    const row = await new Promise((resolve, reject) => {
      db.get(`SELECT title, photos FROM rooms WHERE id = ?`, [roomId], (err, r) => err ? reject(err) : resolve(r));
    });
    assert.equal(row.title, 'Updated Title Only');
    assert.deepEqual(JSON.parse(row.photos), initialPhotos);
  });
});

const bcrypt = require('bcryptjs');

test('admin bootstrap provisioning', async (t) => {
  function cleanupEnv() {
    delete process.env.ADMIN_NAME;
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_PROMOTE_EXISTING;
  }

  function getUser(db, email) {
    return new Promise((resolve, reject) => {
      db.get('SELECT id, name, email, password, role FROM users WHERE email = ?', [email], (err, row) => err ? reject(err) : resolve(row));
    });
  }

  function countAdmins(db) {
    return new Promise((resolve, reject) => {
      db.get("SELECT COUNT(*) as count FROM users WHERE role = 'admin'", (err, row) => err ? reject(err) : resolve(Number(row.count)));
    });
  }

  function insertUser(db, { name, email, password, role, phone = '' }) {
    return new Promise((resolve, reject) => {
      db.run('INSERT INTO users (name, email, password, role, phone) VALUES (?, ?, ?, ?, ?)', [name, email, password, role, phone], function(err) {
        if (err) reject(err); else resolve(this.lastID);
      });
    });
  }

  async function setup(t) {
    cleanupEnv();
    const { db, tmpDir } = loadApp();
    await db.dbReady;
    t.after(() => {
      cleanupEnv();
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    });
    return db;
  }

  await t.test("updates an existing admin's name and password", async (t) => {
    const db = await setup(t);
    const oldHash = await db.hashPassword('oldpass123');
    await insertUser(db, { name: 'Old Name', email: 'admin@example.com', password: oldHash, role: 'admin', phone: '9800000000' });

    process.env.ADMIN_EMAIL = '  ADMIN@EXAMPLE.COM  ';
    process.env.ADMIN_PASSWORD = 'newpass123';
    process.env.ADMIN_NAME = 'New Admin Name';
    await db.bootstrapAdmin();

    const user = await getUser(db, 'admin@example.com');
    assert.equal(user.name, 'New Admin Name');
    assert.equal(user.role, 'admin');
    assert.equal(await bcrypt.compare('newpass123', user.password), true);
    assert.equal(await bcrypt.compare('oldpass123', user.password), false);
    assert.equal(await countAdmins(db), 1);
  });

  await t.test('creates the configured admin when another admin already exists', async (t) => {
    const db = await setup(t);
    const existingHash = await db.hashPassword('existingpass');
    await insertUser(db, { name: 'Existing Admin', email: 'existing@example.com', password: existingHash, role: 'admin', phone: '' });

    process.env.ADMIN_EMAIL = 'second@example.com';
    process.env.ADMIN_PASSWORD = 'secondpass123';
    process.env.ADMIN_NAME = 'Second Admin';
    await db.bootstrapAdmin();

    const existing = await getUser(db, 'existing@example.com');
    const second = await getUser(db, 'second@example.com');
    assert.equal(existing.name, 'Existing Admin');
    assert.equal(existing.role, 'admin');
    assert.equal(await bcrypt.compare('existingpass', existing.password), true);
    assert.equal(second.name, 'Second Admin');
    assert.equal(second.role, 'admin');
    assert.equal(await bcrypt.compare('secondpass123', second.password), true);
    assert.equal(await countAdmins(db), 2);
  });

  await t.test('refuses to modify an existing non-admin account when promotion is absent', async (t) => {
    const db = await setup(t);
    const userHash = await db.hashPassword('userpass123');
    await insertUser(db, { name: 'Regular User', email: 'person@example.com', password: userHash, role: 'bhada_basne', phone: '9811111111' });

    process.env.ADMIN_EMAIL = 'person@example.com';
    process.env.ADMIN_PASSWORD = 'adminpass123';
    process.env.ADMIN_NAME = 'Should Not Apply';
    delete process.env.ADMIN_PROMOTE_EXISTING;
    await db.bootstrapAdmin();

    const user = await getUser(db, 'person@example.com');
    assert.equal(user.name, 'Regular User');
    assert.equal(user.role, 'bhada_basne');
    assert.equal(await bcrypt.compare('userpass123', user.password), true);
    assert.equal(await bcrypt.compare('adminpass123', user.password), false);
    assert.equal(await countAdmins(db), 0);
  });

  await t.test("promotes only the exact matching non-admin when ADMIN_PROMOTE_EXISTING='true'", async (t) => {
    const db = await setup(t);
    const userHash = await db.hashPassword('userpass123');
    const otherHash = await db.hashPassword('otherpass123');
    const targetId = await insertUser(db, { name: 'Regular User', email: 'person@example.com', password: userHash, role: 'bhada_basne', phone: '9811111111' });
    await insertUser(db, { name: 'Other User', email: 'other@example.com', password: otherHash, role: 'gharbeti', phone: '9822222222' });

    process.env.ADMIN_EMAIL = 'person@example.com';
    process.env.ADMIN_PASSWORD = 'adminpass123';
    process.env.ADMIN_NAME = 'Promoted Admin';
    process.env.ADMIN_PROMOTE_EXISTING = 'true';
    await db.bootstrapAdmin();

    const promoted = await getUser(db, 'person@example.com');
    const other = await getUser(db, 'other@example.com');
    assert.equal(promoted.id, targetId);
    assert.equal(promoted.email, 'person@example.com');
    assert.equal(promoted.name, 'Promoted Admin');
    assert.equal(promoted.role, 'admin');
    assert.equal(await bcrypt.compare('adminpass123', promoted.password), true);
    assert.equal(await bcrypt.compare('userpass123', promoted.password), false);

    // preserved fields / other records unchanged
    const promotedRow = await new Promise((resolve, reject) => {
      db.get('SELECT id, email, phone, role FROM users WHERE email = ?', ['person@example.com'], (err, row) => err ? reject(err) : resolve(row));
    });
    assert.equal(promotedRow.id, targetId);
    assert.equal(promotedRow.email, 'person@example.com');
    assert.equal(promotedRow.phone, '9811111111');
    assert.equal(promotedRow.role, 'admin');

    assert.equal(other.name, 'Other User');
    assert.equal(other.role, 'gharbeti');
    assert.equal(await bcrypt.compare('otherpass123', other.password), true);
    assert.equal(await countAdmins(db), 1);
  });

  await t.test("promotion is refused when ADMIN_PROMOTE_EXISTING is not exactly 'true'", async (t) => {
    const db = await setup(t);
    const userHash = await db.hashPassword('userpass123');
    await insertUser(db, { name: 'Regular User', email: 'person@example.com', password: userHash, role: 'bhada_basne', phone: '9811111111' });

    process.env.ADMIN_EMAIL = 'person@example.com';
    process.env.ADMIN_PASSWORD = 'adminpass123';
    process.env.ADMIN_NAME = 'Should Not Apply';
    process.env.ADMIN_PROMOTE_EXISTING = 'TRUE';
    await db.bootstrapAdmin();

    const user = await getUser(db, 'person@example.com');
    assert.equal(user.role, 'bhada_basne');
    assert.equal(user.name, 'Regular User');
    assert.equal(await bcrypt.compare('userpass123', user.password), true);
    assert.equal(await countAdmins(db), 0);
  });

  await t.test('repeated sequential bootstrap calls do not create duplicate accounts', async (t) => {
    const db = await setup(t);

    process.env.ADMIN_EMAIL = 'repeat@example.com';
    process.env.ADMIN_PASSWORD = 'repeatpass123';
    process.env.ADMIN_NAME = 'Repeat Admin';
    await db.bootstrapAdmin();
    await db.bootstrapAdmin();
    await db.bootstrapAdmin();

    const user = await getUser(db, 'repeat@example.com');
    assert.equal(user.name, 'Repeat Admin');
    assert.equal(user.role, 'admin');
    assert.equal(await bcrypt.compare('repeatpass123', user.password), true);
    assert.equal(await countAdmins(db), 1);
  });
});
