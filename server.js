/**
 * AnchorDrop — Express.js Backend Server
 * Beginner-friendly REST API connected to SQLite (anchordrop.db).
 * Serves static frontend files (HTML, CSS, JS, images) and handles JSON API routes.
 */

const path = require("path");
const express = require("express");
const bcrypt = require("bcryptjs");
const { db, resetDemoData } = require("./database");

const app = express();
const PORT = 3000;

// Middleware: Parse incoming JSON request bodies
app.use(express.json());

// Security: Block direct browser downloads of database and backend source files
app.use((req, res, next) => {
  const blockedFiles = ["/anchordrop.db", "/server.js", "/database.js", "/package.json", "/package-lock.json"];
  if (blockedFiles.includes(req.path.toLowerCase()) || req.path.toLowerCase().endsWith(".db")) {
    return res.status(403).json({ error: "Access denied." });
  }
  next();
});

// Middleware: Serve existing HTML, CSS, JS, and image files from this folder
app.use(express.static(__dirname));

// ============================================================================
// HELPER FUNCTIONS (Format database rows into clean JSON objects)
// ============================================================================

function parseValidId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function formatDockRow(row) {
  if (!row) return null;
  let parsedAmenities = [];
  try {
    parsedAmenities = JSON.parse(row.amenities);
  } catch (err) {
    parsedAmenities = [];
  }

  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    location: row.location,
    waterway: row.waterway,
    dockType: row.dock_type,
    maxLength: row.max_length,
    maxBeam: row.max_beam,
    minDepth: row.min_depth,
    dailyPrice: row.daily_price,
    amenities: parsedAmenities,
    image: row.image,
    hostName: row.host_name || "Dock Host",
    hostEmail: row.host_email || "",
    instructions: row.instructions
  };
}

function formatVesselRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    type: row.type,
    length: row.length,
    beam: row.beam,
    draft: row.draft,
    registration: row.registration,
    ownerEmail: row.owner_email || ""
  };
}

function formatBookingRow(row) {
  if (!row) return null;

  let delayReport = null;
  if (row.delay_new_eta) {
    delayReport = {
      newEta: row.delay_new_eta,
      note: row.delay_note || "No additional note.",
      reportedAt: row.delay_reported_at || ""
    };
  }

  return {
    id: row.id,
    berthId: row.berth_id,
    berthName: row.berth_name,
    boaterId: row.boater_id,
    boaterEmail: row.boater_email,
    boaterName: row.boater_name,
    vesselId: row.vessel_id,
    vesselName: row.vessel_name,
    vesselDims: `${row.vessel_length}ft L x ${row.vessel_beam}ft B x ${row.vessel_draft}ft D`,
    startDate: row.start_date,
    endDate: row.end_date,
    totalPrice: row.total_price,
    status: row.status,
    specialRequests: row.special_requests,
    arrivalInstructions: row.arrival_instructions,
    delayReport: delayReport
  };
}

function getBookingByIdJoined(bookingId) {
  const sql = `
    SELECT
      bookings.*,
      docks.name AS berth_name,
      docks.instructions AS arrival_instructions,
      users.name AS boater_name,
      users.email AS boater_email,
      vessels.name AS vessel_name,
      vessels.length AS vessel_length,
      vessels.beam AS vessel_beam,
      vessels.draft AS vessel_draft
    FROM bookings
    JOIN docks ON bookings.berth_id = docks.id
    JOIN users ON bookings.boater_id = users.id
    JOIN vessels ON bookings.vessel_id = vessels.id
    WHERE bookings.id = ?
  `;
  const row = db.prepare(sql).get(bookingId);
  return formatBookingRow(row);
}

// ============================================================================
// 1. AUTHENTICATION ROUTES (Register, Login, Demo Login)
// ============================================================================

