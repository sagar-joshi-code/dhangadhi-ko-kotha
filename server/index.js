const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const helmet = require('helmet');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const cloudinary = require('cloudinary').v2;
const multer = require('multer');
require('dotenv').config();

const db = require('./database');

const app = express();
const PORT = process.env.PORT || 5000;

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET && require.main === module) {
  console.error('FATAL: JWT_SECRET environment variable is missing.');
  process.exit(1);
}
const CLIENT_URL = process.env.CLIENT_URL || process.env.FRONTEND_URL || 'http://localhost:3000';

if (process.env.CLOUDINARY_URL) {
  cloudinary.config();
} else if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
}
console.log("Cloudinary check:", {
  hasCloudinaryUrl: Boolean(process.env.CLOUDINARY_URL),
  cloudName: cloudinary.config().cloud_name,
  apiKey: cloudinary.config().api_key,
  secretLength: (cloudinary.config().api_secret || "").length,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, and WebP images under 5MB are allowed'));
    }
  }
});

app.use(helmet());
app.use(cors({ origin: CLIENT_URL, credentials: true }));
app.use(express.json());

// Rate limiters for auth and inquiries routes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // limit each IP to 20 requests per windowMs
  message: { error: 'Too many authentication attempts, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const inquiriesLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { error: 'Too many inquiries, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/inquiries', inquiriesLimiter);

// Dedicated rate limiter for the reporting endpoint to protect against automated abuse.
// Keyed by authenticated user ID when a valid token is present, otherwise by client IP
// using express-rate-limit's built-in ipKeyGenerator (IPv6-safe subnet normalization).
function reporterKeyFor(req) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded && decoded.id) return `user:${decoded.id}`;
    } catch (e) {
      // Invalid/expired token -> fall back to IP-based limiting
    }
  }
  return `ip:${ipKeyGenerator(req.ip)}`;
}

const reportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // max 5 reports per window per reporter
  keyGenerator: reporterKeyFor,
  message: { error: 'Too many reports, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use('/api/rooms/:id/report', reportLimiter);

// Validation regex helpers
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const nepaliPhoneRegex = /^(\+977)?9[78]\d{8}$/;

// Middleware to authenticate JWT
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access token required' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
  });
}

// Auth: Register
app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password, role, phone } = req.body;
    if (!name || !email || !password || !role) {
      return res.status(400).json({ error: 'All required fields must be filled' });
    }

    const cleanName = String(name).trim();
    const cleanEmail = String(email).trim().toLowerCase();

    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long' });
    }

    if (!['gharbeti', 'bhada_basne'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }

    const cleanPhone = phone ? String(phone).trim() : '';
    if (cleanPhone && !nepaliPhoneRegex.test(cleanPhone)) {
      return res.status(400).json({ error: 'Please enter a valid Nepali mobile number (98XXXXXXXX, 97XXXXXXXX, or with the +977 country code)' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    db.run(
      `INSERT INTO users (name, email, password, role, phone) VALUES (?, ?, ?, ?, ?)`,
      [cleanName, cleanEmail, hashedPassword, role, cleanPhone],
      function(err) {
        if (err) {
          if (err.message.includes('UNIQUE constraint failed')) {
            return res.status(400).json({ error: 'Email already registered' });
          }
          return res.status(500).json({ error: err.message });
        }
        const userId = this.lastID;
        const token = jwt.sign({ id: userId, email: cleanEmail, role, name: cleanName }, JWT_SECRET, { expiresIn: '7d' });
        res.status(201).json({
          token,
          user: { id: userId, name: cleanName, email: cleanEmail, role, phone: cleanPhone }
        });
      }
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Auth: Login
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }

  const cleanEmail = String(email).trim().toLowerCase();
  if (!emailRegex.test(cleanEmail)) {
    return res.status(400).json({ error: 'Invalid email format' });
  }

  db.get(`SELECT * FROM users WHERE email = ?`, [cleanEmail], async (err, user) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!user) return res.status(400).json({ error: 'Invalid email or password' });

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) return res.status(400).json({ error: 'Invalid email or password' });

    const token = jwt.sign({ id: user.id, email: user.email, role: user.role, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone }
    });
  });
});

// Get Current User Profile
app.get('/api/auth/me', authenticateToken, (req, res) => {
  db.get(`SELECT id, name, email, role, phone FROM users WHERE id = ?`, [req.user.id], (err, user) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
  });
});

