(() => {
  const panels = Array.from(document.querySelectorAll("[data-panel]"));
  const navLinks = Array.from(document.querySelectorAll("[data-view]"));
  const roleSelect = document.getElementById("role-select");
  const sidebar = document.getElementById("sidebar");
  const mobileMenu = document.getElementById("mobile-menu");
  const modal = document.getElementById("expense-modal");
  const detailModal = document.getElementById("expense-detail-modal");
  const expenseForm = document.getElementById("expense-form");
  const saveDraftButton = document.getElementById("save-draft-button");
  const toast = document.getElementById("toast");

  const searchInput = document.getElementById("my-expenses-search");
  const statusFilterSelect = document.getElementById("my-expenses-status-filter");
  const categoryFilterSelect = document.getElementById("my-expenses-category-filter");

  let toastTimer;
  let allExpenses = [];
  let activeDetailExpense = null;

  function getApiBaseUrl() {
    const isLocalHost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    if (isLocalHost) {
      return "http://localhost:3000";
    }
    const configured = window.EXPENSEDESK_AUTH_CONFIG && window.EXPENSEDESK_AUTH_CONFIG.apiBaseUrl;
    return configured || "http://localhost:3000";
  }

  function showToast(message) {
    toast.textContent = message;
    toast.hidden = false;
    requestAnimationFrame(() => toast.classList.add("show"));
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("show");
      window.setTimeout(() => { toast.hidden = true; }, 220);
    }, 3600);
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatStatusBadge(status) {
    const map = {
      draft: { label: "Draft", cls: "status-pending" },
      pending: { label: "Pending review", cls: "status-pending" },
      approved: { label: "Approved", cls: "status-approved" },
      rejected: { label: "Rejected", cls: "status-rejected" },
      changes_requested: { label: "Needs changes", cls: "status-rejected" },
    };
    const item = map[status] || { label: status || "Pending", cls: "status-pending" };
    return `<span class="status ${item.cls}">${escapeHtml(item.label)}</span>`;
  }

  function formatDate(isoOrDate) {
    if (!isoOrDate) return "—";
    const d = new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  function formatAmount(amount, currency) {
    const num = Number(amount || 0);
    const curr = currency || "INR";
    return `${escapeHtml(curr)} ${num.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  function setView(view) {
    panels.forEach(panel => panel.classList.toggle("active", panel.dataset.panel === view));
    navLinks.forEach(link => link.classList.toggle("active", link.dataset.view === view));
    const activeLink = navLinks.find(link => link.dataset.view === view);
    document.getElementById("breadcrumb-current").textContent = activeLink ? activeLink.textContent.trim() : "Overview";
    sidebar.classList.remove("open");
    mobileMenu.setAttribute("aria-expanded", "false");
  }

  function setRole(role) {
    const labels = {
      employee: "Employee",
      manager: "Manager preview",
      finance: "Finance preview",
    };
    document.getElementById("sidebar-user-role").textContent = labels[role] || "Employee";
    document.querySelectorAll(".manager-only").forEach(el => { el.hidden = role !== "manager"; });
    document.querySelectorAll(".finance-only").forEach(el => { el.hidden = role !== "finance"; });
  }

  function updateStats(expenses) {
    const total = expenses.length;
    const pending = expenses.filter(e => e.status === "pending").length;
    const approvedList = expenses.filter(e => e.status === "approved");
    const approvedSum = approvedList.reduce((acc, e) => acc + Number(e.amount || 0), 0);
    const needsAction = expenses.filter(
      e => e.status === "draft" || e.status === "changes_requested"
    ).length;

    const pad2 = n => String(n).padStart(2, "0");

    document.getElementById("stat-total-submissions").textContent = pad2(total);
    document.getElementById("stat-pending-count").textContent = pad2(pending);
    document.getElementById("stat-approved-amount").textContent = approvedSum.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    document.getElementById("stat-action-needed").textContent = pad2(needsAction);

    document.getElementById("my-stat-total").textContent = pad2(total);
    document.getElementById("my-stat-pending").textContent = pad2(pending);
    document.getElementById("my-stat-approved").textContent = pad2(approvedList.length);
    document.getElementById("my-stat-changes").textContent = pad2(needsAction);
  }

  function renderExpenseRow(expense, showEditAction = true) {
    const id = escapeHtml(expense._id);
    const canEdit =
      showEditAction &&
      (expense.status === "draft" || expense.status === "changes_requested");
    const hasReceipt = Boolean(expense.receipt && expense.receipt.storageKey);

    const actions = [
      `<button class="text-button" type="button" data-action="details" data-id="${id}">Details</button>`,
      hasReceipt
        ? `<button class="text-button" type="button" data-action="receipt" data-id="${id}">Receipt</button>`
        : "",
      canEdit
        ? `<button class="text-button" type="button" data-action="edit" data-id="${id}">Edit &amp; resubmit</button>`
        : "",
    ]
      .filter(Boolean)
      .join(" · ");

    return `
      <tr data-id="${id}">
        <td>
          <div class="expense-name">
            <span>
              <strong>${escapeHtml(expense.title)}</strong>
              <small>${escapeHtml(expense.businessPurpose || "")}${expense.managerComments ? " · Comment: " + escapeHtml(expense.managerComments) : ""}</small>
            </span>
          </div>
        </td>
        <td>${escapeHtml(expense.category)}</td>
        <td>${escapeHtml(formatDate(expense.expenseDate || expense.createdAt))}</td>
        <td class="amount">${formatAmount(expense.amount, expense.currency)}</td>
        <td>${formatStatusBadge(expense.status)}</td>
        <td>${actions}</td>
      </tr>
    `;
  }

  function getFilteredExpenses() {
    const q = (searchInput ? searchInput.value : "").trim().toLowerCase();
    const st = statusFilterSelect ? statusFilterSelect.value : "all";
    const cat = categoryFilterSelect ? categoryFilterSelect.value : "all";

    return allExpenses.filter(item => {
      const matchesStatus = st === "all" || item.status === st;
      const matchesCategory = cat === "all" || item.category === cat;
      const hay = `${item.title || ""} ${item.businessPurpose || ""} ${item.category || ""} ${item.managerComments || ""}`.toLowerCase();
      const matchesQuery = !q || hay.includes(q);
      return matchesStatus && matchesCategory && matchesQuery;
    });
  }

  function renderTables() {
    const overviewTbody = document.getElementById("overview-expenses-tbody");
    const myTbody = document.getElementById("my-expenses-tbody");

    const recentThree = allExpenses.slice(0, 3);
    overviewTbody.innerHTML = recentThree.length
      ? recentThree.map(e => renderExpenseRow(e, true)).join("")
      : `<tr><td colspan="6">No expenses yet. Click "Submit an expense" to create your first claim.</td></tr>`;

    const filtered = getFilteredExpenses();
    myTbody.innerHTML = filtered.length
      ? filtered.map(e => renderExpenseRow(e, true)).join("")
      : `<tr><td colspan="6">No matching expenses found.</td></tr>`;
  }

  async function loadCurrentUser() {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/auth/me`, {
        credentials: "include",
      });
      if (!res.ok) return;
      const data = await res.json();
      const user = data.user || data;
      if (user && user.name) {
        document.getElementById("sidebar-user-name").textContent = user.name;
        const firstName = user.name.split(" ")[0];
        document.getElementById("greeting").innerHTML = `Good morning, ${escapeHtml(firstName)} <span class="wave">✦</span>`;
        const initials = user.name
          .split(" ")
          .filter(Boolean)
          .slice(0, 2)
          .map(p => p[0].toUpperCase())
          .join("");
        if (initials) {
          document.getElementById("sidebar-avatar").textContent = initials;
          document.getElementById("topbar-avatar").textContent = initials;
        }
      }
    } catch {
      // Keep default header text if auth/me is unreachable
    }
  }

  async function fetchMyExpenses() {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/expenses/my`, {
        credentials: "include",
      });
      if (!res.ok) {
        throw new Error(`Request failed (${res.status})`);
      }
      const data = await res.json();
      allExpenses = Array.isArray(data.expenses) ? data.expenses : [];
      updateStats(allExpenses);
      renderTables();
    } catch (err) {
      const msg = `Could not load expenses: ${err.message}`;
      document.getElementById("overview-expenses-tbody").innerHTML =
        `<tr><td colspan="6">${escapeHtml(msg)}</td></tr>`;
      document.getElementById("my-expenses-tbody").innerHTML =
        `<tr><td colspan="6">${escapeHtml(msg)}</td></tr>`;
    }
  }

  function openExpenseModal(existingExpense = null) {
    expenseForm.reset();
    const editIdInput = document.getElementById("expense-edit-id");

    if (existingExpense) {
      editIdInput.value = existingExpense._id;
      document.getElementById("modal-kicker").textContent = "EDIT & RESUBMIT";
      document.getElementById("modal-title").textContent = "Update expense claim";
      document.getElementById("modal-subtitle").textContent =
        "Edit your claim details or upload a replacement receipt and resubmit.";
      document.getElementById("expense-title").value = existingExpense.title || "";
      document.getElementById("expense-purpose").value = existingExpense.businessPurpose || "";
      document.getElementById("expense-category").value = existingExpense.category || "Travel";
      document.getElementById("expense-amount").value = existingExpense.amount || "";
      document.getElementById("expense-currency").value = existingExpense.currency || "INR";
      document.getElementById("expense-description").value = existingExpense.description || "";
      if (existingExpense.expenseDate) {
        const d = new Date(existingExpense.expenseDate);
        if (!Number.isNaN(d.getTime())) {
          document.getElementById("expense-date").value = d.toISOString().slice(0, 10);
        }
      }
    } else {
      editIdInput.value = "";
      document.getElementById("modal-kicker").textContent = "NEW CLAIM";
      document.getElementById("modal-title").textContent = "Submit an expense";
      document.getElementById("modal-subtitle").textContent =
        "Enter expense details and optionally attach a receipt.";
      document.getElementById("expense-currency").value = "INR";
      document.getElementById("expense-date").value = new Date().toISOString().slice(0, 10);
    }

    modal.hidden = false;
    document.getElementById("expense-title").focus();
  }

  function closeModal() {
    modal.hidden = true;
  }

  function closeDetailModal() {
    detailModal.hidden = true;
    activeDetailExpense = null;
  }

  async function openReceipt(expenseId) {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/expenses/${encodeURIComponent(expenseId)}/receipt`, {
        credentials: "include",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || `Failed to load receipt (${res.status})`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function openExpenseDetails(expenseId) {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/expenses/${encodeURIComponent(expenseId)}`, {
        credentials: "include",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || `Failed to load details (${res.status})`);
      }
      const data = await res.json();
      const exp = data.expense;
      const history = Array.isArray(data.history) ? data.history : [];
      activeDetailExpense = exp;

      document.getElementById("detail-modal-title").textContent = exp.title;
      document.getElementById("detail-modal-subtitle").textContent =
        `Status: ${exp.status} · ${formatAmount(exp.amount, exp.currency)}`;

      const historyHtml = history.length
        ? `<ul>${history
            .map(h => `<li><strong>${escapeHtml(h.action)}</strong> — ${escapeHtml(h.comments || "")} (${escapeHtml(formatDate(h.createdAt))})</li>`)
            .join("")}</ul>`
        : "<p>No workflow history entries yet.</p>";

      document.getElementById("detail-modal-body").innerHTML = `
        <p><strong>Business purpose:</strong> ${escapeHtml(exp.businessPurpose)}</p>
        <p><strong>Category:</strong> ${escapeHtml(exp.category)} · <strong>Date:</strong> ${escapeHtml(formatDate(exp.expenseDate))}</p>
        <p><strong>Description:</strong> ${escapeHtml(exp.description || "—")}</p>
        <p><strong>Manager comments:</strong> ${escapeHtml(exp.managerComments || "None")}</p>
        <p><strong>Receipt:</strong> ${escapeHtml(exp.receipt?.originalName || "No receipt attached")}</p>
        <div><strong>Approval &amp; submission history:</strong>${historyHtml}</div>
      `;

      const receiptBtn = document.getElementById("detail-view-receipt-btn");
      receiptBtn.hidden = !(exp.receipt && exp.receipt.storageKey);

      const editBtn = document.getElementById("detail-edit-resubmit-btn");
      editBtn.hidden = !(exp.status === "draft" || exp.status === "changes_requested");

      detailModal.hidden = false;
    } catch (err) {
      showToast(err.message);
    }
  }

  async function saveExpenseForm(targetStatus) {
    const editId = document.getElementById("expense-edit-id").value.trim();
    const formData = new FormData();
    formData.append("title", document.getElementById("expense-title").value.trim());
    formData.append("businessPurpose", document.getElementById("expense-purpose").value.trim());
    formData.append("category", document.getElementById("expense-category").value);
    formData.append("amount", document.getElementById("expense-amount").value);
    formData.append("currency", (document.getElementById("expense-currency").value || "INR").trim().toUpperCase());
    formData.append("expenseDate", document.getElementById("expense-date").value);

    const desc = document.getElementById("expense-description").value.trim();
    if (desc) {
      formData.append("description", desc);
    }

    if (editId) {
      formData.append("resubmitAs", targetStatus);
    } else {
      formData.append("status", targetStatus);
    }

    const fileInput = document.getElementById("expense-receipt");
    if (fileInput && fileInput.files && fileInput.files[0]) {
      formData.append("receipt", fileInput.files[0]);
    }

    const url = editId
      ? `${getApiBaseUrl()}/api/expenses/${encodeURIComponent(editId)}`
      : `${getApiBaseUrl()}/api/expenses`;
    const method = editId ? "PATCH" : "POST";

    try {
      const res = await fetch(url, {
        method,
        credentials: "include",
        body: formData,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const message = Array.isArray(errData.message)
          ? errData.message.join(", ")
          : errData.message || `Request failed (${res.status})`;
        throw new Error(message);
      }
      closeModal();
      showToast(
        targetStatus === "draft"
          ? "Saved expense as draft."
          : editId
            ? "Expense updated and resubmitted."
            : "Expense submitted for approval."
      );
      await fetchMyExpenses();
    } catch (err) {
      showToast(err.message);
    }
  }

  roleSelect.addEventListener("change", () => {
    setRole(roleSelect.value);
    showToast(`Switched preview role to ${roleSelect.value}.`);
  });

  navLinks.forEach(link => link.addEventListener("click", () => setView(link.dataset.view)));
  document.querySelectorAll("[data-go-view]").forEach(link => link.addEventListener("click", () => setView(link.dataset.goView)));
  document.querySelectorAll("[data-open-access]").forEach(link => link.addEventListener("click", event => {
    event.preventDefault();
    setView("access");
  }));

  mobileMenu.addEventListener("click", () => {
    const opened = sidebar.classList.toggle("open");
    mobileMenu.setAttribute("aria-expanded", String(opened));
    mobileMenu.setAttribute("aria-label", opened ? "Close navigation" : "Open navigation");
  });

  document.querySelectorAll("[data-open-expense]").forEach(button =>
    button.addEventListener("click", () => openExpenseModal(null))
  );
  document.querySelectorAll("[data-close-expense]").forEach(button =>
    button.addEventListener("click", closeModal)
  );
  modal.addEventListener("click", event => { if (event.target === modal) closeModal(); });

  document.getElementById("close-detail-modal").addEventListener("click", closeDetailModal);
  document.getElementById("detail-close-btn").addEventListener("click", closeDetailModal);
  detailModal.addEventListener("click", event => { if (event.target === detailModal) closeDetailModal(); });

  document.getElementById("detail-view-receipt-btn").addEventListener("click", () => {
    if (activeDetailExpense && activeDetailExpense._id) {
      openReceipt(activeDetailExpense._id);
    }
  });

  document.getElementById("detail-edit-resubmit-btn").addEventListener("click", () => {
    if (activeDetailExpense) {
      const target = activeDetailExpense;
      closeDetailModal();
      openExpenseModal(target);
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !modal.hidden) closeModal();
    if (event.key === "Escape" && !detailModal.hidden) closeDetailModal();
    if (event.key === "Escape" && sidebar.classList.contains("open")) {
      sidebar.classList.remove("open");
      mobileMenu.setAttribute("aria-expanded", "false");
    }
  });

  saveDraftButton.addEventListener("click", () => saveExpenseForm("draft"));
  expenseForm.addEventListener("submit", event => {
    event.preventDefault();
    saveExpenseForm("pending");
  });

  if (searchInput) searchInput.addEventListener("input", renderTables);
  if (statusFilterSelect) statusFilterSelect.addEventListener("change", renderTables);
  if (categoryFilterSelect) categoryFilterSelect.addEventListener("change", renderTables);

  document.addEventListener("click", event => {
    const btn = event.target.closest("button[data-action][data-id]");
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const found = allExpenses.find(e => e._id === id);

    if (action === "details") {
      openExpenseDetails(id);
    } else if (action === "receipt") {
      openReceipt(id);
    } else if (action === "edit" && found) {
      openExpenseModal(found);
    }
  });

  setRole(roleSelect.value);
  loadCurrentUser();
  fetchMyExpenses();
})();