// POST /api/auth/register — Create a new user account in SQLite
app.post("/api/auth/register", (req, res) => {
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";
  const role = typeof req.body.role === "string" ? req.body.role : "";

  if (!name || !email || !password) {
    return res.status(400).json({ error: "Name, email, and password are required." });
  }
  if (role !== "boater" && role !== "owner") {
    return res.status(400).json({ error: "Role must be either 'boater' or 'owner'." });
  }

  // Check if email already exists
  const existingUser = db.prepare("SELECT id FROM users WHERE LOWER(email) = ?").get(email);
  if (existingUser) {
    return res.status(400).json({ error: "An account with this email already exists." });
  }

  // Hash password before saving to database
  const passwordHash = bcrypt.hashSync(password, 10);

  const insertStmt = db.prepare(`
    INSERT INTO users (name, email, password_hash, role)
    VALUES (?, ?, ?, ?)
  `);
  const result = insertStmt.run(name, email, passwordHash, role);

  const createdUser = {
    id: result.lastInsertRowid,
    name: name,
    email: email,
    role: role
  };

  return res.status(201).json({ user: createdUser });
});

// POST /api/auth/login — Verify email and password against SQLite
app.post("/api/auth/login", (req, res) => {
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";
  const selectedRole = typeof req.body.role === "string" ? req.body.role : "";

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required." });
  }

  const user = db.prepare("SELECT * FROM users WHERE LOWER(email) = ?").get(email);
  if (!user) {
    return res.status(401).json({ error: "Invalid email or password." });
  }

  // Verify hashed password using bcryptjs
  const isPasswordValid = bcrypt.compareSync(password, user.password_hash);
  if (!isPasswordValid) {
    return res.status(401).json({ error: "Invalid email or password." });
  }

  if (selectedRole && user.role !== selectedRole) {
    return res.status(403).json({
      error: `This account is registered as a ${user.role}, not a ${selectedRole}.`
    });
  }

  return res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    }
  });
});

// POST /api/auth/demo — Log in as one of the seeded demo accounts for Viva
app.post("/api/auth/demo", (req, res) => {
  const role = req.body.role;
  let demoEmail = "";

  if (role === "boater") {
    demoEmail = "sarah@boater.com";
  } else if (role === "owner") {
    demoEmail = "robert@marina.com";
  } else {
    return res.status(400).json({ error: "Invalid demo role." });
  }

  const user = db.prepare("SELECT id, name, email, role FROM users WHERE email = ?").get(demoEmail);
  if (!user) {
    return res.status(404).json({ error: "Demo user not found. Please reset demo data." });
  }

  return res.json({ user: user });
});

// ============================================================================
// 2. DOCKS / BERTHS ROUTES (GET, POST, PUT, DELETE)
// ============================================================================

// GET /api/docks — Get all docks, or filter by ownerId
app.get("/api/docks", (req, res) => {
  const rawOwnerId = req.query.ownerId;
  let rows;

  if (rawOwnerId !== undefined) {
    const ownerId = parseValidId(rawOwnerId);
    if (!ownerId) {
      return res.status(400).json({ error: "Invalid owner ID." });
    }
    rows = db.prepare(`
      SELECT docks.*, users.name AS host_name, users.email AS host_email
      FROM docks
      JOIN users ON docks.owner_id = users.id
      WHERE docks.owner_id = ?
      ORDER BY docks.id DESC
    `).all(ownerId);
  } else {
    rows = db.prepare(`
      SELECT docks.*, users.name AS host_name, users.email AS host_email
      FROM docks
      JOIN users ON docks.owner_id = users.id
      ORDER BY docks.id DESC
    `).all();
  }

  const docks = rows.map(formatDockRow);
  return res.json(docks);
});

// GET /api/docks/:id — Get a single dock by its ID
app.get("/api/docks/:id", (req, res) => {
  const dockId = parseValidId(req.params.id);
  if (!dockId) {
    return res.status(400).json({ error: "Invalid dock ID." });
  }
  const row = db.prepare(`
    SELECT docks.*, users.name AS host_name, users.email AS host_email
    FROM docks
    JOIN users ON docks.owner_id = users.id
    WHERE docks.id = ?
  `).get(dockId);

  if (!row) {
    return res.status(404).json({ error: "Dock not found." });
  }

  return res.json(formatDockRow(row));
});

