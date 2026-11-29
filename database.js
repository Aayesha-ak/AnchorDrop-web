/**
 * AnchorDrop — SQLite Database Setup & Demo Seeding
 * Beginner-friendly database module using better-sqlite3 and bcryptjs.
 * Creates 4 relational tables: users, docks, vessels, and bookings.
 */

const path = require("path");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");

// Connect to the SQLite database file (created automatically if it does not exist)
const dbPath = path.join(__dirname, "anchordrop.db");
const db = new Database(dbPath);

// Enable Foreign Key enforcement in SQLite (off by default in SQLite)
db.pragma("foreign_keys = ON");

/**
 * Creates all database tables if they do not exist yet.
 */
function initializeDatabase() {
  // 1. Users table (Boaters and Dock Owners)
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('boater', 'owner')),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // 2. Docks / Berths table (Owned by a Dock Owner user)
  db.exec(`
    CREATE TABLE IF NOT EXISTS docks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      waterway TEXT NOT NULL,
      dock_type TEXT NOT NULL,
      max_length REAL NOT NULL,
      max_beam REAL NOT NULL,
      min_depth REAL NOT NULL,
      daily_price REAL NOT NULL,
      amenities TEXT NOT NULL,
      image TEXT NOT NULL,
      instructions TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // 3. Vessels table (Owned by a Boater user)
  db.exec(`
    CREATE TABLE IF NOT EXISTS vessels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      length REAL NOT NULL,
      beam REAL NOT NULL,
      draft REAL NOT NULL,
      registration TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // 4. Bookings table (Connects a Boater, a Vessel, and a Dock/Berth)
  db.exec(`
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      berth_id INTEGER NOT NULL,
      boater_id INTEGER NOT NULL,
      vessel_id INTEGER NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      total_price REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Accepted', 'Rejected')),
      special_requests TEXT DEFAULT 'None',
      delay_new_eta TEXT DEFAULT NULL,
      delay_note TEXT DEFAULT NULL,
      delay_reported_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (berth_id) REFERENCES docks(id) ON DELETE CASCADE,
      FOREIGN KEY (boater_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (vessel_id) REFERENCES vessels(id) ON DELETE CASCADE
    );
  `);

  // Seed default demo data only if the database has no users yet
  const row = db.prepare("SELECT COUNT(*) AS count FROM users").get();
  if (row.count === 0) {
    seedDemoData();
  }
}

/**
 * Inserts default demo users, docks, vessels, and bookings for testing & viva.
 */
function seedDemoData() {
  // Hash the demo password ("password123") using bcryptjs
  const demoPasswordHash = bcrypt.hashSync("password123", 10);

  // Insert Demo Boater (Captain Sarah) and Demo Dock Owner (Marina Bay Harbor / Robert)
  const insertUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, role)
    VALUES (?, ?, ?, ?)
  `);

  const sarahResult = insertUser.run("Captain Sarah", "sarah@boater.com", demoPasswordHash, "boater");
  const robertResult = insertUser.run("Marina Bay Harbor (Robert)", "robert@marina.com", demoPasswordHash, "owner");

  const sarahId = sarahResult.lastInsertRowid;
  const robertId = robertResult.lastInsertRowid;

  // Insert 4 Default Docks owned by Robert
  const insertDock = db.prepare(`
    INSERT INTO docks (
      owner_id, name, location, waterway, dock_type,
      max_length, max_beam, min_depth, daily_price,
      amenities, image, instructions
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const dock1 = insertDock.run(
    robertId,
    "Harbor Point Slip A4",
    "Miami, Biscayne Bay",
    "Biscayne Bay Intracoastal",
    "Floating Dock",
    45,
    15,
    7,
    95,
    JSON.stringify(["Shore Power (30A/50A)", "Fresh Water", "High-speed WiFi", "24/7 Gated Security"]),
    "images/dock-miami.jpg",
    "Proceed past marker #14 to Slip A4. Marina gate PIN: 4492. Hail Harbormaster on VHF Ch 16."
  );

  const dock2 = insertDock.run(
    robertId,
    "Sunset Marina Deepwater Berth 12",
    "Fort Lauderdale, New River",
    "New River Channel",
    "Marina Slip",
    65,
    18,
    10,
    140,
    JSON.stringify(["Shore Power (50A/100A)", "Fuel Dock", "Pump Out Station", "Clubhouse & Showers"]),
    "images/dock-luxury.jpg",
    "Dock at main fuel pier for check-in. Keycard issued at front office. VHF Ch 68."
  );

  insertDock.run(
    robertId,
    "Coconut Grove Private Waterfront Dock",
    "Coconut Grove, FL",
    "Dinner Key Channel",
    "Fixed Dock",
    36,
    12,
    5,
    65,
    JSON.stringify(["Fresh Water", "Private Locked Gate", "Quiet Residential Setting"]),
    "images/dock-wood.jpg",
    "Private dock behind white estate. Wooden side gate code: 1984. Tie up stern first."
  );

  insertDock.run(
    robertId,
    "Ocean Reef Prestige Mega-Slip",
    "Key Largo, Biscayne Channel",
    "Biscayne Channel Ocean Access",
    "Piling Dock",
    80,
    22,
    12,
    220,
    JSON.stringify(["3-Phase Shore Power", "Fresh Water", "Concierge Service", "Ice Machine & Crew Lounge"]),
    "images/dock-sunset.jpg",
    "Deepwater entry via channel waypoint Alpha. Contact Harbor Master 15 mins prior on VHF 71."
  );

  // Insert 2 Default Vessels owned by Captain Sarah
  const insertVessel = db.prepare(`
    INSERT INTO vessels (owner_id, name, type, length, beam, draft, registration)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const vessel1 = insertVessel.run(sarahId, "Sea Breeze", "Motor Yacht", 38, 13, 4.5, "FL-8821-AZ");
  const vessel2 = insertVessel.run(sarahId, "Ocean Pearl", "Catamaran", 52, 24, 4.2, "FL-1094-BC");

  // Insert 2 Default Bookings
  const insertBooking = db.prepare(`
    INSERT INTO bookings (
      berth_id, boater_id, vessel_id, start_date, end_date,
      total_price, status, special_requests
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertBooking.run(
    dock1.lastInsertRowid,
    sarahId,
    vessel1.lastInsertRowid,
    "2026-11-20",
    "2026-11-22",
    190,
    "Accepted",
    "Requesting shore power cord adapter (50A to 30A)."
  );

  insertBooking.run(
    dock2.lastInsertRowid,
    sarahId,
    vessel2.lastInsertRowid,
    "2026-11-25",
    "2026-11-28",
    420,
    "Pending",
    "Arriving around sunset, please keep berth floodlights on."
  );
}

/**
 * Deletes all data from every table and restores the default demo records.
 */
function resetDemoData() {
  db.exec("DELETE FROM bookings;");
  db.exec("DELETE FROM vessels;");
  db.exec("DELETE FROM docks;");
  db.exec("DELETE FROM users;");
  // Reset auto-increment counters so IDs start cleanly from 1 again
  db.exec("DELETE FROM sqlite_sequence;");
  seedDemoData();
}

// Run initialization immediately when this file is loaded
initializeDatabase();

module.exports = {
  db,
  resetDemoData
};
