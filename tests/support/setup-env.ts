import { config } from "dotenv";

// Tests read the same two files as the app: .env (owner supplied) and .env.local (generated secrets).
config({ path: [".env.local", ".env"], quiet: true });
process.env.LOG_LEVEL ??= "silent";