// POST /api/docks — Create a new berth listing
app.post("/api/docks", (req, res) => {
  const {
    ownerId,
    name,
    location,
    waterway,
    dockType,
    maxLength,
    maxBeam,
    minDepth,
    dailyPrice,
    amenities,
    image,
    instructions
  } = req.body;

  if (typeof name !== "string" || typeof location !== "string" || typeof waterway !== "string" || typeof dockType !== "string" ||
      !ownerId || !name.trim() || !location.trim() || !waterway.trim() || !dockType.trim()) {
    return res.status(400).json({ error: "Please fill in all required berth fields." });
  }

  const parsedOwnerId = parseValidId(ownerId);
  if (!parsedOwnerId) {
    return res.status(400).json({ error: "Invalid dock owner ID." });
  }

  const owner = db.prepare("SELECT id, role FROM users WHERE id = ?").get(parsedOwnerId);
  if (!owner) {
    return res.status(400).json({ error: "Dock owner account not found. Please sign in again." });
  }

  const parsedLength = Number(maxLength);
  const parsedBeam = Number(maxBeam);
  const parsedDepth = Number(minDepth);
  const parsedPrice = Number(dailyPrice);

  if (!(parsedLength > 0) || !(parsedBeam > 0) || !(parsedDepth > 0) || !(parsedPrice > 0)) {
    return res.status(400).json({ error: "Length, beam, depth, and daily price must be positive numbers." });
  }

  const amenitiesJson = JSON.stringify(Array.isArray(amenities) ? amenities : ["Fresh Water", "Shore Power"]);
  const dockImage = image || "images/Types-of-Boating-Docks.webp";
  const dockInstructions = instructions || "Contact Harbor Master on arrival on VHF Ch 16.";

  const result = db.prepare(`
    INSERT INTO docks (
      owner_id, name, location, waterway, dock_type,
      max_length, max_beam, min_depth, daily_price,
      amenities, image, instructions
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    Number(ownerId),
    name.trim(),
    location.trim(),
    waterway.trim(),
    dockType,
    parsedLength,
    parsedBeam,
    parsedDepth,
    parsedPrice,
    amenitiesJson,
    dockImage,
    dockInstructions
  );

  const createdRow = db.prepare(`
    SELECT docks.*, users.name AS host_name, users.email AS host_email
    FROM docks
    JOIN users ON docks.owner_id = users.id
    WHERE docks.id = ?
  `).get(result.lastInsertRowid);

  return res.status(201).json(formatDockRow(createdRow));
});

// PUT /api/docks/:id — Update an existing berth listing
app.put("/api/docks/:id", (req, res) => {
  const dockId = parseValidId(req.params.id);
  if (!dockId) {
    return res.status(400).json({ error: "Invalid dock ID." });
  }
  const existing = db.prepare("SELECT * FROM docks WHERE id = ?").get(dockId);

  if (!existing) {
    return res.status(404).json({ error: "Dock not found." });
  }

  const {
    name,
    location,
    waterway,
    dockType,
    maxLength,
    maxBeam,
    minDepth,
    dailyPrice,
    amenities,
    image,
    instructions
  } = req.body;

  const amenitiesJson = JSON.stringify(Array.isArray(amenities) ? amenities : ["Fresh Water", "Shore Power"]);
  const nextImage = (typeof image === "string" && image.trim()) ? image.trim() : existing.image;

  const nextLength = Number(maxLength !== undefined ? maxLength : existing.max_length);
  const nextBeam = Number(maxBeam !== undefined ? maxBeam : existing.max_beam);
  const nextDepth = Number(minDepth !== undefined ? minDepth : existing.min_depth);
  const nextPrice = Number(dailyPrice !== undefined ? dailyPrice : existing.daily_price);

  if (!(nextLength > 0) || !(nextBeam > 0) || !(nextDepth > 0) || !(nextPrice > 0)) {
    return res.status(400).json({ error: "Length, beam, depth, and daily price must be positive numbers." });
  }

  db.prepare(`
    UPDATE docks
    SET name = ?, location = ?, waterway = ?, dock_type = ?,
        max_length = ?, max_beam = ?, min_depth = ?, daily_price = ?,
        amenities = ?, image = ?, instructions = ?
    WHERE id = ?
  `).run(
    (typeof name === "string" && name.trim()) ? name.trim() : existing.name,
    (typeof location === "string" && location.trim()) ? location.trim() : existing.location,
    (typeof waterway === "string" && waterway.trim()) ? waterway.trim() : existing.waterway,
    dockType || existing.dock_type,
    nextLength,
    nextBeam,
    nextDepth,
    nextPrice,
    amenitiesJson,
    nextImage,
    (typeof instructions === "string" && instructions.trim()) ? instructions.trim() : existing.instructions,
    dockId
  );

  const updatedRow = db.prepare(`
    SELECT docks.*, users.name AS host_name, users.email AS host_email
    FROM docks
    JOIN users ON docks.owner_id = users.id
    WHERE docks.id = ?
  `).get(dockId);

  return res.json(formatDockRow(updatedRow));
});

// DELETE /api/docks/:id — Remove a berth listing
app.delete("/api/docks/:id", (req, res) => {
  const dockId = parseValidId(req.params.id);
  if (!dockId) {
    return res.status(400).json({ error: "Invalid dock ID." });
  }
  const result = db.prepare("DELETE FROM docks WHERE id = ?").run(dockId);

  if (result.changes === 0) {
    return res.status(404).json({ error: "Dock not found." });
  }

  return res.json({ message: "Dock deleted successfully." });
});

// ============================================================================
// 3. VESSELS ROUTES (GET, POST, PUT, DELETE)
// ============================================================================

// GET /api/vessels — Get vessels for a specific boater (or demo boater when browsing as guest)
app.get("/api/vessels", (req, res) => {
  const rawOwnerId = req.query.ownerId;
  let rows;

  if (rawOwnerId !== undefined) {
    const ownerId = parseValidId(rawOwnerId);
    if (!ownerId) {
      return res.status(400).json({ error: "Invalid owner ID." });
    }
    rows = db.prepare(`
      SELECT vessels.*, users.email AS owner_email
      FROM vessels
      JOIN users ON vessels.owner_id = users.id
      WHERE vessels.owner_id = ?
      ORDER BY vessels.id DESC
    `).all(ownerId);
  } else {
    // Guest preview mode on Explore page: show Captain Sarah's demo vessels
    rows = db.prepare(`
      SELECT vessels.*, users.email AS owner_email
      FROM vessels
      JOIN users ON vessels.owner_id = users.id
      WHERE LOWER(users.email) = 'sarah@boater.com'
      ORDER BY vessels.id DESC
    `).all();
  }

  return res.json(rows.map(formatVesselRow));
});

// POST /api/vessels — Add a new vessel to a boater's fleet
app.post("/api/vessels", (req, res) => {
  const { ownerId, name, type, length, beam, draft, registration } = req.body;

  if (typeof name !== "string" || typeof type !== "string" || typeof registration !== "string" ||
      !ownerId || !name.trim() || !type.trim() || !registration.trim()) {
    return res.status(400).json({ error: "All vessel fields are required." });
  }

  const parsedOwnerId = parseValidId(ownerId);
  if (!parsedOwnerId) {
    return res.status(400).json({ error: "Invalid boater ID." });
  }

  const owner = db.prepare("SELECT id FROM users WHERE id = ?").get(parsedOwnerId);
  if (!owner) {
    return res.status(400).json({ error: "Boater account not found. Please sign in again." });
  }

  const parsedLength = Number(length);
  const parsedBeam = Number(beam);
  const parsedDraft = Number(draft);

  if (!(parsedLength > 0) || !(parsedBeam > 0) || !(parsedDraft > 0)) {
    return res.status(400).json({ error: "Vessel length, beam, and draft must be positive numbers." });
  }

  const result = db.prepare(`
    INSERT INTO vessels (owner_id, name, type, length, beam, draft, registration)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    Number(ownerId),
    name.trim(),
    type,
    parsedLength,
    parsedBeam,
    parsedDraft,
    registration.trim()
  );

  const createdRow = db.prepare(`
    SELECT vessels.*, users.email AS owner_email
    FROM vessels
    JOIN users ON vessels.owner_id = users.id
    WHERE vessels.id = ?
  `).get(result.lastInsertRowid);

  return res.status(201).json(formatVesselRow(createdRow));
});

