// Creates your login and your own field team member profile.
// Usage: npm run create-admin -- you@example.com "Jaeffer"
import crypto from "node:crypto";
import { sql } from "../lib/db";
import { supabaseAdmin } from "../lib/supabase-admin";

const [email, name = "Jaeffer"] = process.argv.slice(2);
if (!email) { console.error('Usage: npm run create-admin -- you@example.com "Your Name"'); process.exit(1); }
const password = process.env.ADMIN_PASSWORD ?? crypto.randomBytes(12).toString("base64url");
const { data, error } = await supabaseAdmin().auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
if (error) { console.error("Could not create the login:", error.message); process.exit(1); }
await sql`update profiles set role = 'admin', full_name = ${name} where id = ${data.user.id}`;
await sql`insert into team_members (full_name, profile_id) values (${name}, ${data.user.id})`;
console.log(`Administrator created: ${email}`);
if (!process.env.ADMIN_PASSWORD) console.log(`Password (shown once, keep it safe): ${password}`);
await sql.end();
