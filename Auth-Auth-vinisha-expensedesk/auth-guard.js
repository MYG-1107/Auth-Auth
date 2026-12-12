(() => {
  const config = window.EXPENSEDESK_AUTH_CONFIG || {};
  const demoKey = "expensedesk-demo-session";
  const loginUrl = "../login/";

  function redirectToLogin() {
    const next = encodeURIComponent("dashboard");
    window.location.replace(loginUrl + "?next=" + next);
  }

  function enableDemoPreview(signOutButtons) {
    document.body.removeAttribute("data-protected");
    signOutButtons.forEach(signOutButton => {
      signOutButton.addEventListener("click", () => {
        sessionStorage.removeItem(demoKey);
        window.location.replace(loginUrl);
      });
    });
  }

  const signOutButtons = Array.from(document.querySelectorAll("[data-demo-logout]"));
  let demoSession = null;
  try {
    demoSession = JSON.parse(sessionStorage.getItem(demoKey) || "null");
  } catch (error) {
    demoSession = null;
  }

  // The demo entry remains an explicitly labelled, non-authenticated UI preview.
  if (demoSession && demoSession.mode === "demo-preview") {
    enableDemoPreview(signOutButtons);
    return;
  }

  const base = String(config.apiBaseUrl || "").replace(/\/+$/, "");
  const mePath = config.endpoints && config.endpoints.currentUser;
  const logoutPath = config.endpoints && config.endpoints.logout;

  if (!base || !mePath) {
    redirectToLogin();
    return;
  }

  fetch(base + mePath, { method: "GET", credentials: "include" })
    .then(async response => {
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.user || !result.csrfToken) {
        throw new Error("Authentication is required.");
      }
      document.body.removeAttribute("data-protected");

      const avatar = document.querySelector(".top-avatar");
      if (avatar && result.user.name) {
        avatar.textContent = result.user.name
          .split(/\s+/)
          .slice(0, 2)
          .map(part => part.charAt(0).toUpperCase())
          .join("");
        avatar.setAttribute("aria-label", "Signed in as " + result.user.name);
      }

      if (signOutButtons.length && logoutPath) {
        signOutButtons.forEach(signOutButton => {
          signOutButton.addEventListener("click", async () => {
            signOutButtons.forEach(button => { button.disabled = true; });
            try {
              await fetch(base + logoutPath, {
                method: "POST",
                credentials: "include",
                headers: { "X-CSRF-Token": result.csrfToken }
              });
            } finally {
              window.location.replace(loginUrl);
            }
          });
        });
      }
    })
    .catch(() => redirectToLogin());
})();