// Get all public rooms (verified, available, fresh listings only for discovery)
// The gharbeti_id query parameter is ignored on the public endpoint.
app.get('/api/rooms', (req, res) => {
  let query = `SELECT r.*, u.name as gharbeti_name, u.phone as gharbeti_phone FROM rooms r JOIN users u ON r.gharbeti_id = u.id WHERE r.verification_status = 'Verified' AND r.availability_status = 'Available' AND r.last_confirmed_at >= datetime('now', '-21 days')`;
  let params = [];

  const { minRent, maxRent, tole_area, room_type } = req.query;

  if (minRent) {
    query += ` AND r.rent >= ?`;
    params.push(Number(minRent));
  }
  if (maxRent) {
    query += ` AND r.rent <= ?`;
    params.push(Number(maxRent));
  }
  if (tole_area) {
    query += ` AND r.tole_area LIKE ?`;
    params.push(`%${String(tole_area).trim()}%`);
  }
  if (room_type) {
    query += ` AND r.room_type = ?`;
    params.push(String(room_type).trim());
  }

  query += ` ORDER BY r.created_at DESC`;

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    const rooms = rows.map(row => ({
      ...row,
      amenities: row.amenities ? row.amenities.split(',').map(s => s.trim()) : [],
      photos: row.photos ? JSON.parse(row.photos) : []
    }));
    res.json(rooms);
  });
});

// Get single room by ID (public discovery only)
// Returns 404 for unverified, rented, or expired listings so private rooms cannot be guessed by ID.
// Never exposes the landlord's email address.
app.get('/api/rooms/:id', (req, res) => {
  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  db.get(
    `SELECT r.*, u.name as gharbeti_name, u.phone as gharbeti_phone 
     FROM rooms r JOIN users u ON r.gharbeti_id = u.id 
     WHERE r.id = ? AND r.verification_status = 'Verified' AND r.availability_status = 'Available' AND r.last_confirmed_at >= datetime('now', '-21 days')`,
    [roomId],
    (err, row) => {
      if (err) return res.status(500).json({ error: err.message });
      if (!row) return res.status(404).json({ error: 'Room not found' });
      
      const room = {
        ...row,
        amenities: row.amenities ? row.amenities.split(',').map(s => s.trim()) : [],
        photos: row.photos ? JSON.parse(row.photos) : []
      };
      res.json(room);
    }
  );
});

// Landlord: Get own listings (authenticated Gharbeti only)
// Uses the JWT subject (req.user.id); never trusts an arbitrary gharbeti_id query parameter.
// Returns the authenticated landlord's own listings, including pending and rejected listings.
app.get('/api/gharbeti/rooms', authenticateToken, (req, res) => {
  if (req.user.role !== 'gharbeti') {
    return res.status(403).json({ error: 'Gharbeti access required' });
  }

  const landlordId = req.user.id;

  db.all(
    `SELECT r.*, u.name as gharbeti_name, u.phone as gharbeti_phone FROM rooms r JOIN users u ON r.gharbeti_id = u.id WHERE r.gharbeti_id = ? ORDER BY r.created_at DESC`,
    [landlordId],
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });
      const rooms = rows.map(row => ({
        ...row,
        amenities: row.amenities ? row.amenities.split(',').map(s => s.trim()) : [],
        photos: row.photos ? JSON.parse(row.photos) : []
      }));
      res.json(rooms);
    }
  );
});

function isCoordMissing(value) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function parseCoordinate(value) {
  if (isCoordMissing(value)) return { missing: true, value: NaN };
  if (typeof value === 'string' && value.trim() === '') return { missing: true, value: NaN };
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  return { missing: false, value: num };
}

function isValidLatitude(num) {
  return Number.isFinite(num) && num >= -90 && num <= 90;
}

function isValidLongitude(num) {
  return Number.isFinite(num) && num >= -180 && num <= 180;
}

