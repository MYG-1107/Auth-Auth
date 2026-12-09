(() => {
  let session = null;
  try {
    session = JSON.parse(sessionStorage.getItem("expensedesk-demo-session") || "null");
  } catch (error) {
    session = null;
  }
  if (!session || session.mode !== "demo-preview") {
    window.location.replace("../login/?next=dashboard");
    return;
  }
  document.body.removeAttribute("data-protected");
  const signOut = document.querySelector("[data-demo-logout]");
  if (signOut) {
    signOut.addEventListener("click", () => {
      sessionStorage.removeItem("expensedesk-demo-session");
      window.location.replace("../login/");
    });
  }
})();