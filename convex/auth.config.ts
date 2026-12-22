import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

// Clerk JWT template named "convex" (issuer = Clerk Frontend API URL).
export default {
  providers: [
    {
      domain: env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