// Create room (Gharbeti only)
app.post('/api/rooms', authenticateToken, (req, res) => {
  if (req.user.role !== 'gharbeti') {
    return res.status(403).json({ error: 'Only Gharbeti can add rooms' });
  }

  const { title, description, rent, tole_area, room_type, amenities, photos, status, tenant_preference, water_type, electricity_rate, latitude, longitude } = req.body;
  if (!title || rent === undefined || !tole_area) {
    return res.status(400).json({ error: 'Title, rent and tole/area are required' });
  }

  const numRent = Number(rent);
  if (isNaN(numRent) || numRent <= 0) {
    return res.status(400).json({ error: 'NPR rent must be a number greater than 0' });
  }

  const latParsed = parseCoordinate(latitude);
  const lngParsed = parseCoordinate(longitude);

  if (latParsed.missing || lngParsed.missing || !isValidLatitude(latParsed.value) || !isValidLongitude(lngParsed.value)) {
    return res.status(400).json({ error: 'Valid latitude (-90 to 90) and longitude (-180 to 180) are required' });
  }

  const numLat = latParsed.value;
  const numLng = lngParsed.value;

  const cleanTitle = String(title).trim();
  const cleanDescription = description ? String(description).trim() : '';
  const cleanTole = String(tole_area).trim();
  const cleanRoomType = room_type ? String(room_type).trim() : 'Single Room';
  const cleanStatus = 'Pending'; // legacy column; new listings start Pending (not self-approvable)

  const cleanTenantPref = tenant_preference && ['Any', 'Student/Bachelor', 'Family'].includes(tenant_preference) ? tenant_preference : 'Any';
  const cleanWaterType = water_type && ['24hr Boring', 'Drinking + Boring', 'Scheduled'].includes(water_type) ? water_type : '24hr Boring';
  const numElectricity = electricity_rate !== undefined ? Number(electricity_rate) : 13.0;

  if (photos !== undefined) {
    if (!Array.isArray(photos)) {
      return res.status(400).json({ error: 'Photos must be an array' });
    }
    if (photos.length > 5) {
      return res.status(400).json({ error: 'A maximum of 5 photos is allowed' });
    }
  }

  const amenitiesStr = Array.isArray(amenities) ? amenities.map(s => String(s).trim()).filter(Boolean).join(', ') : (amenities ? String(amenities).trim() : '');
  const photosArray = photos === undefined
    ? ['https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80']
    : photos.map(p => String(p).trim());
  const photosJson = JSON.stringify(photosArray);

  db.run(
    `INSERT INTO rooms (gharbeti_id, owner_id, title, description, rent, tole_area, room_type, amenities, photos, status, verification_status, availability_status, tenant_preference, water_type, electricity_rate, latitude, longitude, last_confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
    [req.user.id, req.user.id, cleanTitle, cleanDescription, numRent, cleanTole, cleanRoomType, amenitiesStr, photosJson, cleanStatus, 'Pending', 'Available', cleanTenantPref, cleanWaterType, numElectricity, numLat, numLng],
    function(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.status(201).json({ id: this.lastID, message: 'Room created successfully' });
    }
  );
});

// Report a room (optional auth; dedup per authenticated user id or client IP)
app.post('/api/rooms/:id/report', async (req, res) => {
  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  const allowedReasons = [
    'Fake photo or details',
    'Asked advance money',
    'Broker pretending to be owner',
    'Already rented'
  ];
  const { reason } = req.body;
  if (!reason || !allowedReasons.includes(reason)) {
    return res.status(400).json({ error: 'Invalid report reason' });
  }

  // Optional authentication: identify by user ID when logged in, else by IP.
  let reporterKey;
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded && decoded.id) reporterKey = `user:${decoded.id}`;
    } catch (e) {
      // Invalid token -> fall through to IP-based identifier
    }
  }
  if (!reporterKey) reporterKey = `ip:${ipKeyGenerator(req.ip)}`;

  db.get(`SELECT id FROM rooms WHERE id = ?`, [roomId], (err, room) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!room) return res.status(404).json({ error: 'Room not found' });

    db.run(
      `INSERT OR IGNORE INTO room_reports (room_id, reason, reporter_key) VALUES (?, ?, ?)`,
      [roomId, reason, reporterKey],
      function(err) {
        if (err) return res.status(500).json({ error: err.message });
        if (this.changes === 0) {
          return res.status(409).json({ error: 'You have already reported this listing.' });
        }
        res.status(201).json({ message: 'Listing reported successfully', report_id: this.lastID });
      }
    );
  });
});

// Update room (Owner Gharbeti only)
app.put('/api/rooms/:id', authenticateToken, (req, res) => {
  if (req.user.role !== 'gharbeti') {
    return res.status(403).json({ error: 'Only Gharbeti can update rooms' });
  }

  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  db.get(`SELECT * FROM rooms WHERE id = ?`, [roomId], (err, room) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!room) return res.status(404).json({ error: 'Room not found' });
    
    const ownerId = room.owner_id !== undefined ? room.owner_id : room.gharbeti_id;
    if (ownerId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized: owner_id mismatch' });
    }

    const { title, description, rent, tole_area, room_type, amenities, photos, status, availability_status, tenant_preference, water_type, electricity_rate, latitude, longitude } = req.body;
    
    let newRent = room.rent;
    if (rent !== undefined) {
      const numRent = Number(rent);
      if (isNaN(numRent) || numRent <= 0) {
        return res.status(400).json({ error: 'NPR rent must be a number greater than 0' });
      }
      newRent = numRent;
    }

    let newLat = room.latitude;
    let newLng = room.longitude;

    if (latitude !== undefined || longitude !== undefined) {
      const latParsed = parseCoordinate(latitude);
      const lngParsed = parseCoordinate(longitude);
      if (latParsed.missing || lngParsed.missing) {
        return res.status(400).json({ error: 'Both latitude and longitude are required' });
      }
      if (!isValidLatitude(latParsed.value) || !isValidLongitude(lngParsed.value)) {
        return res.status(400).json({ error: 'Valid latitude (-90 to 90) and longitude (-180 to 180) are required' });
      }
      newLat = latParsed.value;
      newLng = lngParsed.value;
    }

    const cleanTitle = title !== undefined ? String(title).trim() : room.title;
    const cleanDescription = description !== undefined ? String(description).trim() : room.description;
    const cleanTole = tole_area !== undefined ? String(tole_area).trim() : room.tole_area;
    const cleanRoomType = room_type !== undefined ? String(room_type).trim() : room.room_type;
    const cleanStatus = status !== undefined && ['Available', 'Rented', 'Pending', 'Under Review'].includes(status) ? status : room.status;

    // Only a verified owner may change availability_status; never change verification_status here.
    let newAvailability = room.availability_status;
    if (availability_status !== undefined && ['Available', 'Rented'].includes(availability_status)) {
      if (room.verification_status === 'Verified') {
        newAvailability = availability_status;
      }
    }

    const cleanTenantPref = tenant_preference !== undefined && ['Any', 'Student/Bachelor', 'Family'].includes(tenant_preference) ? tenant_preference : room.tenant_preference;
    const cleanWaterType = water_type !== undefined && ['24hr Boring', 'Drinking + Boring', 'Scheduled'].includes(water_type) ? water_type : room.water_type;
    const numElectricity = electricity_rate !== undefined ? Number(electricity_rate) : room.electricity_rate;

    const amenitiesStr = Array.isArray(amenities) 
      ? amenities.map(s => String(s).trim()).filter(Boolean).join(', ') 
      : (amenities !== undefined ? String(amenities).trim() : room.amenities);

    if (photos !== undefined) {
      if (!Array.isArray(photos)) {
        return res.status(400).json({ error: 'Photos must be an array' });
      }
      if (photos.length > 5) {
        return res.status(400).json({ error: 'A maximum of 5 photos is allowed' });
      }
    }

    const photosJson = photos === undefined
      ? room.photos
      : JSON.stringify(photos.map(p => String(p).trim()));

    db.run(
      `UPDATE rooms SET title = ?, description = ?, rent = ?, tole_area = ?, room_type = ?, amenities = ?, photos = ?, status = ?, verification_status = ?, availability_status = ?, tenant_preference = ?, water_type = ?, electricity_rate = ?, latitude = ?, longitude = ? WHERE id = ?`,
      [
        cleanTitle,
        cleanDescription,
        newRent,
        cleanTole,
        cleanRoomType,
        amenitiesStr,
        photosJson,
        cleanStatus,
        room.verification_status,
        newAvailability,
        cleanTenantPref,
        cleanWaterType,
        numElectricity,
        newLat,
        newLng,
        roomId
      ],
      (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Room updated successfully' });
      }
    );
  });
});

// Delete room (Owner Gharbeti or Admin)
app.delete('/api/rooms/:id', authenticateToken, (req, res) => {
  if (req.user.role !== 'gharbeti' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only Gharbeti or Admin can delete rooms' });
  }

  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  db.get(`SELECT * FROM rooms WHERE id = ?`, [roomId], (err, room) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!room) return res.status(404).json({ error: 'Room not found' });
    
    const ownerId = room.owner_id !== undefined ? room.owner_id : room.gharbeti_id;
    if (req.user.role !== 'admin' && ownerId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized: Can only delete your own rooms' });
    }

    db.run(`DELETE FROM inquiries WHERE room_id = ?`, [roomId], (err) => {
      if (err) return res.status(500).json({ error: err.message });
      db.run(`DELETE FROM rooms WHERE id = ?`, [roomId], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Room deleted successfully' });
      });
    });
  });
});

// Refresh room freshness (Gharbeti only)
app.post('/api/rooms/:id/refresh', authenticateToken, (req, res) => {
  if (req.user.role !== 'gharbeti') {
    return res.status(403).json({ error: 'Only Gharbeti can refresh rooms' });
  }

  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  db.get(`SELECT * FROM rooms WHERE id = ?`, [roomId], (err, room) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!room) return res.status(404).json({ error: 'Room not found' });

    const ownerId = room.owner_id !== undefined ? room.owner_id : room.gharbeti_id;
    if (ownerId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized: owner_id mismatch' });
    }

    db.run(
      `UPDATE rooms SET last_confirmed_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [roomId],
      (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Room refreshed successfully' });
      }
    );
  });
});

