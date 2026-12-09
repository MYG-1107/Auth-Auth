(() => {
  const config = window.EXPENSEDESK_AUTH_CONFIG || {};
  const form = document.querySelector("[data-auth-form]");
  const alertBox = document.querySelector("[data-auth-alert]");
  const demoEntry = document.querySelector("[data-demo-entry]");
  function showMessage(message) {
    if (!alertBox) return;
    alertBox.textContent = message;
    alertBox.classList.add("show");
    alertBox.setAttribute("role", "status");
  }
  if (form) {
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (form.dataset.authForm === "signup") {
        const passwordValue = form.querySelector('[name="password"]')?.value || "";
        const confirmValue = form.querySelector('[name="confirmPassword"]')?.value || "";
        if (passwordValue !== confirmValue) {
          showMessage("The passwords do not match. Please check both password fields.");
          return;
        }
      }
      const messages = {
        signup: "The sign-up form is ready for backend integration, but registration is not connected yet. No details were sent or stored. Do not use a real password in this preview.",
        login: "Login is not connected to an authentication API yet. No credentials were sent or stored. Use the clearly labelled demo preview below to inspect the dashboard.",
        forgot: "Password reset email is not connected yet. No reset email was sent. The backend must create a one-time reset token and send it through the email provider."
      };
      showMessage(messages[form.dataset.authForm] || "This form is waiting for its backend integration.");
    });
  }
  if (demoEntry) {
    demoEntry.addEventListener("click", () => {
      try {
        sessionStorage.setItem("expensedesk-demo-session", JSON.stringify({mode:"demo-preview",role:"employee",createdAt:Date.now()}));
        window.location.href = "../dashboard/";
      } catch (error) {
        showMessage("This browser blocked session storage. Enable it to preview the dashboard.");
      }
    });
  }
  document.querySelectorAll("[data-toggle-password]").forEach(button => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.togglePassword);
      if (!input) return;
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      button.textContent = reveal ? "HIDE" : "SHOW";
      button.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
    });
  });
  const password = document.querySelector("#password");
  const meter = document.querySelector("[data-password-meter]");
  const meterLabel = document.querySelector("[data-password-label]");
  if (password && meter && meterLabel) {
    password.addEventListener("input", () => {
      const value = password.value;
      let score = 0;
      if (value.length >= 8) score++;
      if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++;
      if (/[0-9]/.test(value)) score++;
      if (/[^A-Za-z0-9]/.test(value)) score++;
      meter.style.width = (score * 25) + "%";
      meterLabel.textContent = ["Use at least 8 characters.","Keep going.","Add a number and mixed case.","Good password pattern.","Strong password pattern."][score];
    });
  }
  const verifyText = document.querySelector("[data-verify-status]");
  if (verifyText) {
    const params = new URLSearchParams(window.location.search);
    verifyText.textContent = params.has("token")
      ? "A verification token is present in this URL, but no server has validated it yet."
      : "Open the verification link sent by the application once email delivery is connected.";
  }
  document.querySelectorAll("[data-year]").forEach(node => { node.textContent = String(new Date().getFullYear()); });
  // Public API base URL only. SMTP credentials and Resend keys stay server-side.
  if (config.apiBaseUrl && alertBox && alertBox.dataset.backendNotice === "true") {
    alertBox.textContent = "Backend URL configured. Wire this form to the approved API contract before enabling submissions.";
  }
})();