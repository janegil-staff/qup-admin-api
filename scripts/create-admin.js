// scripts/create-admin.js
// Creates a dashboard admin, or gives an existing one a new password.
//
//   npm run admin:create -- jan@qupda.com "Jan Egil"
//   npm run admin:create -- jan@qupda.com --reset      new password, signs out everywhere
//
// Password: set ADMIN_PASSWORD, otherwise a strong one is generated and printed once.
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { connectDB } from "../src/config/db.js";
import { BCRYPT_ROUNDS } from "../src/controllers/authController.js";
import { Admin } from "../src/models/Admin.js";

async function main() {
  const args = process.argv.slice(2);
  const reset = args.includes("--reset");
  const [email, name] = args.filter((a) => a !== "--reset");
  if (!email || !email.includes("@")) {
    console.error('Usage: npm run admin:create -- <email> "<Full name>"   (or: <email> --reset)');
    process.exit(1);
  }
  const password = process.env.ADMIN_PASSWORD || randomBytes(15).toString("base64url");
  if (password.length < 10) {
    console.error("ADMIN_PASSWORD must be at least 10 characters.");
    process.exit(1);
  }

  await connectDB();
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const existing = await Admin.findOne({ email: email.toLowerCase() });

  if (existing && !reset) {
    console.error(`${email} is already an admin. Add --reset to give them a new password.`);
    process.exit(1);
  }
  if (existing) {
    await Admin.updateOne({ _id: existing._id }, { $set: { passwordHash, failedLogins: 0, lockUntil: null }, $inc: { tokenVersion: 1 } });
    console.log(`✔ New password for ${existing.email} (signed out everywhere)`);
  } else {
    if (!name) {
      console.error('Give a name too: npm run admin:create -- <email> "<Full name>"');
      process.exit(1);
    }
    await Admin.create({ email, name, passwordHash });
    console.log(`✔ Admin created: ${name} <${email.toLowerCase()}>`);
  }
  if (!process.env.ADMIN_PASSWORD) console.log(`  Password (shown once): ${password}`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