// PUT /api/vessels/:id — Update vessel details
app.put("/api/vessels/:id", (req, res) => {
  const vesselId = parseValidId(req.params.id);
  if (!vesselId) {
    return res.status(400).json({ error: "Invalid vessel ID." });
  }
  const existing = db.prepare("SELECT * FROM vessels WHERE id = ?").get(vesselId);

  if (!existing) {
    return res.status(404).json({ error: "Vessel not found." });
  }

  const { name, type, length, beam, draft, registration } = req.body;

  const nextLength = Number(length !== undefined ? length : existing.length);
  const nextBeam = Number(beam !== undefined ? beam : existing.beam);
  const nextDraft = Number(draft !== undefined ? draft : existing.draft);

  if (!(nextLength > 0) || !(nextBeam > 0) || !(nextDraft > 0)) {
    return res.status(400).json({ error: "Vessel length, beam, and draft must be positive numbers." });
  }

  db.prepare(`
    UPDATE vessels
    SET name = ?, type = ?, length = ?, beam = ?, draft = ?, registration = ?
    WHERE id = ?
  `).run(
    (name || existing.name).trim(),
    type || existing.type,
    nextLength,
    nextBeam,
    nextDraft,
    (registration || existing.registration).trim(),
    vesselId
  );

  const updatedRow = db.prepare(`
    SELECT vessels.*, users.email AS owner_email
    FROM vessels
    JOIN users ON vessels.owner_id = users.id
    WHERE vessels.id = ?
  `).get(vesselId);

  return res.json(formatVesselRow(updatedRow));
});

