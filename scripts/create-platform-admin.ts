/**
 * Creates a Super Admin for the platform console at /platform/login (Tech_1.6.1). There is no sign-up in the product, so an
 * operator runs this once per person. The password is read from PLATFORM_ADMIN_PASSWORD (at least 12 characters), never from
 * the command line, and is never printed. Sign-in is by email and password only.
 *
 *   PLATFORM_ADMIN_PASSWORD='...' pnpm platform:create-admin you@example.com "Your Name"
 */
import "./env";
import { createPlatformAdmin } from "../src/modules/platform";

const [email, name] = process.argv.slice(2);
const password = process.env.PLATFORM_ADMIN_PASSWORD;
if (!email || !name || !password) {
  console.error(
    "usage: PLATFORM_ADMIN_PASSWORD='...' pnpm platform:create-admin <email> \"<name>\"  (password: at least 12 characters)",
  );
  process.exit(1);
}

try {
  await createPlatformAdmin({ email, name, password });
  console.log(`created Super Admin ${email.toLowerCase()}`);
  console.log("sign in at /platform/login with that email and the password you set.");
  process.exit(0);
} catch (error) {
  const e = error as { message?: string };
  console.error(`error: ${String(e.message ?? error).slice(0, 200)}`);
  process.exit(1);
}
