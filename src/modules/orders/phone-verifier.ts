import { serverEnv } from "@/lib/env";

/**
 * Phone verification behind an interface (Tech_4.5.3, HLD_4.5.2). **Verification by one-time code is future scope and is not
 * built** (PRD_9.8). This file only fixes the shape so it can be switched on later without touching ordering:
 *
 *  - `none` marks the step as skipped. It is the only provider that runs in production.
 *  - `dev` accepts a fixed code and works only in the development environment, so the flow can be exercised without sending
 *    anything.
 *
 * The platform setting `customer_phone_verification` is off today. While it is off, a participant is created unverified
 * straight away. There is no SMS provider, no challenge table and no sending code.
 */
export type VerificationChallenge = { id: string; method: string };

export interface PhoneVerifier {
  readonly name: "none" | "dev";
  /** True when a person must enter a code before the first order. */
  readonly required: boolean;
  start(phone: string, context: { tableId: string }): Promise<VerificationChallenge | null>;
  check(challenge: VerificationChallenge, code: string): Promise<boolean>;
}

class NoneVerifier implements PhoneVerifier {
  readonly name = "none" as const;
  readonly required = false;
  async start(): Promise<null> {
    return null;
  }
  async check(): Promise<boolean> {
    return true;
  }
}

export const DEV_VERIFICATION_CODE = "000000";

class DevVerifier implements PhoneVerifier {
  readonly name = "dev" as const;
  readonly required = true;
  async start(_phone: string): Promise<VerificationChallenge> {
    return { id: "dev", method: "dev" };
  }
  async check(_challenge: VerificationChallenge, code: string): Promise<boolean> {
    return code === DEV_VERIFICATION_CODE;
  }
}

/** The platform setting. Off until the future OTP feature exists. */
export const CUSTOMER_PHONE_VERIFICATION_SETTING = "off" as "off" | "on";

export function getPhoneVerifier(): PhoneVerifier {
  const wanted = serverEnv().PHONE_VERIFIER;
  // The dev provider is refused outside development, whatever the environment says.
  if (
    wanted === "dev" &&
    process.env.NODE_ENV === "development" &&
    CUSTOMER_PHONE_VERIFICATION_SETTING !== "off"
  ) {
    return new DevVerifier();
  }
  return new NoneVerifier();
}
