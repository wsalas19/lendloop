import { clerkMiddleware } from "@clerk/nextjs/server";

// Next.js 16 proxy (formerly middleware). It keeps Clerk session state fresh
// for every route. Route-level authorization lives in the dashboard Server
// Component layout (await auth() + redirect) and in Convex functions, which
// re-verify the Clerk JWT on every call; the public landing page stays open.
export default clerkMiddleware(async (auth, request) => {
  // Early redirect for browser navigations to the dashboard; the dashboard
  // layout (await auth()) and Convex JWT checks enforce the same rule again.
  const { pathname } = request.nextUrl;
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    const { userId } = await auth();
    if (!userId) {
      await auth.protect();
    }
  }
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