// DELETE /api/vessels/:id — Remove a vessel
app.delete("/api/vessels/:id", (req, res) => {
  const vesselId = parseValidId(req.params.id);
  if (!vesselId) {
    return res.status(400).json({ error: "Invalid vessel ID." });
  }
  const result = db.prepare("DELETE FROM vessels WHERE id = ?").run(vesselId);

  if (result.changes === 0) {
    return res.status(404).json({ error: "Vessel not found." });
  }

  return res.json({ message: "Vessel deleted successfully." });
});

// ============================================================================
// 4. BOOKINGS ROUTES (GET, POST, PUT status, PUT delay)
// ============================================================================

// GET /api/bookings — Get bookings filtered by boaterId or ownerId
app.get("/api/bookings", (req, res) => {
  const boaterId = req.query.boaterId;
  const ownerId = req.query.ownerId;

  let sql = `
    SELECT
      bookings.*,
      docks.name AS berth_name,
      docks.instructions AS arrival_instructions,
      users.name AS boater_name,
      users.email AS boater_email,
      vessels.name AS vessel_name,
      vessels.length AS vessel_length,
      vessels.beam AS vessel_beam,
      vessels.draft AS vessel_draft
    FROM bookings
    JOIN docks ON bookings.berth_id = docks.id
    JOIN users ON bookings.boater_id = users.id
    JOIN vessels ON bookings.vessel_id = vessels.id
  `;

  let rows;
  if (boaterId !== undefined) {
    const parsedBoaterId = parseValidId(boaterId);
    if (!parsedBoaterId) {
      return res.status(400).json({ error: "Invalid boater ID." });
    }
    sql += " WHERE bookings.boater_id = ? ORDER BY bookings.id DESC";
    rows = db.prepare(sql).all(parsedBoaterId);
  } else if (ownerId !== undefined) {
    const parsedOwnerId = parseValidId(ownerId);
    if (!parsedOwnerId) {
      return res.status(400).json({ error: "Invalid owner ID." });
    }
    sql += " WHERE docks.owner_id = ? ORDER BY bookings.id DESC";
    rows = db.prepare(sql).all(parsedOwnerId);
  } else {
    sql += " ORDER BY bookings.id DESC";
    rows = db.prepare(sql).all();
  }

  return res.json(rows.map(formatBookingRow));
});

