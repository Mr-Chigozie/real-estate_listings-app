import mysql from 'mysql2/promise';
import { config } from './config.js';

export const pool = mysql.createPool({
  ...config.db,
  connectionLimit: config.dbConnectionLimit,
  // Hosted databases (e.g. TiDB Cloud) close idle connections; keep them alive and recycle idle ones.
  enableKeepAlive: true,
  maxIdle: config.dbConnectionLimit,
  idleTimeout: 60_000,
  decimalNumbers: true,
  // Keep DATE columns (e.g. inspection dates) as 'YYYY-MM-DD' to avoid timezone shifts.
  dateStrings: ['DATE'],
  supportBigNumbers: true,
  bigNumberStrings: false,
});

// Uses client-side escaping (pool.query) so LIMIT/OFFSET placeholders work.
export async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}
