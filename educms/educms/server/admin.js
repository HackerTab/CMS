import pg from 'pg'; import bcrypt from 'bcryptjs';
const { DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!ADMIN_EMAIL || !(ADMIN_PASSWORD?.length >= 10)) throw new Error('Set ADMIN_EMAIL and a 10+ character ADMIN_PASSWORD');
const db = new pg.Pool({ connectionString: DATABASE_URL, ssl: process.env.DYNO ? { rejectUnauthorized: false } : false });
await db.query(`INSERT INTO users (email,password_hash,role) VALUES ($1,$2,'admin')
  ON CONFLICT (email) DO UPDATE SET role='admin', password_hash=$2`,
  [ADMIN_EMAIL.toLowerCase(), await bcrypt.hash(ADMIN_PASSWORD, 12)]);
await db.end(); console.log('Admin ready');