// POST /api/bookings — Create a new booking request (Status starts as 'Pending')
app.post("/api/bookings", (req, res) => {
  const { berthId, boaterId, vesselId, startDate, endDate, specialRequests } = req.body;

  if (!berthId || !vesselId || !startDate || !endDate) {
    return res.status(400).json({ error: "Missing required booking fields." });
  }

  const parsedBerthId = parseValidId(berthId);
  const parsedVesselId = parseValidId(vesselId);
  if (!parsedBerthId || !parsedVesselId) {
    return res.status(400).json({ error: "Invalid berth ID or vessel ID." });
  }

  const start = new Date(startDate);
  const end = new Date(endDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
    return res.status(400).json({ error: "Please provide valid dates where departure is after arrival." });
  }

  // Find the berth and vessel in SQLite
  const dock = db.prepare("SELECT * FROM docks WHERE id = ?").get(parsedBerthId);
  if (!dock) {
    return res.status(404).json({ error: "Selected dock not found." });
  }

  const vessel = db.prepare("SELECT * FROM vessels WHERE id = ?").get(parsedVesselId);
  if (!vessel) {
    return res.status(404).json({ error: "Selected vessel not found." });
  }

  // If guest submits a booking on Explore page, attribute to the vessel's owner (demo boater)
  let actualBoaterId = boaterId ? parseValidId(boaterId) : vessel.owner_id;
  if (!actualBoaterId) {
    return res.status(400).json({ error: "Invalid boater ID." });
  }

  // Calculate total price on the backend based on nights * dock daily price
  const diffTime = end - start;
  const days = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
  const totalPrice = days * dock.daily_price;

  const result = db.prepare(`
    INSERT INTO bookings (
      berth_id, boater_id, vessel_id, start_date, end_date,
      total_price, status, special_requests
    )
    VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?)
  `).run(
    parsedBerthId,
    actualBoaterId,
    parsedVesselId,
    startDate,
    endDate,
    totalPrice,
    (typeof specialRequests === "string" ? specialRequests.trim() : "") || "None"
  );

  const createdBooking = getBookingByIdJoined(result.lastInsertRowid);
  return res.status(201).json(createdBooking);
});

// PUT /api/bookings/:id/status — Owner Accepts or Rejects a booking (checks date overlaps)
app.put("/api/bookings/:id/status", (req, res) => {
  const bookingId = parseValidId(req.params.id);
  if (!bookingId) {
    return res.status(400).json({ error: "Invalid booking ID." });
  }
  const newStatus = req.body.status;

  if (newStatus !== "Accepted" && newStatus !== "Rejected") {
    return res.status(400).json({ error: "Status must be 'Accepted' or 'Rejected'." });
  }

  const booking = db.prepare("SELECT * FROM bookings WHERE id = ?").get(bookingId);
  if (!booking) {
    return res.status(404).json({ error: "Booking not found." });
  }

  // If accepting, make sure no other ACCEPTED booking overlaps on this same berth
  if (newStatus === "Accepted") {
    const conflict = db.prepare(`
      SELECT id FROM bookings
      WHERE id != ?
        AND berth_id = ?
        AND status = 'Accepted'
        AND start_date <= ?
        AND end_date >= ?
    `).get(bookingId, booking.berth_id, booking.end_date, booking.start_date);

    if (conflict) {
      return res.status(409).json({
        error: "Schedule Conflict: Another booking is already accepted for this berth on overlapping dates!"
      });
    }
  }

  db.prepare("UPDATE bookings SET status = ? WHERE id = ?").run(newStatus, bookingId);

  const updatedBooking = getBookingByIdJoined(bookingId);
  return res.json(updatedBooking);
});

