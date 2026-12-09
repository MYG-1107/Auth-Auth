// Public frontend configuration only. Safe to expose in browser source.
// Set apiBaseUrl to the deployed NestJS API origin before enabling live auth.
window.EXPENSEDESK_AUTH_CONFIG = Object.freeze({
  apiBaseUrl: "https://expensedesk-auth-api-ddsb.onrender.com",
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
