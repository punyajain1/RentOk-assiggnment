import { connect } from "../src/db.ts";
import { issueGatewayKey, parseKeyDetails } from "../src/keys.ts";

const [rawLabel, rawBudget, ...extra] = process.argv.slice(2);
const requestBudget = rawBudget === undefined ? undefined : Number(rawBudget);
const details = parseKeyDetails(rawLabel, requestBudget);
if (extra.length || !details || (rawBudget !== undefined && !/^\d+$/.test(rawBudget))) {
  console.error("Usage: npm run key:create -- <label> [request-budget]");
  process.exitCode = 1;
} else {
  const db = connect();
  try {
    const { key } = await issueGatewayKey(db, details);
    process.stdout.write(`${key}\n`);
  } catch {
    console.error("Could not create gateway key. Check the database connection and migrations.");
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
