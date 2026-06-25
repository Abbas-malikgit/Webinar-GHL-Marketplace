import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { validateConfig } from '../config.js';
import { pool } from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function migrate() {
  validateConfig();
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  console.log('🗄️  Applying schema…');
  await pool.query(sql);
  console.log('✅ Schema applied.');
  await pool.end();
}

migrate().catch((e) => {
  console.error('❌ Migration failed:', e.message);
  process.exit(1);
});
