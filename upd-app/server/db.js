import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));

let pool;
let local;

function databaseUrl() {
  return process.env.DATABASE_URL?.trim() ?? "";
}

export function dbBackend() {
  return databaseUrl() !== "" ? "postgres" : "pglite";
}

export async function sql(text, params = []) {
  const url = databaseUrl();
  if (url !== "") {
    pool ??= new pg.Pool({ connectionString: url, max: 5 });
    return (await pool.query(text, params)).rows;
  }
  local ??= startLocal().catch((error) => {
    local = undefined;
    throw error;
  });
  return (await (await local).query(text, params)).rows;
}

async function resolveMigrationsDir() {
  const candidates = [
    join(__dirname, "..", "migrations"),
    join(process.cwd(), "migrations"),
  ];
  for (const dir of candidates) {
    const files = await readdir(dir).catch(() => null);
    if (files && files.some((f) => f.endsWith(".sql"))) return { dir, files };
  }
  return { dir: candidates[0], files: [] };
}

async function startLocal() {
  const db = new PGlite();
  const { dir, files } = await resolveMigrationsDir();
  for (const file of files.filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(await readFile(join(dir, file), "utf8"));
  }
  return db;
}
