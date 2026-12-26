import "server-only";
import { NextResponse } from "next/server";
import { RateLimitError, enforceRateLimit, userKey } from "./rate-limit";
import type { RateLimitBucket } from "@/lib/iris/ops-policy";

/** Applies a per-user rate limit. Returns the response to send when the limit is hit, else null. */
export async function limited(bucket: RateLimitBucket, userId: string): Promise<NextResponse | null> {
  try {
    await enforceRateLimit(bucket, userKey(userId));
    return null;
  } catch (e) {
    if (e instanceof RateLimitError) {
      return NextResponse.json({ error: e.message }, { status: 429, headers: { "Retry-After": String(e.resetsInSec) } });
    }
    return NextResponse.json({ error: "Try again in a moment." }, { status: 503 });
  }
}
