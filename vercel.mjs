// Vercel reads this at build time.
// Browsers block the Google sign-in redirect when Firebase's sign-in page is on
// a different domain from the app. This serves that page from the app's own
// domain, using whichever Firebase project this build is set up for (test or
// live). REACT_APP_FIREBASE_AUTH_DOMAIN must then be the app's own domain.
// https://firebase.google.com/docs/auth/web/redirect-best-practices
const projectId = process.env.REACT_APP_FIREBASE_PROJECT_ID;
if (!projectId) throw new Error("REACT_APP_FIREBASE_PROJECT_ID is not set for this build.");

export const config = {
  rewrites: [
    { source: "/__/auth/:path*", destination: `https://${projectId}.firebaseapp.com/__/auth/:path*` },
  ],
};
