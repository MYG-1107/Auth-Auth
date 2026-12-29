(() => {
  "use strict";

  const config = window.EXPENSEDESK_AUTH_CONFIG || {};
  const form = document.querySelector("[data-auth-form]");
  const alertBox = document.querySelector("[data-auth-alert]");
  const demoEntry = document.querySelector("[data-demo-entry]");
  const resendVerificationButton = document.querySelector("[data-resend-verification]");

  function showMessage(message, type = "error") {
    if (!alertBox) return;
    alertBox.textContent = Array.isArray(message)
      ? message.join(" ")
      : String(message || "");
    alertBox.dataset.state = type;
    alertBox.classList.add("show");
    alertBox.setAttribute("role", type === "error" ? "alert" : "status");
  }

  function clearMessage() {
    if (!alertBox) return;
    alertBox.textContent = "";
    alertBox.classList.remove("show");
    delete alertBox.dataset.state;
  }

  function field(formElement, name) {
    return formElement.elements.namedItem(name);
  }

  function value(formElement, name) {
    const element = field(formElement, name);
    return element && "value" in element ? String(element.value || "") : "";
  }

  function validationError(formElement, control, message) {
    if (control && typeof control.focus === "function") {
      control.setAttribute("aria-invalid", "true");
      control.focus();
    }
    return message;
  }

  function validateForm(formElement, action) {
    const email = value(formElement, "email").trim();
    const emailControl = field(formElement, "email");
    const password = value(formElement, "password");
    const confirmPassword = value(formElement, "confirmPassword");

    if (action === "signup") {
      const name = value(formElement, "name").trim();
      const nameControl = field(formElement, "name");
      if (name.length < 2) {
        return validationError(formElement, nameControl, "Enter your full name using at least 2 characters.");
      }
      if (name.length > 80) {
        return validationError(formElement, nameControl, "Your name must be 80 characters or fewer.");
      }
    }

    if (["signup", "login", "forgot"].includes(action)) {
      if (!email) {
        return validationError(formElement, emailControl, "Enter your email address.");
      }
      if (emailControl && (emailControl.validity.typeMismatch || email.length > 254)) {
        return validationError(formElement, emailControl, "Enter a valid email address.");
      }
    }

    if (["signup", "login", "reset"].includes(action)) {
      const passwordControl = field(formElement, "password");
      if (!password) {
        return validationError(formElement, passwordControl, "Enter your password.");
      }
      if (["signup", "reset"].includes(action) && password.length < 12) {
        return validationError(formElement, passwordControl, "Use a password with at least 12 characters.");
      }
      if (password.length > 128) {
        return validationError(formElement, passwordControl, "Your password must be 128 characters or fewer.");
      }
    }

    if (["signup", "reset"].includes(action)) {
      const confirmControl = field(formElement, "confirmPassword");
      if (!confirmPassword) {
        return validationError(formElement, confirmControl, "Confirm your password.");
      }
      if (password !== confirmPassword) {
        return validationError(formElement, confirmControl, "The passwords do not match. Please check both fields.");
      }
    }

    if (action === "signup") {
      const terms = formElement.querySelector('[name="termsAccepted"]');
      if (!terms || !terms.checked) {
        return validationError(
          formElement,
          terms,
          "Please confirm that you agree to the project terms before creating your account."
        );
      }
    }

    if (action === "reset") {
      const token = new URLSearchParams(window.location.search).get("token");
      if (!token) {
        return "This password reset link is missing its token. Request a new reset email.";
      }
    }

    return "";
  }

  function apiUrl(endpointKey) {
    const base = String(config.apiBaseUrl || "").replace(/\/+$/, "");
    const path = config.endpoints && config.endpoints[endpointKey];
    if (!base || !path) {
      throw new Error("The authentication API is not configured. Please contact the project administrator.");
    }
    return base + path;
  }

  async function apiRequest(endpointKey, payload) {
    let response;
    try {
      response = await fetch(apiUrl(endpointKey), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    } catch (error) {
      throw new Error(
        "Unable to reach the ExpenseDesk API. The backend may be starting, unavailable, or blocked by the browser. Please try again shortly."
      );
    }

    const rawBody = await response.text();
    let result = {};
    if (rawBody) {
      try {
        result = JSON.parse(rawBody);
      } catch {
        result = {};
      }
    }

    if (!response.ok) {
      const message = Array.isArray(result.message)
        ? result.message.join(" ")
        : result.message;

      if (response.status >= 500) {
        throw new Error(
          message || "The ExpenseDesk server is not ready to process this request. Please try again later."
        );
      }
      throw new Error(message || "The request could not be completed. Please check your details and try again.");
    }

    return result;
  }

  if (form) {
    // Use visible, consistent validation feedback instead of browser-native
    // validation bubbles that can make the submit button appear unresponsive.
    form.noValidate = true;

    form.addEventListener("input", event => {
      if (event.target && event.target.matches("input")) {
        event.target.removeAttribute("aria-invalid");
      }
      clearMessage();
    });

    form.addEventListener("change", event => {
      if (event.target && event.target.matches("input")) {
        event.target.removeAttribute("aria-invalid");
      }
      clearMessage();
    });

    form.addEventListener("submit", async event => {
      event.preventDefault();

      if (form.dataset.submitting === "true") return;

      const action = form.dataset.authForm;
      const submitButton = form.querySelector('button[type="submit"]');
      const validationMessage = validateForm(form, action);

      if (validationMessage) {
        showMessage(validationMessage, "error");
        return;
      }

      const formData = new FormData(form);
      const email = String(formData.get("email") || "").trim();
      const password = String(formData.get("password") || "");
      const confirmPassword = String(formData.get("confirmPassword") || "");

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
      } else {
        showMessage("This form is not connected to an authentication workflow.", "error");
        return;
      }

      form.dataset.submitting = "true";
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.setAttribute("aria-busy", "true");
      }

      showMessage(
        action === "signup" ? "Creating your account…" :
        action === "login" ? "Signing you in…" :
        action === "forgot" ? "Submitting your request…" :
        "Updating your password…",
        "info"
      );

      try {
        const result = await apiRequest(endpoint, payload);

        if (action === "login") {
          try {
            sessionStorage.removeItem("expensedesk-demo-session");
          } catch (error) {
            // Session storage is optional; the server session cookie is authoritative.
          }
          const role = result.user && result.user.role;
          const destination = ["manager", "finance", "admin"].includes(role)
            ? "../dashboard/?view=approvals"
            : "../dashboard/?action=new-expense";
          window.location.assign(new URL(destination, window.location.href).toString());
          return;
        }

        showMessage(
          result.message || "Your request has been completed.",
          "success"
        );

        if (action === "signup") {
          const passwordControl = field(form, "password");
          const confirmControl = field(form, "confirmPassword");
          if (passwordControl) passwordControl.value = "";
          if (confirmControl) confirmControl.value = "";
        } else if (action === "reset") {
          form.reset();
        }
      } catch (error) {
        showMessage(error.message || "Something went wrong. Please try again.", "error");
      } finally {
        form.dataset.submitting = "false";
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.removeAttribute("aria-busy");
        }
      }
    });
  }

  if (resendVerificationButton) {
    resendVerificationButton.addEventListener("click", async () => {
      const signupForm = document.querySelector('[data-auth-form="signup"]');
      const emailControl = signupForm && field(signupForm, "email");
      const email = emailControl && "value" in emailControl
        ? String(emailControl.value || "").trim()
        : "";

      if (!email || (emailControl && emailControl.validity.typeMismatch)) {
        showMessage("Enter the email address you used to register.", "error");
        if (emailControl && typeof emailControl.focus === "function") {
          emailControl.focus();
        }
        return;
      }

      resendVerificationButton.disabled = true;
      showMessage("Requesting a verification email…", "info");
      try {
        const result = await apiRequest("resendVerification", { email });
        showMessage(
          result.message || "If the account needs verification, a verification email will be sent.",
          "success"
        );
      } catch (error) {
        showMessage(error.message || "Unable to request a verification email. Please try again.", "error");
      } finally {
        resendVerificationButton.disabled = false;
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
        showMessage("This browser blocked session storage. Enable it to preview the dashboard.", "error");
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
      const current = password.value;
      let score = 0;
      if (current.length >= 12) score++;
      if (/[A-Z]/.test(current) && /[a-z]/.test(current)) score++;
      if (/[0-9]/.test(current)) score++;
      if (/[^A-Za-z0-9]/.test(current)) score++;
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
