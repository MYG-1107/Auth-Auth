(() => {
  const config = window.EXPENSEDESK_AUTH_CONFIG || {};
  const form = document.querySelector("[data-auth-form]");
  const alertBox = document.querySelector("[data-auth-alert]");
  const demoEntry = document.querySelector("[data-demo-entry]");

  function showMessage(message) {
    if (!alertBox) return;
    alertBox.textContent = Array.isArray(message) ? message.join(" ") : String(message || "");
    alertBox.classList.add("show");
    alertBox.setAttribute("role", "status");
  }

  function apiUrl(endpointKey) {
    const base = String(config.apiBaseUrl || "").replace(/\/+$/, "");
    const path = config.endpoints && config.endpoints[endpointKey];
    if (!base || !path) {
      throw new Error("The authentication API is not configured yet. Please contact the project administrator.");
    }
    return base + path;
  }

  async function apiRequest(endpointKey, payload, method = "POST") {
    const response = await fetch(apiUrl(endpointKey), {
      method,
      credentials: "include",
      headers: payload ? { "Content-Type": "application/json" } : {},
      ...(payload ? { body: JSON.stringify(payload) } : {})
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = Array.isArray(result.message)
        ? result.message.join(" ")
        : result.message;
      throw new Error(message || "The request could not be completed. Please try again.");
    }
    return result;
  }

  if (form) {
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const action = form.dataset.authForm;
      const submitButton = form.querySelector('button[type="submit"]');
      const formData = new FormData(form);
      const email = String(formData.get("email") || "").trim();
      const password = String(formData.get("password") || "");
      const confirmPassword = String(formData.get("confirmPassword") || "");

      if (["signup", "reset"].includes(action) && password !== confirmPassword) {
        showMessage("The passwords do not match. Please check both password fields.");
        return;
      }

      let endpoint;
      let payload;

      if (action === "signup") {
        endpoint = "register";
        payload = {
          name: String(formData.get("name") || "").trim(),
          email,
          password,
          confirmPassword
        };
      } else if (action === "login") {
        endpoint = "login";
        payload = {
          email,
          password,
          rememberMe: form.querySelector('[name="remember"]')?.checked === true
        };
      } else if (action === "forgot") {
        endpoint = "forgotPassword";
        payload = { email };
      } else if (action === "reset") {
        endpoint = "resetPassword";
        payload = {
          token: new URLSearchParams(window.location.search).get("token") || "",
          password,
          confirmPassword
        };
        if (!payload.token) {
          showMessage("This password reset link is missing its token. Request a new reset email.");
          return;
        }
      } else {
        showMessage("This form is not connected to an authentication workflow.");
        return;
      }

      if (submitButton) {
        submitButton.disabled = true;
        submitButton.setAttribute("aria-busy", "true");
      }

      try {
        const result = await apiRequest(endpoint, payload);
        if (action === "login") {
          // Remove any old demo flag before entering the authenticated dashboard.
          try { sessionStorage.removeItem("expensedesk-demo-session"); } catch (error) { /* ignore */ }
          window.location.assign(new URL("../dashboard/", window.location.href).toString());
          return;
        }
        showMessage(result.message || "Your request has been completed.");
        if (action === "reset") {
          form.reset();
        }
      } catch (error) {
        showMessage(error.message || "Something went wrong. Please try again.");
      } finally {
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.removeAttribute("aria-busy");
        }
      }
    });
  }

  if (demoEntry) {
    demoEntry.addEventListener("click", () => {
      try {
        sessionStorage.setItem("expensedesk-demo-session", JSON.stringify({
          mode: "demo-preview",
          role: "employee",
          createdAt: Date.now()
        }));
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
      if (value.length >= 12) score++;
      if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++;
      if (/[0-9]/.test(value)) score++;
      if (/[^A-Za-z0-9]/.test(value)) score++;
      meter.style.width = (score * 25) + "%";
      meterLabel.textContent = [
        "Use at least 12 characters.",
        "Keep going.",
        "Add mixed case and a number.",
        "Add a symbol for another layer.",
        "Strong password pattern."
      ][score];
    });
  }

  const verifyText = document.querySelector("[data-verify-status]");
  if (verifyText) {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      verifyText.textContent = "Open the verification link sent to your email address.";
    } else {
      apiRequest("verifyEmail", { token })
        .then(result => {
          verifyText.textContent = result.message || "Your email has been verified. You can now sign in.";
        })
        .catch(error => {
          verifyText.textContent = error.message || "This verification link is invalid or has expired.";
        });
    }
  }

  document.querySelectorAll("[data-year]").forEach(node => {
    node.textContent = String(new Date().getFullYear());
  });
})();
