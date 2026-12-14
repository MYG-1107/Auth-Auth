// Public frontend configuration only. Safe to expose in browser source.
// Use the local API for localhost previews and the deployed API elsewhere.
const isLocalFrontend = ["localhost", "127.0.0.1"].includes(window.location.hostname);

window.EXPENSEDESK_AUTH_CONFIG = Object.freeze({
  apiBaseUrl: isLocalFrontend
    ? `http://${window.location.hostname}:3000`
    : "https://expensedesk-auth-api-ddsb.onrender.com",
  endpoints: Object.freeze({
    register: "/api/v1/auth/register",
    login: "/api/v1/auth/login",
    refresh: "/api/v1/auth/refresh",
    logout: "/api/v1/auth/logout",
    currentUser: "/api/v1/auth/me",
    verifyEmail: "/api/v1/auth/verify-email",
    resendVerification: "/api/v1/auth/resend-verification",
    forgotPassword: "/api/v1/auth/forgot-password",
    resetPassword: "/api/v1/auth/reset-password"
  })
});