app.put('/api/rooms/:id/refresh', authenticateToken, (req, res) => {
  if (req.user.role !== 'gharbeti') {
    return res.status(403).json({ error: 'Only Gharbeti can refresh rooms' });
  }

  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  db.get(`SELECT * FROM rooms WHERE id = ?`, [roomId], (err, room) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!room) return res.status(404).json({ error: 'Room not found' });

    const ownerId = room.owner_id !== undefined ? room.owner_id : room.gharbeti_id;
    if (ownerId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized: owner_id mismatch' });
    }

    db.run(
      `UPDATE rooms SET last_confirmed_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [roomId],
      (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Room refreshed successfully' });
      }
    );
  });
});

// Admin: Get all rooms for moderation
app.get('/api/admin/rooms', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }

  db.all(
    `SELECT r.*, u.name as gharbeti_name, u.phone as gharbeti_phone FROM rooms r JOIN users u ON r.gharbeti_id = u.id ORDER BY r.created_at DESC`,
    [],
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });
      const rooms = rows.map(row => ({
        ...row,
        amenities: row.amenities ? row.amenities.split(',').map(s => s.trim()) : [],
        photos: row.photos ? JSON.parse(row.photos) : []
      }));
      res.json(rooms);
    }
  );
});

// Admin: Approve a reported room
app.patch('/api/admin/rooms/:id/approve', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }

  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  db.run(
    `UPDATE rooms SET verification_status = 'Verified', availability_status = 'Available', status = 'Available', last_confirmed_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [roomId],
    function(err) {
      if (err) return res.status(500).json({ error: err.message });
      if (this.changes === 0) return res.status(404).json({ error: 'Room not found' });
      res.json({ message: 'Room approved successfully', verification_status: 'Verified', availability_status: 'Available' });
    }
  );
});

