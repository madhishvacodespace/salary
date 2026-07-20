import sqlite3 from 'sqlite3';
import { app } from 'electron';
import path from 'path';
import fs from 'fs';

sqlite3.verbose();

// ==========================================
// CREATE / CONNECT DATABASE
// ==========================================

const ensureUserDataDir = () => {
    const userDataPath = app.getPath('userData');
    if (!fs.existsSync(userDataPath)) {
        fs.mkdirSync(userDataPath, { recursive: true });
    }
    return userDataPath;
};

const dbDir = ensureUserDataDir();
const dbPath = path.join(dbDir, 'salary-data.db');

const migrateLegacyDatabaseIfNeeded = () => {
    if (fs.existsSync(dbPath)) return;

    const candidates = [
        path.join(app.getPath('appData'), 'Salary Calculator', 'salary-data.db'),
        path.join(app.getPath('appData'), 'SalaryCalculator', 'salary-data.db'),
        path.join(app.getPath('documents'), 'SalaryCalculator', 'salary-data.db'),
        path.join(app.getPath('home'), 'AppData', 'Roaming', 'Salary Calculator', 'salary-data.db'),
        path.join(app.getPath('home'), 'AppData', 'Roaming', 'SalaryCalculator', 'salary-data.db'),
    ];

    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            try {
                fs.copyFileSync(candidate, dbPath);
                console.log('Migrated existing database from', candidate);
                return;
            } catch (error) {
                console.warn('Failed to migrate database from', candidate, error);
            }
        }
    }
};

migrateLegacyDatabaseIfNeeded();
console.log('Database path:', dbPath);

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Database connection error:', err.message);
    } else {
        console.log('Connected to SQLite Database at', dbPath);
    }
});

// ==========================================
// STYLE MANAGEMENT TABLE
// ==========================================

db.run(`
CREATE TABLE IF NOT EXISTS styles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    style_name TEXT NOT NULL,
    style_code TEXT UNIQUE NOT NULL,

    style_type TEXT,
    description TEXT,

    image_path TEXT,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
`);

// ==========================================
// SUB PARTS TABLE
// ==========================================

db.run(`
CREATE TABLE IF NOT EXISTS sub_parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    style_id INTEGER,

    sub_part_name TEXT NOT NULL,
    tamil_name TEXT,

    rate REAL DEFAULT 0,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(style_id) REFERENCES styles(id)
)
`);

// ==========================================
// EMPLOYEES TABLE
// ==========================================

db.run(`
CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    employee_name TEXT NOT NULL,
    phone TEXT,
    address TEXT,

    joining_date DATE,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
`);

// ==========================================
// CUTTING RECORDS TABLE
// ==========================================

db.run(`
CREATE TABLE IF NOT EXISTS cutting_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    style_id INTEGER,

    total_pcs INTEGER DEFAULT 0,
    fabric_required REAL DEFAULT 0,

    status TEXT DEFAULT 'open',

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(style_id) REFERENCES styles(id)
)
`);

// ==========================================
// SIZE PCS TABLE
// ==========================================

db.run(`
CREATE TABLE IF NOT EXISTS size_pcs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    cutting_id INTEGER,

    size_name TEXT,
    pcs_count INTEGER DEFAULT 0,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(cutting_id) REFERENCES cutting_records(id)
)
`);

// ==========================================
// PCS COST MANAGEMENT TABLE
// ==========================================

db.run(`
CREATE TABLE IF NOT EXISTS pcs_costs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    style_id INTEGER,

    total_cost REAL DEFAULT 0,
    notes TEXT,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(style_id) REFERENCES styles(id)
)
`);

// ==========================================
// CMT SECTION TABLE
// ==========================================

db.run(`
CREATE TABLE IF NOT EXISTS cmt_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    style_id INTEGER,

    cmt_rate REAL DEFAULT 0,
    total_pcs INTEGER DEFAULT 0,
    total_amount REAL DEFAULT 0,

    notes TEXT,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(style_id) REFERENCES styles(id)
)
`);

// ==========================================
// PCS SALARY TABLE
// ==========================================

db.run(`
CREATE TABLE IF NOT EXISTS pcs_salary (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    employee_id INTEGER,
    style_id INTEGER,
    sub_part_id INTEGER,

    completed_pcs INTEGER DEFAULT 0,
    rate_per_piece REAL DEFAULT 0,

    total_salary REAL DEFAULT 0,

    work_date DATE,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(employee_id) REFERENCES employees(id),
    FOREIGN KEY(style_id) REFERENCES styles(id),
    FOREIGN KEY(sub_part_id) REFERENCES sub_parts(id)
)
`);

// ==========================================
// EMPLOYEE MONTHLY SALARY TABLE
// ==========================================

db.run(`
CREATE TABLE IF NOT EXISTS employee_salary (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    employee_id INTEGER,

    salary_month TEXT,

    basic_salary REAL DEFAULT 0,
    overtime REAL DEFAULT 0,
    bonus REAL DEFAULT 0,
    deduction REAL DEFAULT 0,

    final_salary REAL DEFAULT 0,

    payment_status TEXT DEFAULT 'pending',

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(employee_id) REFERENCES employees(id)
)
`);

// ==========================================
// BILLING TABLE
// ==========================================

db.run(`
CREATE TABLE IF NOT EXISTS billing (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    customer_name TEXT,

    style_id INTEGER,

    total_pcs INTEGER DEFAULT 0,
    rate_per_piece REAL DEFAULT 0,

    total_amount REAL DEFAULT 0,
    paid_amount REAL DEFAULT 0,
    balance_amount REAL DEFAULT 0,

    billing_date DATE,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(style_id) REFERENCES styles(id)
)
`);

// Generic offline storage for renderer data
// This keeps the existing front-end data structure and saves it as JSON in the sqlite database.
db.run(`
CREATE TABLE IF NOT EXISTS app_data (
    key TEXT NOT NULL,
    id TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (key, id)
)
`);

console.log('All database tables created successfully');

export default db;