// PUT /api/bookings/:id/delay — Boater reports an arrival delay on an accepted booking
app.put("/api/bookings/:id/delay", (req, res) => {
  const bookingId = parseValidId(req.params.id);
  if (!bookingId) {
    return res.status(400).json({ error: "Invalid booking ID." });
  }
  const newEta = typeof req.body.newEta === "string" ? req.body.newEta.trim() : "";
  const note = (typeof req.body.note === "string" ? req.body.note.trim() : "") || "No additional note.";

  if (!newEta) {
    return res.status(400).json({ error: "New ETA is required." });
  }

  const booking = db.prepare("SELECT * FROM bookings WHERE id = ?").get(bookingId);
  if (!booking) {
    return res.status(404).json({ error: "Booking not found." });
  }

  const now = new Date();
  const reportedAt = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  db.prepare(`
    UPDATE bookings
    SET delay_new_eta = ?, delay_note = ?, delay_reported_at = ?
    WHERE id = ?
  `).run(newEta, note, reportedAt, bookingId);

  const updatedBooking = getBookingByIdJoined(bookingId);
  return res.json(updatedBooking);
});

// DELETE /api/bookings/:id — Boater cancels (deletes) their own booking
app.delete("/api/bookings/:id", (req, res) => {
  const bookingId = parseValidId(req.params.id);
  const boaterId = parseValidId(req.query.boaterId || (req.body && req.body.boaterId));

  if (!bookingId) {
    return res.status(400).json({ error: "Invalid booking ID." });
  }
  if (!boaterId) {
    return res.status(400).json({ error: "Boater ID is required to cancel a booking." });
  }

  const booking = db.prepare("SELECT * FROM bookings WHERE id = ?").get(bookingId);
  if (!booking) {
    return res.status(404).json({ error: "Booking not found." });
  }

  if (Number(booking.boater_id) !== boaterId) {
    return res.status(403).json({ error: "You can only cancel your own bookings." });
  }

  db.prepare("DELETE FROM bookings WHERE id = ? AND boater_id = ?").run(bookingId, boaterId);
  return res.json({ message: "Booking cancelled successfully." });
});

// ============================================================================
// 5. DEMO RESET ROUTE
// ============================================================================

// POST /api/demo/reset — Reset all SQLite tables back to default demo records
app.post("/api/demo/reset", (req, res) => {
  try {
    resetDemoData();
    return res.json({ message: "Demo data has been reset to default values!" });
  } catch (err) {
    console.error("Demo reset error:", err.message);
    return res.status(500).json({ error: "Could not reset demo data." });
  }
});

// ============================================================================
// UNKNOWN API ROUTE HANDLER (Returns clean JSON 404 for missing /api/... URLs)
// ============================================================================
app.use("/api", (req, res) => {
  return res.status(404).json({ error: "API route not found." });
});

// ============================================================================
// GLOBAL ERROR HANDLER (Returns clean JSON instead of HTML stack traces)
// ============================================================================
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON format in request body." });
  }

  if (err.code && String(err.code).startsWith("SQLITE_CONSTRAINT")) {
    return res.status(400).json({ error: "Database constraint error. Please check your input values." });
  }

  console.error("Server error:", err.message);
  return res.status(500).json({ error: "A server error occurred. Please check your input and try again." });
});

// ============================================================================
// START SERVER
// ============================================================================

app.listen(PORT, () => {
  console.log(`AnchorDrop server running at http://localhost:${PORT}`);
});
