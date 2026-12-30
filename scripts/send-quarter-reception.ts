/**
 * Sends Quarter's receptionist its knowledge (RECEPTION in src/server/rails/custard-guidance.ts) to Quarter's own
 * Custard AI workspace. Run after changing those words: `bun scripts/send-quarter-reception.ts`.
 * Needs QUARTER_CUSTARD_API_KEY; prints only the outcome, never the key.
 */
import { sendReception } from "../src/server/rails/custard-api.server";

const out = await sendReception();
console.log(JSON.stringify(out));
if (!out.ok) process.exit(1);