// Admin: Reject a room
app.patch('/api/admin/rooms/:id/reject', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }

  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  db.run(
    `UPDATE rooms SET verification_status = 'Rejected', availability_status = 'Available' WHERE id = ?`,
    [roomId],
    function(err) {
      if (err) return res.status(500).json({ error: err.message });
      if (this.changes === 0) return res.status(404).json({ error: 'Room not found' });
      res.json({ message: 'Room rejected successfully', verification_status: 'Rejected' });
    }
  );
});

// Admin: Move a room to Under Review
app.patch('/api/admin/rooms/:id/under-review', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }

  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  db.run(
    `UPDATE rooms SET verification_status = 'Under Review', status = 'Under Review' WHERE id = ?`,
    [roomId],
    function(err) {
      if (err) return res.status(500).json({ error: err.message });
      if (this.changes === 0) return res.status(404).json({ error: 'Room not found' });
      res.json({ message: 'Room moved to Under Review', verification_status: 'Under Review' });
    }
  );
});

// Admin: Retrieve all reports (authenticated administrator only)
app.get('/api/admin/reports', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }

  db.all(
    `SELECT rr.id, rr.room_id, rr.reason, rr.reporter_key, rr.created_at, rr.status,
            rr.resolved_by, rr.resolved_at, rr.resolution_note,
            r.id as room_exists_id, r.title as room_title, r.tole_area
     FROM room_reports rr
     LEFT JOIN rooms r ON rr.room_id = r.id
     ORDER BY rr.created_at DESC`,
    [],
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });
      const reports = (rows || []).map(row => ({
        ...row,
        room_exists: row.room_exists_id !== null && row.room_exists_id !== undefined
      }));
      res.json(reports);
    }
  );
});

