/**
 * Seeded Jensen case for signed-out visitors.
 * Built once per process and copied on each read. Never written to Postgres.
 */
import { buildCodexHtmlJensenFixture } from "./fixture.js";
import { ensureReading } from "./reading.js";

let cached = null;

export function readOnlyJensenCase() {
  if (!cached) {
    const issue = buildCodexHtmlJensenFixture();
    ensureReading(issue);
    cached = JSON.stringify(issue);
  }
  return JSON.parse(cached);
}