// Helper: apply a moderation action to a report (authorized admin only)
function applyReportAction(req, res, reportId, newStatus, resolutionNote) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }

  const id = Number(reportId);
  if (isNaN(id)) return res.status(400).json({ error: 'Invalid report ID' });

  db.get(`SELECT id, status FROM room_reports WHERE id = ?`, [id], (err, report) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!report) return res.status(404).json({ error: 'Report not found' });

    const isTerminal = newStatus === 'resolved' || newStatus === 'dismissed';
    const resolvedAtExpr = isTerminal ? 'CURRENT_TIMESTAMP' : 'NULL';

    db.run(
      `UPDATE room_reports
       SET status = ?, resolved_by = ?, resolved_at = ${resolvedAtExpr}, resolution_note = ?
       WHERE id = ?`,
      [newStatus, req.user.id, resolutionNote || null, id],
      function(err) {
        if (err) return res.status(500).json({ error: err.message });
        if (this.changes === 0) return res.status(404).json({ error: 'Report not found' });
        res.json({ message: `Report marked as ${newStatus}`, id, status: newStatus });
      }
    );
  });
}

// Admin: Review a report
app.patch('/api/admin/reports/:id/review', authenticateToken, (req, res) => {
  applyReportAction(req, res, req.params.id, 'reviewed', req.body.note || null);
});

// Admin: Mark a listing Under Review (from a report)
app.patch('/api/admin/reports/:id/under-review', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }

  const reportId = Number(req.params.id);
  if (isNaN(reportId)) return res.status(400).json({ error: 'Invalid report ID' });

  db.get(
    `SELECT rr.room_id, r.id as room_exists_id
     FROM room_reports rr
     LEFT JOIN rooms r ON rr.room_id = r.id
     WHERE rr.id = ?`,
    [reportId],
    (err, report) => {
      if (err) return res.status(500).json({ error: err.message });
      if (!report) return res.status(404).json({ error: 'Report not found' });
      if (report.room_exists_id === null || report.room_exists_id === undefined) {
        return res.status(409).json({ error: 'Associated room has been deleted; cannot mark listing Under Review' });
      }

      db.run(
        `UPDATE rooms SET verification_status = 'Under Review', status = 'Under Review' WHERE id = ?`,
        [report.room_id],
        (err) => {
          if (err) return res.status(500).json({ error: err.message });
          applyReportAction(req, res, reportId, 'under-review', req.body.note || null);
        }
      );
    }
  );
});

// Admin: Dismiss an invalid report
app.patch('/api/admin/reports/:id/dismiss', authenticateToken, (req, res) => {
  applyReportAction(req, res, req.params.id, 'dismissed', req.body.note || null);
});

// Admin: Resolve a report
app.patch('/api/admin/reports/:id/resolve', authenticateToken, (req, res) => {
  applyReportAction(req, res, req.params.id, 'resolved', req.body.note || null);
});

// Toggle room status (Owner Gharbeti only)
app.patch('/api/rooms/:id/status', authenticateToken, (req, res) => {
  if (req.user.role !== 'gharbeti') {
    return res.status(403).json({ error: 'Only Gharbeti can update room status' });
  }

  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  db.get(`SELECT * FROM rooms WHERE id = ?`, [roomId], (err, room) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!room) return res.status(404).json({ error: 'Room not found' });
    
    const ownerId = room.owner_id !== undefined ? room.owner_id : room.gharbeti_id;
    if (ownerId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized: owner_id mismatch' });
    }

    const { status } = req.body;
    // Only a verified owner may toggle availability between Available and Rented.
    let newStatus = room.status;
    if (room.verification_status === 'Verified') {
      newStatus = status !== undefined && ['Available', 'Rented'].includes(status)
        ? status
        : (room.status === 'Available' ? 'Rented' : 'Available');
    }
    const newAvailability = newStatus === 'Rented' ? 'Rented' : 'Available';

    db.run(
      `UPDATE rooms SET status = ?, availability_status = ? WHERE id = ?`,
      [newStatus, newAvailability, roomId],
      (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Room status updated successfully', status: newStatus, availability_status: newAvailability });
      }
    );
  });
});

app.put('/api/rooms/:id/status', authenticateToken, (req, res) => {
  if (req.user.role !== 'gharbeti') {
    return res.status(403).json({ error: 'Only Gharbeti can update room status' });
  }

  const roomId = Number(req.params.id);
  if (isNaN(roomId)) return res.status(400).json({ error: 'Invalid room ID' });

  db.get(`SELECT * FROM rooms WHERE id = ?`, [roomId], (err, room) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!room) return res.status(404).json({ error: 'Room not found' });
    
    const ownerId = room.owner_id !== undefined ? room.owner_id : room.gharbeti_id;
    if (ownerId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized: owner_id mismatch' });
    }

    const { status } = req.body;
    let newStatus = room.status;
    if (room.verification_status === 'Verified') {
      newStatus = status !== undefined && ['Available', 'Rented'].includes(status)
        ? status
        : (room.status === 'Available' ? 'Rented' : 'Available');
    }
    const newAvailability = newStatus === 'Rented' ? 'Rented' : 'Available';

    db.run(
      `UPDATE rooms SET status = ?, availability_status = ? WHERE id = ?`,
      [newStatus, newAvailability, roomId],
      (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Room status updated successfully', status: newStatus, availability_status: newAvailability });
      }
    );
  });
});

// Get inquiries (for logged-in Gharbeti or Bhada Basne)
app.get('/api/inquiries', authenticateToken, (req, res) => {
  let query = `
    SELECT i.*, r.title as room_title, r.tole_area, r.rent, 
           sender.name as sender_name, sender.phone as sender_phone, sender.email as sender_email,
           recipient.name as recipient_name 
    FROM inquiries i
    JOIN rooms r ON i.room_id = r.id
    JOIN users sender ON i.sender_id = sender.id
    JOIN users recipient ON i.recipient_id = recipient.id
    WHERE 
  `;
  let params = [];

  if (req.user.role === 'gharbeti') {
    query += `i.recipient_id = ?`;
    params.push(req.user.id);
  } else {
    query += `i.sender_id = ?`;
    params.push(req.user.id);
  }

  query += ` ORDER BY i.created_at DESC`;

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// Send an inquiry message
app.post('/api/inquiries', authenticateToken, (req, res) => {
  const { roomId, message, phone } = req.body;
  if (!roomId || message === undefined || message === null) {
    return res.status(400).json({ error: 'Room ID and message are required' });
  }

  const cleanRoomId = Number(roomId);
  if (isNaN(cleanRoomId)) return res.status(400).json({ error: 'Invalid room ID' });

  const cleanMessage = String(message).trim();
  if (!cleanMessage) {
    return res.status(400).json({ error: 'Message cannot be empty' });
  }

  const cleanPhone = phone ? String(phone).trim() : (req.user.phone || '');
  if (cleanPhone && !nepaliPhoneRegex.test(cleanPhone)) {
    return res.status(400).json({ error: 'Please enter a valid Nepali mobile number (98XXXXXXXX, 97XXXXXXXX, or with the +977 country code)' });
  }

  db.get(
    `SELECT *, (verification_status = 'Verified' AND availability_status = 'Available' AND last_confirmed_at >= datetime('now', '-21 days')) AS is_publicly_eligible FROM rooms WHERE id = ?`,
    [cleanRoomId],
    (err, room) => {
      if (err) return res.status(500).json({ error: err.message });
      if (!room) return res.status(404).json({ error: 'Room not found' });
      if (!room.is_publicly_eligible) {
        return res.status(409).json({ error: 'This room is not currently available for inquiries' });
      }

      db.run(
        `INSERT INTO inquiries (room_id, sender_id, recipient_id, message, phone) VALUES (?, ?, ?, ?, ?)`,
        [cleanRoomId, req.user.id, room.gharbeti_id, cleanMessage, cleanPhone],
        function(err) {
          if (err) return res.status(500).json({ error: err.message });
          res.status(201).json({ id: this.lastID, message: 'Inquiry sent successfully' });
        }
      );
    }
  );
});

// Upload image to Cloudinary
app.post('/api/upload', authenticateToken, upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file uploaded' });
    }

    if (!cloudinary.config().cloud_name && !process.env.CLOUDINARY_URL) {
      return res.status(500).json({ error: 'Cloudinary is not configured on server' });
    }

    const uploadStream = () => {
      return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: 'dhangadhi_kotha', resource_type: 'image' },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        stream.end(req.file.buffer);
      });
    };

    const result = await uploadStream();
    res.json({ url: result.secure_url });
  } catch (err) {
    const response = err && typeof err.response === 'object' ? err.response : undefined;
    const responseHeaders = response && typeof response.headers === 'object' ? response.headers : undefined;
    const headerEntries = responseHeaders ? Object.entries(responseHeaders) : [];
    const xCldErrorEntry = headerEntries.find(([key]) => String(key).toLowerCase() === 'x-cld-error');
    const xCldError = xCldErrorEntry && typeof xCldErrorEntry[1] === 'string' ? xCldErrorEntry[1] : undefined;

    let responseBody = response ? response.body : undefined;
    if (typeof responseBody === 'string') {
      try { responseBody = JSON.parse(responseBody); } catch { /* ignore non-JSON body */ }
    }
    const bodyError = responseBody && typeof responseBody === 'object' ? responseBody.error : undefined;

    const cloudinaryDetails = err && err.error && typeof err.error === 'object'
      ? {
          message: typeof err.error.message === 'string' ? err.error.message : undefined,
          http_code: typeof err.error.http_code === 'number' ? err.error.http_code : undefined,
          name: typeof err.error.name === 'string' ? err.error.name : undefined,
          request_id: typeof err.error.request_id === 'string' ? err.error.request_id : undefined
        }
      : undefined;

    const safeErrorLog = {
      http_code: typeof err?.http_code === 'number'
        ? err.http_code
        : (typeof err?.status === 'number'
          ? err.status
          : (typeof response?.statusCode === 'number'
            ? response.statusCode
            : (typeof response?.status === 'number' ? response.status : undefined))),
      name: typeof err?.name === 'string' ? err.name : undefined,
      message: typeof err?.message === 'string' ? err.message : undefined,
      request_id: typeof err?.request_id === 'string' ? err.request_id : undefined,
      cloudinary: cloudinaryDetails,
      response_status: typeof response?.statusCode === 'number'
        ? response.statusCode
        : (typeof response?.status === 'number' ? response.status : undefined),
      x_cld_error: xCldError,
      cloudinary_error_message: typeof bodyError?.message === 'string'
        ? bodyError.message
        : (typeof err?.error?.message === 'string' ? err.error.message : undefined)
    };

    console.error('Upload error:', safeErrorLog);
    res.status(500).json({ error: err.message || 'Image upload failed' });
  }
});

// Fallback for undefined API routes returning JSON
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  res.status(404).json({ error: 'Not found' });
});

// Global error handling middleware ensuring JSON response
app.use((err, req, res, next) => {
  res.status(500).json({ error: err.message || 'Internal Server Error' });
});

if (require.main === module) {
  db.dbReady.then(async () => {
    if (process.env.ADMIN_BOOTSTRAP_ON_START === 'true') {
      if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
        throw new Error('ADMIN_BOOTSTRAP_ON_START is true but ADMIN_EMAIL and ADMIN_PASSWORD must be configured.');
      }
      await db.bootstrapAdmin();
    }

    // Development-only demo seeding (opt-in: NODE_ENV=development AND SEED_DEMO_DATA=true)
    if (process.env.NODE_ENV === 'development' && process.env.SEED_DEMO_DATA === 'true') {
      db.seedDemoData();
    }

    app.listen(PORT, () => {
      console.log(`Dhangadhi Ko Kotha backend running on port ${PORT}`);
    });
  }).catch(err => {
    console.error('FATAL: Database initialization failed. Server not started.', err.message);
    process.exit(1);
  });
}

module.exports = app;
module.exports.dbReady = db.dbReady;
