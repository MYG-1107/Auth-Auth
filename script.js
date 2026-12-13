(() => {
  const panels = Array.from(document.querySelectorAll("[data-panel]"));
  const navLinks = Array.from(document.querySelectorAll("[data-view]"));
  const roleSelect = document.getElementById("role-select");
  const sidebar = document.getElementById("sidebar");
  const mobileMenu = document.getElementById("mobile-menu");
  const modal = document.getElementById("expense-modal");
  const detailModal = document.getElementById("expense-detail-modal");
  const approvalInspectorModal = document.getElementById("approval-inspector-modal");
  const approvalActionModal = document.getElementById("approval-action-modal");
  const expenseForm = document.getElementById("expense-form");
  const saveDraftButton = document.getElementById("save-draft-button");
  const toast = document.getElementById("toast");
  const notificationsPanel = document.getElementById("notifications-panel");
  const notificationList = document.getElementById("notification-list");
  const notificationLoadMore = document.getElementById("notification-load-more");
  const notificationMarkAll = document.getElementById("notification-mark-all");
  const notificationToggleButtons = Array.from(
    document.querySelectorAll(".notification-toggle"),
  );

  const searchInput = document.getElementById("my-expenses-search");
  const statusFilterSelect = document.getElementById("my-expenses-status-filter");
  const categoryFilterSelect = document.getElementById("my-expenses-category-filter");
  const launchCreateExpense =
    new URLSearchParams(window.location.search).get("action") === "new-expense";

  let toastTimer;
  let allExpenses = [];
  let activeDetailExpense = null;
  let authenticatedUser = null;
  let activeRole = roleSelect.value;
  let approvalExpenses = [];
  let approvalLimit = null;
  let approvalLimitCurrency = "INR";
  let activeApprovalAction = null;
  let approvalReceiptUrl = null;
  let expenseFormDirty = false;
  let selectedReceiptFile = null;
  let activeExpenseReceipt = null;
  let expenseReceiptUrl = null;
  let expenseReceiptZoom = 1;
  let expenseModalGeneration = 0;
  let receiptMarkedForRemoval = false;
  let financeExpenses = [];
  let financeOrganization = { name: "Organization", currency: "INR" };
  let financeLoading = true;
  let financeError = "";
  let financeCurrency = "INR";
  let notifications = [];
  let notificationUnreadCount = 0;
  let notificationsPage = 0;
  let notificationsTotalPages = 1;
  let notificationsLoading = false;
  let detailActivityPage = 0;
  let detailActivityTotalPages = 1;
  let detailActivityGeneration = 0;
  let detailActivityLoading = false;
  const expandedFinanceEntities = new Set();
  const financeCategoryColors = ["#0f766e", "#10b981", "#34d399", "#6ee7b7", "#bbf7d0"];
  let expenseLookups = { categories: ["Travel", "Food", "Business"], suppliers: [], quotes: [], projects: [] };

  function getApiBaseUrl() {
    const configured = window.EXPENSEDESK_AUTH_CONFIG && window.EXPENSEDESK_AUTH_CONFIG.apiBaseUrl;
    if (configured) {
      return String(configured).replace(/\/+$/, "");
    }

    const isLocalHost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    return isLocalHost ? "http://localhost:3000" : "";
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

  function updateNotificationBadges(unreadCount) {
    const count = Number.isFinite(Number(unreadCount))
      ? Math.max(0, Number(unreadCount))
      : 0;
    notificationUnreadCount = count;
    for (const id of [
      "notification-unread-count",
      "finance-notification-unread-count",
    ]) {
      const badge = document.getElementById(id);
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.hidden = count === 0;
    }
    const label = count
      ? `Notifications, ${count} unread`
      : "Notifications";
    notificationToggleButtons.forEach(button => {
      button.setAttribute("aria-label", label);
    });
  }

  async function refreshNotificationUnreadCount() {
    if (!authenticatedUser) return;
    try {
      const res = await fetch(
        `${getApiBaseUrl()}/api/v1/notifications/unread-count`,
        { credentials: "include" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Request failed (${res.status})`);
      }
      updateNotificationBadges(data.unreadCount);
    } catch (error) {
      showToast(`Could not load notification count: ${error.message}`);
    }
  }

  function renderNotifications() {
    notificationList.replaceChildren();
    document.getElementById("notification-panel-summary").textContent =
      notificationUnreadCount
        ? `${notificationUnreadCount} unread`
        : "You're all caught up";
    notificationMarkAll.disabled = notificationUnreadCount === 0;
    notificationMarkAll.setAttribute(
      "aria-disabled",
      String(notificationUnreadCount === 0),
    );

    if (!notifications.length) {
      const empty = document.createElement("p");
      empty.className = "notification-empty";
      empty.textContent = "No notifications yet.";
      notificationList.append(empty);
    } else {
      notifications.forEach(item => {
        const row = document.createElement("article");
        row.className = `notification-item${item.isRead ? "" : " is-unread"}`;
        row.setAttribute("role", "listitem");

        const copy = document.createElement("div");
        copy.className = "notification-item-copy";
        const message = document.createElement("p");
        message.textContent = item.message || "You have a new update.";
        const time = document.createElement("time");
        time.dateTime = item.createdAt || "";
        time.textContent = formatTimestamp(item.createdAt);
        copy.append(message, time);
        row.append(copy);

        if (!item.isRead) {
          const markRead = document.createElement("button");
          markRead.className = "text-button";
          markRead.type = "button";
          markRead.textContent = "Mark read";
          markRead.addEventListener("click", () => {
            markNotificationAsRead(item._id);
          });
          row.append(markRead);
        }
        notificationList.append(row);
      });
    }
    notificationLoadMore.hidden =
      notificationsPage >= notificationsTotalPages;
  }

  async function loadNotifications(reset = false) {
    if (!authenticatedUser || notificationsLoading) return;
    const requestedPage = reset ? 1 : notificationsPage + 1;
    notificationsLoading = true;
    if (reset) {
      notifications = [];
      notificationsPage = 0;
      notificationList.replaceChildren();
      const loading = document.createElement("p");
      loading.className = "notification-empty";
      loading.textContent = "Loading notifications…";
      notificationList.append(loading);
    }
    try {
      const res = await fetch(
        `${getApiBaseUrl()}/api/v1/notifications?page=${requestedPage}&limit=20`,
        { credentials: "include" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Request failed (${res.status})`);
      }
      const loaded = Array.isArray(data.notifications)
        ? data.notifications
        : [];
      notifications = reset ? loaded : notifications.concat(loaded);
      notificationsPage = requestedPage;
      notificationsTotalPages = Number(data.totalPages) || 1;
      renderNotifications();
    } catch (error) {
      notificationList.replaceChildren();
      const message = document.createElement("p");
      message.className = "notification-empty";
      message.textContent = `Could not load notifications: ${error.message}`;
      notificationList.append(message);
      notificationLoadMore.hidden = true;
    } finally {
      notificationsLoading = false;
    }
  }

  async function markNotificationAsRead(notificationId) {
    try {
      const res = await fetch(
        `${getApiBaseUrl()}/api/v1/notifications/${encodeURIComponent(notificationId)}/read`,
        { method: "PATCH", credentials: "include" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Request failed (${res.status})`);
      }
      const wasUnread = notifications.some(
        item => String(item._id) === String(notificationId) && !item.isRead,
      );
      notifications = notifications.map(item =>
        String(item._id) === String(notificationId)
          ? { ...item, isRead: true }
          : item,
      );
      if (wasUnread) {
        updateNotificationBadges(notificationUnreadCount - 1);
      }
      renderNotifications();
      await refreshNotificationUnreadCount();
    } catch (error) {
      showToast(`Could not mark notification as read: ${error.message}`);
    }
  }

  async function markAllNotificationsAsRead() {
    try {
      const res = await fetch(
        `${getApiBaseUrl()}/api/v1/notifications/read-all`,
        { method: "PATCH", credentials: "include" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Request failed (${res.status})`);
      }
      notifications = notifications.map(item => ({ ...item, isRead: true }));
      updateNotificationBadges(0);
      renderNotifications();
      await refreshNotificationUnreadCount();
    } catch (error) {
      showToast(`Could not mark notifications as read: ${error.message}`);
    }
  }

  function toggleNotifications() {
    const opening = notificationsPanel.hidden;
    notificationsPanel.hidden = !opening;
    notificationToggleButtons.forEach(button => {
      button.setAttribute("aria-expanded", String(opening));
    });
    if (opening) {
      void loadNotifications(true);
      void refreshNotificationUnreadCount();
    }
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
      paid: { label: "Paid", cls: "status-approved" },
      processed: { label: "Processed", cls: "status-approved" },
      rejected: { label: "Rejected", cls: "status-rejected" },
      changes_requested: { label: "Needs changes", cls: "status-rejected" },
      correction_requested: { label: "Correction requested", cls: "status-rejected" },
      escalated: { label: "Escalated", cls: "status-pending" },
    };
    const item = map[status] || { label: status || "Pending", cls: "status-pending" };
    return `<span class="status ${item.cls}">${escapeHtml(item.label)}</span>`;
  }

  function formatApprovalStatus(status) {
    const map = {
      pending: ["Submitted", "approval-status-submitted"],
      approved: ["Approved", "approval-status-approved"],
      rejected: ["Rejected", "approval-status-rejected"],
      escalated: ["Escalated", "approval-status-escalated"],
      correction_requested: ["Correction Requested", "approval-status-correction"],
      changes_requested: ["Correction Requested", "approval-status-correction"],
    };
    const [label, className] = map[status] || [String(status || "Submitted"), "approval-status-submitted"];
    return `<span class="approval-status ${className}">${escapeHtml(label)}</span>`;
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
    const curr = String(currency || "INR").toUpperCase();
    try {
      return escapeHtml(new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: curr,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(Number.isFinite(num) ? num : 0));
    } catch {
      return `${escapeHtml(curr)} ${Number.isFinite(num) ? num.toFixed(2) : "0.00"}`;
    }
  }

  function setView(view) {
    if (
      ["approvals", "approval-history"].includes(view) &&
      authenticatedUser &&
      !["manager", "finance", "admin"].includes(authenticatedUser.role)
    ) {
      showToast("Expense approvals are available only to approver accounts.");
      view = "my-expenses";
    }
    document.body.classList.toggle("finance-dashboard-active", view === "overview");
    const switcherMenu = document.getElementById("finance-switcher-menu");
    const switcherToggle = document.getElementById("finance-switcher-toggle");
    if (switcherMenu) switcherMenu.hidden = true;
    if (switcherToggle) switcherToggle.setAttribute("aria-expanded", "false");
    panels.forEach(panel => panel.classList.toggle("active", panel.dataset.panel === view));
    navLinks.forEach(link => link.classList.toggle("active", link.dataset.view === view));
    const activeLink = navLinks.find(link => link.dataset.view === view);
    const viewLabels = {
      overview: "Dashboard",
      "my-expenses": "My Expenses",
      approvals: "Expense Approvals",
      "approval-history": "Approval History",
    };
    document.getElementById("breadcrumb-current").textContent =
      viewLabels[view] || (activeLink ? activeLink.textContent.trim() : "Dashboard");
    const expenseGroup = document.querySelector('[data-submenu-toggle="expenses"]');
    const expenseSubmenu = document.querySelector('[data-submenu="expenses"]');
    const isExpenseView = ["my-expenses", "approvals", "approval-history"].includes(view);
    document.querySelectorAll(".nav-group").forEach(group => group.classList.remove("is-current"));
    if (expenseGroup && expenseSubmenu && isExpenseView) {
      expenseGroup.closest(".nav-group").classList.add("is-current");
      expenseGroup.setAttribute("aria-expanded", "true");
      expenseSubmenu.hidden = false;
      expenseGroup.querySelector(".nav-chevron").textContent = "⌄";
    }
    document.querySelectorAll(".approval-tab").forEach(tab => {
      const active = tab.dataset.view === view;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    sidebar.classList.remove("open");
    mobileMenu.setAttribute("aria-expanded", "false");
    if (view === "approvals") loadApprovalQueue();
    if (view === "approval-history") loadApprovalHistory();
    if (view === "overview") loadDashboardExpenses();
  }

  function setRole(role) {
    const labels = {
      employee: authenticatedUser ? "Employee" : "Employee preview",
      manager: authenticatedUser ? "Manager" : "Manager preview",
      finance: authenticatedUser ? "Finance" : "Finance preview",
      admin: "Admin",
    };
    activeRole = role;
    document.getElementById("sidebar-user-role").textContent = labels[role] || "Employee";
    const canApprove = ["manager", "finance", "admin"].includes(role);
    document.querySelectorAll(".manager-only").forEach(el => { el.hidden = !canApprove; });
    document.querySelectorAll(".finance-only").forEach(el => { el.hidden = !["finance", "admin"].includes(role); });
  }

  function updateStats(expenses) {
    const total = expenses.length;
    const pending = expenses.filter(e => e.status === "pending").length;
    const approvedList = expenses.filter(e => e.status === "approved");
    const approvedSum = approvedList.reduce((acc, e) => acc + Number(e.amount || 0), 0);
    const needsAction = expenses.filter(
      e => e.status === "draft" || e.status === "changes_requested" || e.status === "correction_requested"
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
      (expense.status === "draft" || expense.status === "changes_requested" || expense.status === "correction_requested");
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
    if (overviewTbody) {
      overviewTbody.innerHTML = recentThree.length
        ? recentThree.map(e => renderExpenseRow(e, true)).join("")
        : `<tr><td colspan="6">No expenses yet. Click "Submit an expense" to create your first claim.</td></tr>`;
    }

    const filtered = getFilteredExpenses();
    if (myTbody) {
      myTbody.innerHTML = filtered.length
        ? filtered.map(e => renderExpenseRow(e, true)).join("")
        : `<tr><td colspan="6">No matching expenses found.</td></tr>`;
    }
  }

  function canManageFinance() {
    return Boolean(
      authenticatedUser &&
      ["finance", "admin"].includes(authenticatedUser.role),
    );
  }

  function financeSourceExpenses() {
    return canManageFinance() ? financeExpenses : allExpenses;
  }

  function currencyOptions(expenses) {
    return Array.from(new Set([
      financeOrganization.currency,
      ...expenses.map(expense => String(expense.currency || "").toUpperCase()),
    ].filter(Boolean)));
  }

  function setFinanceOrganization(organization) {
    if (organization && organization.name) {
      financeOrganization = {
        name: organization.name,
        currency: String(organization.currency || "INR").toUpperCase(),
      };
    } else if (authenticatedUser) {
      financeOrganization = {
        name: "My expenses",
        currency: "INR",
      };
    }

    const selector = document.getElementById("finance-org-selector");
    if (selector) {
      selector.innerHTML = `<option value="current">${escapeHtml(financeOrganization.name)}</option>`;
      selector.value = "current";
    }
  }

  function financeEntityGroups() {
    const groups = new Map();
    const ownUserId = authenticatedUser && String(authenticatedUser._id || authenticatedUser.id);
    for (const expense of financeSourceExpenses()) {
      const owner = expense.employeeId && typeof expense.employeeId === "object"
        ? expense.employeeId
        : null;
      const ownerId = owner?._id || expense.employeeId || ownUserId || "my-expenses";
      const key = String(ownerId);
      if (!groups.has(key)) {
        const isCurrentUser = ownUserId && key === ownUserId;
        groups.set(key, {
          id: key,
          name: owner?.name || (isCurrentUser ? authenticatedUser.name : "Employee"),
          subtitle: owner?.email || (isCurrentUser ? authenticatedUser.email : "Expense claims"),
          expenses: [],
        });
      }
      groups.get(key).expenses.push(expense);
    }
    return Array.from(groups.values()).sort((left, right) =>
      left.name.localeCompare(right.name),
    );
  }

  function financeFilteredGroups() {
    const query = document.getElementById("finance-search-input")?.value
      .trim()
      .toLowerCase() || "";
    return financeEntityGroups().map(group => ({
      ...group,
      expenses: group.expenses.filter(expense => {
        const searchable = `${group.name} ${group.subtitle} ${expense.title || ""} ${expense.vendor || ""} ${expense.category || ""} ${expense.businessPurpose || ""}`.toLowerCase();
        return !query || searchable.includes(query);
      }),
    })).filter(group => group.expenses.length);
  }

  function financeStatusLabel(status) {
    const labels = {
      pending: "Pending",
      approved: "Approved",
      rejected: "Rejected",
      escalated: "Escalated",
      correction_requested: "Correction requested",
      changes_requested: "Changes requested",
      paid: "Paid",
      processed: "Processed",
      draft: "Draft",
    };
    return labels[status] || String(status || "Unknown");
  }

  function renderFinanceCharts(expenses) {
    const bars = document.getElementById("finance-category-bars");
    const barLegend = document.getElementById("finance-category-legend");
    const donut = document.getElementById("finance-spend-donut");
    const shareLegend = document.getElementById("finance-share-legend");
    const currencySelect = document.getElementById("finance-currency-selector");
    const currencies = currencyOptions(expenses);

    if (currencySelect) {
      const currentCurrency = currencies.includes(financeCurrency)
        ? financeCurrency
        : currencies[0] || "INR";
      financeCurrency = currentCurrency;
      currencySelect.innerHTML = currencies.length
        ? currencies.map(currency => `<option value="${escapeHtml(currency)}">${escapeHtml(currency)}</option>`).join("")
        : `<option value="INR">INR</option>`;
      currencySelect.value = financeCurrency;
    }

    const totals = new Map();
    for (const expense of expenses) {
      const currency = String(expense.currency || financeOrganization.currency).toUpperCase();
      if (currency !== financeCurrency) continue;
      const category = String(expense.category || "Other");
      totals.set(category, (totals.get(category) || 0) + Number(expense.amount || 0));
    }
    const entries = Array.from(totals.entries())
      .filter(([, amount]) => Number.isFinite(amount) && amount > 0)
      .sort((left, right) => right[1] - left[1]);
    const total = entries.reduce((sum, [, amount]) => sum + amount, 0);

    if (!entries.length) {
      bars.innerHTML = `<p class="finance-chart-empty">${financeError ? escapeHtml(financeError) : "No spending data for this currency yet."}</p>`;
      barLegend.replaceChildren();
      donut.style.background = "conic-gradient(#23413b 0deg 360deg)";
      donut.innerHTML = `<span>No data</span>`;
      shareLegend.innerHTML = `<span class="finance-chart-empty">No category data</span>`;
      return;
    }

    const peak = entries[0][1] || 1;
    bars.innerHTML = entries.slice(0, 5).map(([category, amount], index) => {
      const color = financeCategoryColors[index % financeCategoryColors.length];
      const width = Math.max(3, (amount / peak) * 100);
      return `<div class="finance-bar-row">
        <span>${escapeHtml(category)}</span>
        <span class="finance-bar-track"><span class="finance-bar-fill" style="--finance-category-color:${color};width:${width.toFixed(2)}%"></span></span>
        <strong class="finance-bar-amount">${formatAmount(amount, financeCurrency)}</strong>
      </div>`;
    }).join("");

    let angle = 0;
    const colorStops = entries.map(([category, amount], index) => {
      const start = angle;
      angle += (amount / total) * 360;
      return `${financeCategoryColors[index % financeCategoryColors.length]} ${start.toFixed(2)}deg ${angle.toFixed(2)}deg`;
    });
    donut.style.background = `conic-gradient(${colorStops.join(",")})`;
    donut.innerHTML = `<span>${escapeHtml(financeCurrency)}</span>`;
    donut.setAttribute("aria-label", `Spend share by category in ${financeCurrency}`);

    barLegend.innerHTML = entries.slice(0, 5).map(([category], index) =>
      `<span class="finance-legend-item"><i class="finance-legend-dot" style="--finance-category-color:${financeCategoryColors[index % financeCategoryColors.length]}"></i>${escapeHtml(category)}</span>`,
    ).join("");
    shareLegend.innerHTML = entries.slice(0, 5).map(([category, amount], index) => {
      const share = total ? Math.round((amount / total) * 100) : 0;
      return `<span class="finance-legend-item" title="${escapeHtml(category)}: ${formatAmount(amount, financeCurrency)}">
        <i class="finance-legend-dot" style="--finance-category-color:${financeCategoryColors[index % financeCategoryColors.length]}"></i>
        ${escapeHtml(category)} · ${share}%
      </span>`;
    }).join("");
    document.getElementById("finance-chart-caption").textContent =
      `Showing ${financeCurrency} totals${currencyOptions(expenses).length > 1 ? " · currencies are not converted" : ""}`;
  }

  function renderFinanceExpenseItem(expense) {
    const id = escapeHtml(expense._id);
    const status = String(expense.status || "pending");
    const canManage = canManageFinance() && status === "approved";
    const hasReceipt = Boolean(expense.receipt && expense.receipt.storageKey);
    const actions = [
      `<button class="finance-detail-button" type="button" data-action="details" data-id="${id}">Inspect</button>`,
      hasReceipt
        ? `<button class="finance-detail-button" type="button" data-action="receipt" data-id="${id}">Receipt</button>`
        : "",
      canManage
        ? `<button class="finance-action-button" type="button" data-finance-status="paid" data-id="${id}">Mark as paid</button>
           <button class="finance-action-button" type="button" data-finance-status="processed" data-id="${id}">Mark as processed</button>`
        : "",
    ].filter(Boolean).join("");

    return `<div class="finance-expense-item">
      <span class="finance-expense-title"><strong>${escapeHtml(expense.title || "Untitled expense")}</strong><small>${escapeHtml(expense.vendor || expense.businessPurpose || "No vendor")}</small></span>
      <span>${escapeHtml(formatDate(expense.expenseDate || expense.createdAt))}</span>
      <span>${escapeHtml(expense.category || "Other")}</span>
      <span>${formatAmount(expense.amount, expense.currency)}</span>
      <span class="finance-expense-actions">
        <span class="finance-status-pill is-${escapeHtml(status)}">${escapeHtml(financeStatusLabel(status))}</span>
        ${actions}
      </span>
    </div>`;
  }

  function renderFinanceDashboard() {
    const body = document.getElementById("finance-ledger-body");
    if (!body) return;
    if (financeLoading) return;
    if (financeError) {
      body.innerHTML = `<tr><td colspan="8" class="finance-error-state">${escapeHtml(financeError)}</td></tr>`;
      document.getElementById("finance-ledger-summary").textContent = "Could not load expenses";
      renderFinanceCharts([]);
      return;
    }

    const expenses = financeSourceExpenses();
    renderFinanceCharts(expenses);
    const groups = financeFilteredGroups();
    const currencyCount = currencyOptions(expenses).length;
    document.getElementById("finance-data-note").hidden = false;
    document.getElementById("finance-ledger-summary").textContent =
      `${expenses.length} expense${expenses.length === 1 ? "" : "s"} · ${groups.length} employee${groups.length === 1 ? "" : "s"}`;
    if (!groups.length) {
      body.innerHTML = `<tr><td colspan="8" class="finance-empty-state">${expenses.length ? "No expenses match your search." : "No expenses have been submitted yet."}</td></tr>`;
      return;
    }

    body.innerHTML = groups.map(group => {
      const pending = group.expenses.filter(expense => ["pending", "escalated", "correction_requested", "changes_requested"].includes(expense.status));
      const approved = group.expenses.filter(expense => expense.status === "approved");
      const paidOrProcessed = group.expenses.filter(expense => ["paid", "processed"].includes(expense.status));
      const dueAmount = approved
        .filter(expense => String(expense.currency || financeOrganization.currency).toUpperCase() === financeCurrency)
        .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
      const coverageStatus = pending.length
        ? "In review"
        : approved.length
          ? "Approved"
          : "No activity";
      const coverageClass = pending.length ? "" : approved.length ? "is-active" : "";
      const isExpanded = expandedFinanceEntities.has(group.id);
      const nested = isExpanded
        ? `<tr class="finance-expense-detail-row"><td colspan="8"><div class="finance-expense-list">${group.expenses.map(renderFinanceExpenseItem).join("")}</div></td></tr>`
        : "";
      return `<tr class="finance-entity-row">
          <td class="finance-entity-cell">
            <button class="finance-entity-toggle" type="button" data-finance-toggle="${escapeHtml(group.id)}" aria-expanded="${isExpanded}">
              <span class="finance-entity-chevron" aria-hidden="true">›</span>
              <span class="finance-entity-name"><strong>${escapeHtml(group.name)}</strong><small>${escapeHtml(group.subtitle || `${group.expenses.length} expense claims`)}</small></span>
            </button>
          </td>
          <td><span class="finance-metric"><strong>—</strong><small>No budget configured</small></span></td>
          <td><span class="finance-coverage-pill ${coverageClass}">${coverageStatus}</span><small class="finance-cell-note">Budget coverage not tracked</small></td>
          <td><span class="finance-metric"><strong>${formatAmount(dueAmount, financeCurrency)}</strong><small>${approved.length} approved expense${approved.length === 1 ? "" : "s"}</small></span></td>
          <td><span class="finance-metric"><strong>—</strong><small>Not tracked</small></span></td>
          <td><span class="finance-count-pill is-amber" title="Pending or awaiting review">${pending.length}</span></td>
          <td><span class="finance-count-pill" title="Approved and awaiting payment or processing">${approved.length}</span></td>
          <td><span class="finance-count-pill is-cyan" title="Paid or processed">${paidOrProcessed.length}</span></td>
        </tr>${nested}`;
    }).join("");
  }

  async function loadFinanceDashboard() {
    financeLoading = true;
    financeError = "";
    renderFinanceDashboard();
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/expenses/finance/dashboard`, {
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Request failed (${res.status})`);
      }
      financeExpenses = Array.isArray(data.expenses) ? data.expenses : [];
      setFinanceOrganization(data.organization);
      financeLoading = false;
      renderFinanceDashboard();
    } catch (error) {
      financeLoading = false;
      financeError = `Could not load finance dashboard: ${error.message}`;
      renderFinanceDashboard();
    }
  }

  async function loadDashboardExpenses() {
    if (canManageFinance()) {
      await loadFinanceDashboard();
      return;
    }
    financeLoading = true;
    financeError = "";
    renderFinanceDashboard();
    setFinanceOrganization(null);
    await fetchMyExpenses();
  }

  async function updateFinanceExpenseStatus(expenseId, status) {
    if (!canManageFinance() || !["paid", "processed"].includes(status)) {
      showToast("Only Finance or Admin can update an approved expense.");
      return;
    }
    try {
      const res = await fetch(
        `${getApiBaseUrl()}/api/v1/expenses/${encodeURIComponent(expenseId)}/mark-${status}`,
        { method: "POST", credentials: "include" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
      financeExpenses = financeExpenses.map(expense =>
        String(expense._id) === String(expenseId) ? data.expense : expense,
      );
      financeError = "";
      showToast(`Expense marked as ${status}.`);
      renderFinanceDashboard();
    } catch (error) {
      showToast(`Could not update expense: ${error.message}`);
    }
  }

  function exportFinanceLedger() {
    const rows = [["Employee", "Email", "Expense", "Vendor", "Category", "Date", "Amount", "Currency", "Status"]];
    for (const group of financeFilteredGroups()) {
      for (const expense of group.expenses) {
        rows.push([
          group.name,
          group.subtitle,
          expense.title || "",
          expense.vendor || "",
          expense.category || "",
          formatDate(expense.expenseDate || expense.createdAt),
          expense.amount ?? "",
          expense.currency || financeOrganization.currency,
          financeStatusLabel(expense.status),
        ]);
      }
    }
    const csvCell = value => {
      let text = String(value ?? "");
      if (/^[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const blob = new Blob([rows.map(row => row.map(csvCell).join(",")).join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "expense-ledger.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function loadCurrentUser() {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/auth/me`, {
        credentials: "include",
      });
      if (!res.ok) return null;
      const data = await res.json();
      const user = data.user || data;
      if (user && user.role) {
        authenticatedUser = user;
        roleSelect.value = user.role;
        roleSelect.disabled = true;
        roleSelect.hidden = true;
        document.querySelector(".role-preview-label").hidden = true;
        setRole(user.role);
        void refreshNotificationUnreadCount();
      }
      if (user && user.name) {
        document.getElementById("sidebar-user-name").textContent = user.name;
        const firstName = user.name.split(" ")[0];
        const greeting = document.getElementById("greeting");
        greeting.replaceChildren();
        const greetingName = document.createElement("span");
        greetingName.textContent = `Good morning, ${firstName} `;
        const greetingWave = document.createElement("span");
        greetingWave.className = "wave";
        greetingWave.setAttribute("aria-hidden", "true");
        greetingWave.textContent = "✦";
        greeting.append(greetingName, greetingWave);
        const initials = user.name
          .split(" ")
          .filter(Boolean)
          .slice(0, 2)
          .map(p => p[0].toUpperCase())
          .join("");
        if (initials) {
          document.getElementById("sidebar-avatar").textContent = initials;
          document.getElementById("topbar-avatar").textContent = initials;
          document.getElementById("finance-avatar").textContent = initials;
        }
      }
      return user || null;
    } catch {
      return null;
    }
  }

  async function fetchMyExpenses() {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/expenses/my`, {
        credentials: "include",
      });
      if (!res.ok) {
        throw new Error(`Request failed (${res.status})`);
      }
      const data = await res.json();
      allExpenses = Array.isArray(data.expenses) ? data.expenses : [];
      updateStats(allExpenses);
      renderTables();
      financeLoading = false;
      financeError = "";
      renderFinanceDashboard();
    } catch (err) {
      const msg = `Could not load expenses: ${err.message}`;
      allExpenses = [];
      financeLoading = false;
      financeError = msg;
      const overviewBody = document.getElementById("overview-expenses-tbody");
      const myBody = document.getElementById("my-expenses-tbody");
      if (overviewBody) overviewBody.innerHTML = `<tr><td colspan="6">${escapeHtml(msg)}</td></tr>`;
      if (myBody) myBody.innerHTML = `<tr><td colspan="6">${escapeHtml(msg)}</td></tr>`;
      renderFinanceDashboard();
    }
  }

  function getCurrentUserId() {
    return authenticatedUser && (authenticatedUser.id || authenticatedUser._id);
  }

  function expenseNumber(expense) {
    const date = new Date(expense.expenseDate || expense.createdAt || Date.now());
    const year = Number.isNaN(date.getTime()) ? new Date().getFullYear() : date.getFullYear();
    const suffix = String(expense._id || "").replace(/[^a-z0-9]/gi, "").slice(-5).toUpperCase();
    return `EXP-${year}-${suffix || "00000"}`;
  }

  function formatTimestamp(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "—"
      : date.toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
  }

  function formatApprovalDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "—"
      : date.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        });
  }

  function approvalActionButtons(expense, exceedsLimit, isSelf, inspector = false) {
    const id = escapeHtml(expense._id);
    const inspect = inspector ? "" : `<button class="approval-icon-button" type="button" data-approval-action="inspect" data-id="${id}" aria-label="Inspect expense and receipt" title="Inspect details and receipt"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.3-6 9.5-6 9.5 6 9.5 6-3.3 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.7"/></svg></button>`;
    if (isSelf) {
      return `<div class="${inspector ? "approval-inspector-actions-inner" : "approval-row-actions"}">${inspect}<span class="approval-self-note">Your own claim — you cannot act as approver.</span></div>`;
    }

    const actions = [];
    if (!exceedsLimit) {
      actions.push(`<button class="approval-decision-button approve" type="button" data-approval-action="approve" data-id="${id}"><span aria-hidden="true">✓</span>Approve</button>`);
    } else if (activeRole === "manager") {
      actions.push(`<button class="approval-decision-button escalate" type="button" data-approval-action="escalate" data-id="${id}"><span aria-hidden="true">↗</span>Escalate</button>`);
    }
    actions.push(`<button class="approval-decision-button reject" type="button" data-approval-action="reject" data-id="${id}"><span aria-hidden="true">×</span>Reject</button>`);
    if (inspector && activeRole === "manager") {
      actions.push(`<button class="approval-decision-button correction" type="button" data-approval-action="correction" data-id="${id}">Request correction</button>`);
      if (!exceedsLimit) {
        actions.push(`<button class="approval-decision-button escalate" type="button" data-approval-action="escalate" data-id="${id}"><span aria-hidden="true">↗</span>Escalate</button>`);
      }
    }
    return `<div class="${inspector ? "approval-inspector-actions-inner" : "approval-row-actions"}">${inspect}${actions.join("")}</div>`;
  }

  function approvalRequiresEscalation(expense) {
    if (activeRole !== "manager") return false;
    const amount = Number(expense.amount);
    const currency = String(expense.currency || "INR").toUpperCase();
    return approvalLimit === null ||
      !Number.isFinite(approvalLimit) ||
      !Number.isFinite(amount) ||
      currency !== approvalLimitCurrency ||
      amount > approvalLimit;
  }

  function approvalLimitMessage(expense) {
    if (approvalLimit === null || !Number.isFinite(approvalLimit)) {
      return "Approval limit unavailable — escalate required";
    }
    if (!Number.isFinite(Number(expense.amount))) return "Invalid amount — escalate required";
    if (String(expense.currency || "INR").toUpperCase() !== approvalLimitCurrency) {
      return `Currency mismatch — escalate required (${approvalLimitCurrency} limit)`;
    }
    return `Exceeds ${formatAmount(approvalLimit, approvalLimitCurrency)} limit — Escalate required`;
  }

  function renderApprovalQueue() {
    const body = document.getElementById("approval-queue-body");
    const limitLabel = document.getElementById("manager-approval-limit");
    const historyLimitLabel = document.getElementById("manager-history-limit");
    if (activeRole === "manager" && approvalLimit !== null) {
      limitLabel.textContent = formatAmount(approvalLimit, approvalLimitCurrency);
    } else if (activeRole === "manager") {
      limitLabel.textContent = "Limit unavailable";
    } else {
      limitLabel.textContent = "Elevated approver";
    }
    if (historyLimitLabel) historyLimitLabel.textContent = limitLabel.textContent;

    document.getElementById("approval-count-badge").textContent = String(approvalExpenses.length);
    if (!approvalExpenses.length) {
      body.innerHTML = `<tr><td colspan="8">No expenses are currently assigned for your review.</td></tr>`;
      return;
    }

    body.innerHTML = approvalExpenses.map(expense => {
      const employee = expense.employeeId && typeof expense.employeeId === "object"
        ? expense.employeeId
        : {};
      const employeeId = employee._id || expense.employeeId;
      const isSelf = Boolean(getCurrentUserId() && String(employeeId) === String(getCurrentUserId()));
      const expenseCurrency = String(expense.currency || "INR").toUpperCase();
      const exceedsLimit = approvalRequiresEscalation(expense);
      const limitNotice = exceedsLimit
        ? `<small class="approval-exceeds-limit">${escapeHtml(approvalLimitMessage(expense))}</small>`
        : "";
      return `<tr>
        <td><strong>${escapeHtml(expenseNumber(expense))}</strong></td>
        <td><span class="approval-employee"><strong>${escapeHtml(employee.name || "Employee")}</strong><small>${escapeHtml(employee.email || "")}</small></span></td>
        <td>${escapeHtml(formatApprovalDate(expense.expenseDate || expense.createdAt))}</td>
        <td>${escapeHtml(expense.vendor || "—")}</td>
        <td>${escapeHtml(expense.category || "—")}</td>
        <td><span class="approval-amount">${formatAmount(expense.amount, expenseCurrency)}</span>${limitNotice}</td>
        <td>${formatApprovalStatus(expense.status)}</td>
        <td>${approvalActionButtons(expense, exceedsLimit, isSelf)}</td>
      </tr>`;
    }).join("");
  }

  async function loadApprovalQueue() {
    const body = document.getElementById("approval-queue-body");
    const limitLabel = document.getElementById("manager-approval-limit");
    if (!body) return;
    if (!authenticatedUser || !["manager", "finance", "admin"].includes(activeRole)) {
      approvalExpenses = [];
      document.getElementById("approval-count-badge").textContent = "0";
      body.innerHTML = `<tr><td colspan="8">Sign in with an approver account to view assigned expenses.</td></tr>`;
      limitLabel.textContent = activeRole === "manager"
        ? "Sign in to view your limit"
        : "Approver sign-in required";
      return;
    }
    body.innerHTML = `<tr><td colspan="8">Loading assigned expenses…</td></tr>`;
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/expenses/approvals`, {
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Could not load approvals (${res.status})`);
      }
      approvalExpenses = Array.isArray(data.expenses) ? data.expenses : [];
      approvalLimit = data.approvalLimit === null || data.approvalLimit === undefined
        ? null
        : Number(data.approvalLimit);
      approvalLimitCurrency = String(data.approvalLimitCurrency || "INR").toUpperCase();
      renderApprovalQueue();
    } catch (error) {
      limitLabel.textContent = activeRole === "manager" ? "Limit unavailable" : "Elevated approver";
      const historyLimitLabel = document.getElementById("manager-history-limit");
      if (historyLimitLabel) historyLimitLabel.textContent = limitLabel.textContent;
      approvalExpenses = [];
      body.innerHTML = `<tr><td colspan="8">${escapeHtml(error.message)}</td></tr>`;
      showToast(error.message);
    }
  }

  function decisionLabel(action) {
    const labels = {
      pending: "Submitted",
      approved: "Approved",
      rejected: "Rejected",
      correction_requested: "Correction requested",
      changes_requested: "Correction requested",
      escalated: "Escalated",
    };
    return labels[action] || String(action || "Decision").replace(/_/g, " ");
  }

  async function loadApprovalHistory() {
    const body = document.getElementById("approval-history-body");
    if (!body) return;
    if (!authenticatedUser || !["manager", "finance", "admin"].includes(activeRole)) {
      body.innerHTML = `<tr><td colspan="6">Sign in with an approver account to view approval history.</td></tr>`;
      return;
    }
    if (activeRole === "manager" && approvalLimit === null) {
      await loadApprovalQueue();
    }
    body.innerHTML = `<tr><td colspan="6">Loading your history…</td></tr>`;
    const action = document.getElementById("approval-history-filter").value;
    const query = action === "all" ? "" : `?action=${encodeURIComponent(action)}`;
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/expenses/approvals/history${query}`, {
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Could not load approval history (${res.status})`);
      }
      const history = Array.isArray(data.history) ? data.history : [];
      body.innerHTML = history.length
        ? history.map(entry => {
            const expense = entry.expenseId && typeof entry.expenseId === "object"
              ? entry.expenseId
              : {};
            const employee = expense.employeeId && typeof expense.employeeId === "object"
              ? expense.employeeId
              : {};
            return `<tr>
              <td><strong>${escapeHtml(expenseNumber(expense))}</strong></td>
              <td><span class="approval-employee"><strong>${escapeHtml(employee.name || "Employee")}</strong><small>${escapeHtml(employee.email || "")}</small></span></td>
              <td>${escapeHtml(expense.vendor || "—")}</td>
              <td>${escapeHtml(decisionLabel(entry.action))}</td>
              <td><span class="approval-history-note" title="${escapeHtml(entry.comments || "")}">${escapeHtml(entry.comments || "—")}</span></td>
              <td>${escapeHtml(formatTimestamp(entry.createdAt))}</td>
            </tr>`;
          }).join("")
        : `<tr><td colspan="6">No decisions found for this filter.</td></tr>`;
    } catch (error) {
      body.innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`;
      showToast(error.message);
    }
  }

  function clearApprovalReceipt() {
    if (approvalReceiptUrl) {
      URL.revokeObjectURL(approvalReceiptUrl);
      approvalReceiptUrl = null;
    }
    const image = document.getElementById("approval-receipt-image");
    const pdf = document.getElementById("approval-receipt-pdf");
    const openLink = document.getElementById("approval-open-receipt");
    image.removeAttribute("src");
    pdf.removeAttribute("src");
    image.style.transform = "scale(1)";
    pdf.style.transform = "scale(1)";
    openLink.removeAttribute("href");
    image.hidden = true;
    pdf.hidden = true;
    openLink.hidden = true;
    document.getElementById("approval-no-receipt").hidden = false;
    document.getElementById("approval-no-receipt").textContent = "No receipt attached.";
  }

  function closeApprovalInspector() {
    approvalInspectorModal.hidden = true;
    clearApprovalReceipt();
    document.getElementById("approval-inspector-actions").replaceChildren();
  }

  async function openApprovalInspector(expenseId) {
    clearApprovalReceipt();
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/expenses/${encodeURIComponent(expenseId)}`, {
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Failed to load expense (${res.status})`);
      const expense = data.expense || {};
      const employee = data.employee || {};
      const history = Array.isArray(data.history) ? data.history : [];
      const employeeId = employee._id || expense.employeeId;
      const isSelf = Boolean(getCurrentUserId() && String(employeeId) === String(getCurrentUserId()));
      const exceedsLimit = approvalRequiresEscalation(expense);
      const limitDetails = activeRole === "manager"
        ? `<div><dt>Approval limit</dt><dd>${approvalLimit === null ? "Unavailable" : formatAmount(approvalLimit, approvalLimitCurrency)}</dd></div><div class="approval-info-description"><dt>Authority check</dt><dd class="${exceedsLimit ? "approval-limit-exceeded" : "approval-limit-within"}">${exceedsLimit ? escapeHtml(approvalLimitMessage(expense)) : "Within your approval limit"}</dd></div>`
        : `<div><dt>Approval authority</dt><dd>Elevated approver</dd></div>`;
      document.getElementById("approval-inspector-title").textContent = expenseNumber(expense);
      document.getElementById("approval-inspector-subtitle").textContent =
        `${decisionLabel(expense.status)} · ${formatAmount(expense.amount, expense.currency)}`;
      document.getElementById("approval-inspector-info").innerHTML = `
        <dl class="approval-info-grid">
          <div><dt>Requested by</dt><dd>${escapeHtml(employee.name || "Employee")}<br>${escapeHtml(employee.email || "")}</dd></div>
          <div><dt>Vendor</dt><dd>${escapeHtml(expense.vendor || "—")}</dd></div>
          <div><dt>Category</dt><dd>${escapeHtml(expense.category || "—")}</dd></div>
          <div><dt>Expense date</dt><dd>${escapeHtml(formatDate(expense.expenseDate || expense.createdAt))}</dd></div>
          <div><dt>Amount</dt><dd>${formatAmount(expense.amount, expense.currency)}</dd></div>
          ${limitDetails}
          <div><dt>Expense type</dt><dd>${escapeHtml(expense.expenseType || "Reimbursable")}</dd></div>
          <div><dt>Reference</dt><dd>${escapeHtml(expense.reference || "—")}</dd></div>
          <div><dt>Project / quote</dt><dd>${escapeHtml(expense.projectId || "—")} / ${escapeHtml(expense.quoteId || "—")}</dd></div>
          <div><dt>Status</dt><dd>${formatStatusBadge(expense.status)}</dd></div>
          <div class="approval-info-description"><dt>Business purpose</dt><dd>${escapeHtml(expense.businessPurpose || "—")}</dd></div>
          <div class="approval-info-description"><dt>Description</dt><dd>${escapeHtml(expense.description || "—")}</dd></div>
          <div class="approval-info-description"><dt>Receipt file</dt><dd>${escapeHtml(expense.receipt && expense.receipt.originalName || "No receipt attached")}</dd></div>
        </dl>`;
      document.getElementById("approval-inspector-actions").innerHTML =
        approvalActionButtons(expense, exceedsLimit, isSelf, true);
      document.getElementById("approval-inspector-timeline").innerHTML = history.length
        ? history.map(item => {
            const actor = item.actorId && typeof item.actorId === "object" ? item.actorId : {};
            return `<li><strong>${escapeHtml(decisionLabel(item.action))} by ${escapeHtml(actor.name || "Account user")}</strong><span>${escapeHtml(item.comments || "No note provided.")}</span><small>${escapeHtml(formatTimestamp(item.createdAt))}</small></li>`;
          }).join("")
        : "<li>No approval history has been recorded yet.</li>";
      approvalInspectorModal.hidden = false;

      if (expense.receipt && expense.receipt.storageKey) {
        const receiptRes = await fetch(`${getApiBaseUrl()}/api/v1/expenses/${encodeURIComponent(expenseId)}/receipt`, {
          credentials: "include",
        });
        if (!receiptRes.ok) {
          const errorData = await receiptRes.json().catch(() => ({}));
          throw new Error(errorData.message || `Failed to load receipt (${receiptRes.status})`);
        }
        const blob = await receiptRes.blob();
        approvalReceiptUrl = URL.createObjectURL(blob);
        const contentType = (receiptRes.headers.get("content-type") || blob.type || "").toLowerCase();
        const noReceipt = document.getElementById("approval-no-receipt");
        noReceipt.hidden = true;
        const image = document.getElementById("approval-receipt-image");
        const pdf = document.getElementById("approval-receipt-pdf");
        const openLink = document.getElementById("approval-open-receipt");
        openLink.href = approvalReceiptUrl;
        openLink.hidden = false;
        if (contentType.indexOf("image/") === 0) {
          image.src = approvalReceiptUrl;
          image.hidden = false;
        } else if (contentType.indexOf("application/pdf") === 0) {
          pdf.src = approvalReceiptUrl;
          pdf.hidden = false;
        } else {
          noReceipt.hidden = false;
          noReceipt.textContent = "This receipt format cannot be previewed.";
        }
      }
    } catch (error) {
      showToast(error.message);
    }
  }

  function closeApprovalAction() {
    approvalActionModal.hidden = true;
    activeApprovalAction = null;
  }

  function openApprovalAction(action, expenseId) {
    if (action === "approve") {
      submitApprovalAction(action, expenseId, "");
      return;
    }
    const settings = {
      reject: {
        title: "Reject expense",
        description: "Provide a clear reason. The employee will see this explanation.",
        label: "Rejection reason",
        required: true,
        submit: "Reject expense",
      },
      correction: {
        title: "Request a correction",
        description: "Explain what the employee must update before resubmitting.",
        label: "Correction note",
        required: true,
        submit: "Request correction",
      },
      escalate: {
        title: "Escalate for higher approval",
        description: "This expense will leave your queue and be routed to an elevated approver.",
        label: "Escalation note (optional)",
        required: false,
        submit: "Escalate expense",
      },
    };
    const setting = settings[action];
    if (!setting) return;
    activeApprovalAction = { action, expenseId };
    document.getElementById("approval-action-title").textContent = setting.title;
    document.getElementById("approval-action-description").textContent = setting.description;
    document.getElementById("approval-action-note-label").textContent = setting.label;
    document.getElementById("approval-action-note").value = "";
    document.getElementById("approval-action-note").required = setting.required;
    document.getElementById("approval-action-note").placeholder = setting.required
      ? "Enter a note (required)"
      : "Add context for the next approver";
    document.getElementById("approval-action-submit").textContent = setting.submit;
    document.getElementById("approval-action-error").hidden = true;
    approvalActionModal.hidden = false;
    document.getElementById("approval-action-note").focus();
  }

  async function submitApprovalAction(action, expenseId, note) {
    const route = {
      approve: "approve",
      reject: "reject",
      correction: "request-correction",
      escalate: "escalate",
    }[action];
    if (!route) return;
    const body = action === "reject"
      ? { reason: note }
      : action === "correction" || action === "escalate"
        ? { note }
        : {};
    const submitButton = document.getElementById("approval-action-submit");
    submitButton.disabled = true;
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/expenses/${encodeURIComponent(expenseId)}/${route}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = Array.isArray(data.message) ? data.message.join(", ") : data.message;
        throw new Error(message || `Could not update expense (${res.status})`);
      }
      closeApprovalAction();
      closeApprovalInspector();
      showToast({
        approve: "Expense approved.",
        reject: "Expense rejected.",
        correction: "Correction requested. The employee can now revise and resubmit.",
        escalate: "Expense escalated to a higher approver.",
      }[action]);
      await Promise.all([loadApprovalQueue(), loadApprovalHistory()]);
    } catch (error) {
      if (approvalActionModal.hidden) {
        showToast(error.message);
      } else {
        const errorElement = document.getElementById("approval-action-error");
        errorElement.textContent = error.message;
        errorElement.hidden = false;
      }
    } finally {
      submitButton.disabled = false;
    }
  }

  function setExpenseFormError(message) {
    const error = document.getElementById("expense-form-error");
    error.textContent = message || "";
    error.hidden = !message;
  }

  function setExpenseStatus(status) {
    document.getElementById("expense-status-label").textContent = status;
  }

  function markExpenseFormDirty() {
    if (modal.hidden) return;
    expenseFormDirty = true;
    setExpenseStatus("Editing");
  }

  function setExpenseFormDisabled(disabled) {
    expenseForm.querySelectorAll("input, select, textarea, button").forEach(control => {
      if (control.matches("[data-close-expense]")) return;
      control.disabled = disabled;
    });
  }

  function setReceiptControlsEnabled(enabled) {
    ["receipt-replace-button", "receipt-zoom-out", "receipt-zoom-in", "receipt-remove-button"]
      .forEach(id => { document.getElementById(id).disabled = !enabled; });
  }

  function clearExpenseReceiptPreview() {
    if (expenseReceiptUrl) {
      URL.revokeObjectURL(expenseReceiptUrl);
      expenseReceiptUrl = null;
    }
    const image = document.getElementById("expense-receipt-image");
    const pdf = document.getElementById("expense-receipt-pdf");
    const stage = document.getElementById("receipt-preview-stage");
    image.removeAttribute("src");
    pdf.removeAttribute("src");
    image.hidden = true;
    pdf.hidden = true;
    stage.hidden = true;
    document.getElementById("receipt-preview-empty").hidden = false;
    document.getElementById("expense-file-message").textContent =
      "Receipt preview appears here after you add a file.";
    setReceiptControlsEnabled(false);
    expenseReceiptZoom = 1;
  }

  function showExpenseReceipt(blob, mimeType, fileName) {
    clearExpenseReceiptPreview();
    expenseReceiptUrl = URL.createObjectURL(blob);
    const image = document.getElementById("expense-receipt-image");
    const pdf = document.getElementById("expense-receipt-pdf");
    if (mimeType.startsWith("image/")) {
      image.src = expenseReceiptUrl;
      image.hidden = false;
    } else if (mimeType === "application/pdf") {
      pdf.src = expenseReceiptUrl;
      pdf.hidden = false;
    } else {
      clearExpenseReceiptPreview();
      throw new Error("This receipt format cannot be previewed.");
    }
    document.getElementById("receipt-preview-stage").hidden = false;
    document.getElementById("receipt-preview-empty").hidden = true;
    document.getElementById("expense-file-message").textContent = fileName || "Receipt attached.";
    setReceiptControlsEnabled(true);
  }

  function updateReceiptZoom() {
    const scale = expenseReceiptZoom;
    const image = document.getElementById("expense-receipt-image");
    const pdf = document.getElementById("expense-receipt-pdf");
    if (!image.hidden) image.style.transform = `scale(${scale})`;
    if (!pdf.hidden) pdf.style.transform = `scale(${scale})`;
  }

  async function loadExistingExpenseReceipt(expense, generation) {
    if (!expense.receipt || !expense.receipt.storageKey) return;
    try {
      const res = await fetch(
        `${getApiBaseUrl()}/api/v1/expenses/${encodeURIComponent(expense._id)}/receipt`,
        { credentials: "include" },
      );
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || `Could not load receipt (${res.status})`);
      }
      const blob = await res.blob();
      if (
        generation !== expenseModalGeneration ||
        modal.hidden ||
        selectedReceiptFile ||
        receiptMarkedForRemoval
      ) return;
      const mimeType = (res.headers.get("content-type") || blob.type || "").toLowerCase();
      showExpenseReceipt(blob, mimeType, expense.receipt.originalName);
    } catch (error) {
      if (generation === expenseModalGeneration) {
        document.getElementById("expense-file-message").textContent = error.message;
      }
    }
  }

  async function loadExpenseLookups() {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/expenses/lookups`, {
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Could not load expense options (${res.status})`);
      expenseLookups = {
        categories: Array.isArray(data.categories) ? data.categories : ["Travel", "Food", "Business"],
        suppliers: Array.isArray(data.suppliers) ? data.suppliers : [],
        quotes: Array.isArray(data.quotes) ? data.quotes : [],
        projects: Array.isArray(data.projects) ? data.projects : [],
      };

      const category = document.getElementById("expense-category");
      const selectedCategory = category.value;
      category.innerHTML = `<option value="">Select a category</option>${expenseLookups.categories
        .map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`)
        .join("")}`;
      if (selectedCategory) category.value = selectedCategory;

      document.getElementById("supplier-options").innerHTML = expenseLookups.suppliers
        .map(item => `<option value="${escapeHtml(item.name)}"></option>`)
        .join("");
      document.getElementById("quote-options").innerHTML = expenseLookups.quotes
        .map(value => `<option value="${escapeHtml(value)}"></option>`)
        .join("");
      document.getElementById("project-options").innerHTML = expenseLookups.projects
        .map(value => `<option value="${escapeHtml(value)}"></option>`)
        .join("");
    } catch (error) {
      showToast(error.message);
    }
  }

  function renderCustomFieldValue(row, value = "") {
    const type = row.querySelector("[data-custom-type]").value;
    const holder = row.querySelector("[data-custom-value]");
    const optionsWrap = row.querySelector("[data-custom-options-wrap]");
    const optionsInput = row.querySelector("[data-custom-options]");
    optionsWrap.hidden = type !== "dropdown";
    holder.replaceChildren();

    if (type === "dropdown") {
      const select = document.createElement("select");
      select.dataset.customValueInput = "true";
      select.setAttribute("aria-label", "Custom field value");
      const options = optionsInput.value.split(",").map(option => option.trim()).filter(Boolean);
      select.add(new Option("Select a value", ""));
      options.forEach(option => select.add(new Option(option, option)));
      select.value = options.includes(value) ? value : "";
      holder.appendChild(select);
      return;
    }

    const input = document.createElement("input");
    input.dataset.customValueInput = "true";
    input.type = ["number", "date"].includes(type) ? type : "text";
    if (type === "number") input.step = "any";
    if (type === "text") input.maxLength = 1000;
    input.value = value;
    input.setAttribute("aria-label", "Custom field value");
    holder.appendChild(input);
  }

  function addCustomFieldRow(initial = {}) {
    const row = document.createElement("div");
    row.className = "expense-custom-field-row";
    row.innerHTML = `
      <label>Field name<input type="text" data-custom-key maxlength="80" placeholder="e.g. Cost center"></label>
      <label>Type<select data-custom-type><option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="dropdown">Dropdown</option></select></label>
      <label>Value<span data-custom-value></span></label>
      <label data-custom-options-wrap hidden>Options<input type="text" data-custom-options placeholder="Option A, Option B"></label>
      <button class="expense-custom-remove" type="button" aria-label="Remove custom field">×</button>`;
    const keyInput = row.querySelector("[data-custom-key]");
    const typeSelect = row.querySelector("[data-custom-type]");
    const optionsInput = row.querySelector("[data-custom-options]");
    keyInput.value = initial.key || "";
    typeSelect.value = initial.type || "text";
    optionsInput.value = Array.isArray(initial.options) ? initial.options.join(", ") : "";
    renderCustomFieldValue(row, initial.value === undefined ? "" : String(initial.value));
    typeSelect.addEventListener("change", () => {
      renderCustomFieldValue(row);
      markExpenseFormDirty();
    });
    optionsInput.addEventListener("input", () => {
      const currentValue = row.querySelector("[data-custom-value-input]").value;
      renderCustomFieldValue(row, currentValue);
      markExpenseFormDirty();
    });
    row.addEventListener("input", markExpenseFormDirty);
    row.querySelector("[data-custom-type]").addEventListener("change", markExpenseFormDirty);
    row.querySelector(".expense-custom-remove").addEventListener("click", () => {
      row.remove();
      markExpenseFormDirty();
    });
    document.getElementById("expense-custom-fields-list").appendChild(row);
  }

  function collectCustomFields() {
    return Array.from(document.querySelectorAll(".expense-custom-field-row")).map(row => {
      const key = row.querySelector("[data-custom-key]").value.trim();
      const type = row.querySelector("[data-custom-type]").value;
      const value = row.querySelector("[data-custom-value-input]").value;
      const options = row.querySelector("[data-custom-options]").value
        .split(",")
        .map(option => option.trim())
        .filter(Boolean);
      if (!key) throw new Error("Enter a name for each custom field.");
      if (type === "dropdown" && !options.length) {
        throw new Error(`Add at least one option for "${key}".`);
      }
      return { key, type, value, ...(type === "dropdown" ? { options } : {}) };
    });
  }

  function openExpenseModal(existingExpense = null) {
    expenseModalGeneration += 1;
    const generation = expenseModalGeneration;
    setExpenseFormDisabled(false);
    expenseForm.reset();
    document.getElementById("expense-custom-fields-list").replaceChildren();
    clearExpenseReceiptPreview();
    selectedReceiptFile = null;
    receiptMarkedForRemoval = false;
    activeExpenseReceipt = existingExpense && existingExpense.receipt;
    expenseFormDirty = false;
    setExpenseFormError("");
    setExpenseStatus("Editing");
    document.getElementById("expense-correction-banner").hidden = true;
    document.getElementById("expense-edit-id").value = "";
    document.getElementById("expense-supplier-id").value = "";

    if (existingExpense) {
      document.getElementById("expense-edit-id").value = existingExpense._id;
      document.getElementById("modal-title").textContent = "Edit expense";
      document.getElementById("expense-title").value = existingExpense.title || "";
      document.getElementById("expense-type").value = existingExpense.expenseType || "reimbursable";
      document.getElementById("expense-reference").value = existingExpense.reference || "";
      document.getElementById("expense-vendor").value = existingExpense.vendor || "";
      document.getElementById("expense-supplier-id").value = existingExpense.supplierId || "";
      document.getElementById("expense-purpose").value = existingExpense.businessPurpose || "";
      document.getElementById("expense-category").value = existingExpense.category || "";
      document.getElementById("expense-quote").value = existingExpense.quoteId || "";
      document.getElementById("expense-project").value = existingExpense.projectId || "";
      document.getElementById("expense-amount").value = existingExpense.amount ?? "";
      document.getElementById("expense-currency").value = existingExpense.currency || "INR";
      document.getElementById("expense-description").value = existingExpense.description || "";
      document.getElementById("submit-expense-label").textContent =
        ["correction_requested", "changes_requested"].includes(existingExpense.status)
          ? "Resubmit Expense"
          : "Submit Expense";
      if (existingExpense.expenseDate) {
        const date = new Date(existingExpense.expenseDate);
        if (!Number.isNaN(date.getTime())) {
          document.getElementById("expense-date").value = date.toISOString().slice(0, 10);
        }
      }
      if (Array.isArray(existingExpense.customFields)) {
        existingExpense.customFields.forEach(field => addCustomFieldRow(field));
      }
      const correctionNote = existingExpense.correctionNote || existingExpense.managerComments;
      if (["correction_requested", "changes_requested"].includes(existingExpense.status) && correctionNote) {
        document.getElementById("expense-correction-note").textContent = correctionNote;
        document.getElementById("expense-correction-banner").hidden = false;
      }
      if (existingExpense.receipt && existingExpense.receipt.storageKey) {
        loadExistingExpenseReceipt(existingExpense, generation);
      }
    } else {
      document.getElementById("modal-title").textContent = "Create expense";
      document.getElementById("expense-type").value = "reimbursable";
      document.getElementById("expense-category").value = "";
      document.getElementById("expense-currency").value = "INR";
      document.getElementById("expense-date").value = new Date().toISOString().slice(0, 10);
      document.getElementById("submit-expense-label").textContent = "Submit Expense";
    }

    modal.hidden = false;
    loadExpenseLookups();
    document.getElementById("expense-title").focus();
  }

  function closeModal(force = false) {
    if (!force && expenseFormDirty && !window.confirm("Discard your unsaved expense changes?")) {
      return;
    }
    expenseModalGeneration += 1;
    modal.hidden = true;
    expenseFormDirty = false;
    selectedReceiptFile = null;
    activeExpenseReceipt = null;
    clearExpenseReceiptPreview();
    expenseForm.reset();
    document.getElementById("expense-custom-fields-list").replaceChildren();
    receiptMarkedForRemoval = false;
  }

  function handleExpenseReceipt(file) {
    if (!file) return;
    const mimeByExtension = {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      pdf: "application/pdf",
    };
    const extension = file.name.split(".").pop().toLowerCase();
    const mimeType = file.type || mimeByExtension[extension] || "";
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    if (!allowedTypes.includes(mimeType)) {
      setExpenseFormError("Receipt must be a JPEG, PNG, WebP image, or PDF.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setExpenseFormError("Receipt file size must be 10 MB or less.");
      return;
    }
    selectedReceiptFile = file;
    receiptMarkedForRemoval = false;
    setExpenseFormError("");
    showExpenseReceipt(file, mimeType, file.name);
    markExpenseFormDirty();
  }

  function removeExpenseReceipt() {
    selectedReceiptFile = null;
    document.getElementById("expense-receipt").value = "";
    receiptMarkedForRemoval = Boolean(activeExpenseReceipt && activeExpenseReceipt.storageKey);
    clearExpenseReceiptPreview();
    markExpenseFormDirty();
  }

  function closeDetailModal() {
    detailModal.hidden = true;
    activeDetailExpense = null;
    detailActivityGeneration += 1;
  }

  function appendDetailField(container, label, value) {
    const row = document.createElement("p");
    const name = document.createElement("strong");
    name.textContent = `${label}:`;
    const content = document.createElement("span");
    content.textContent = ` ${String(value ?? "—")}`;
    row.append(name, content);
    container.append(row);
  }

  function renderExpenseActivity(logs, reset) {
    const list = document.getElementById("detail-activity-list");
    const message = document.getElementById("detail-activity-message");
    if (reset) list.replaceChildren();
    logs.forEach(log => {
      const item = document.createElement("li");
      const action = String(log.action || "Activity recorded").replace(/_/g, " ");
      item.textContent = `${action} · ${formatTimestamp(log.createdAt)}`;
      list.append(item);
    });
    const hasActivity = list.childElementCount > 0;
    message.textContent = hasActivity ? "" : "No activity recorded yet.";
    message.hidden = hasActivity;
    document.getElementById("detail-activity-load-more").hidden =
      detailActivityPage >= detailActivityTotalPages;
  }

  async function loadExpenseActivity(expenseId, reset = false) {
    if (!reset && detailActivityLoading) return;
    const generation = reset ? ++detailActivityGeneration : detailActivityGeneration;
    const requestedPage = reset ? 1 : detailActivityPage + 1;
    detailActivityLoading = true;
    const message = document.getElementById("detail-activity-message");
    if (reset) {
      detailActivityPage = 0;
      detailActivityTotalPages = 1;
      document.getElementById("detail-activity-list").replaceChildren();
      document.getElementById("detail-activity-load-more").hidden = true;
      message.textContent = "Loading activity…";
      message.hidden = false;
    }
    try {
      const res = await fetch(
        `${getApiBaseUrl()}/api/v1/audit-logs?expenseId=${encodeURIComponent(expenseId)}&page=${requestedPage}&limit=20`,
        { credentials: "include" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Request failed (${res.status})`);
      }
      if (generation !== detailActivityGeneration) return;
      const logs = Array.isArray(data.logs) ? data.logs : [];
      detailActivityPage = requestedPage;
      detailActivityTotalPages = Number(data.totalPages) || 0;
      renderExpenseActivity(logs, reset);
    } catch (error) {
      if (generation === detailActivityGeneration) {
        message.textContent = `Activity history could not be loaded: ${error.message}`;
        message.hidden = false;
        document.getElementById("detail-activity-load-more").hidden = true;
      }
    } finally {
      if (generation === detailActivityGeneration) {
        detailActivityLoading = false;
      }
    }
  }

  async function openReceipt(expenseId) {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/expenses/${encodeURIComponent(expenseId)}/receipt`, {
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
      const res = await fetch(`${getApiBaseUrl()}/api/v1/expenses/${encodeURIComponent(expenseId)}`, {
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

      const detailBody = document.getElementById("detail-modal-body");
      detailBody.replaceChildren();
      appendDetailField(detailBody, "Business purpose", exp.businessPurpose);
      appendDetailField(
        detailBody,
        "Type / reference",
        `${exp.expenseType || "reimbursable"} · ${exp.reference || "—"}`,
      );
      appendDetailField(
        detailBody,
        "Category / date",
        `${exp.category} · ${formatDate(exp.expenseDate)}`,
      );
      appendDetailField(
        detailBody,
        "Supplier / project / quote",
        `${exp.vendor || "—"} · ${exp.projectId || "—"} · ${exp.quoteId || "—"}`,
      );
      appendDetailField(detailBody, "Description", exp.description || "—");
      appendDetailField(
        detailBody,
        "Manager comments",
        exp.correctionNote || exp.managerComments || "None",
      );
      appendDetailField(
        detailBody,
        "Receipt",
        exp.receipt?.originalName || "No receipt attached",
      );

      const customFields = document.createElement("div");
      const customFieldsTitle = document.createElement("strong");
      customFieldsTitle.textContent = "Custom fields:";
      customFields.append(customFieldsTitle);
      if (Array.isArray(exp.customFields) && exp.customFields.length) {
        const list = document.createElement("ul");
        exp.customFields.forEach(field => {
          const item = document.createElement("li");
          item.textContent = `${String(field.key ?? "")}: ${String(field.value ?? "—")}`;
          list.append(item);
        });
        customFields.append(list);
      } else {
        const empty = document.createElement("p");
        empty.textContent = "None";
        customFields.append(empty);
      }
      detailBody.append(customFields);

      const historySection = document.createElement("div");
      const historyTitle = document.createElement("strong");
      historyTitle.textContent = "Approval & submission history:";
      historySection.append(historyTitle);
      if (history.length) {
        const list = document.createElement("ul");
        history.forEach(entry => {
          const item = document.createElement("li");
          item.textContent = `${String(entry.action || "")} — ${String(entry.comments || "")} (${formatDate(entry.createdAt)})`;
          list.append(item);
        });
        historySection.append(list);
      } else {
        const empty = document.createElement("p");
        empty.textContent = "No workflow history entries yet.";
        historySection.append(empty);
      }
      detailBody.append(historySection);

      const receiptBtn = document.getElementById("detail-view-receipt-btn");
      receiptBtn.hidden = !(exp.receipt && exp.receipt.storageKey);

      const editBtn = document.getElementById("detail-edit-resubmit-btn");
      editBtn.hidden = !(
        exp.status === "draft" ||
        exp.status === "changes_requested" ||
        exp.status === "correction_requested"
      );

      detailModal.hidden = false;
      void loadExpenseActivity(exp._id, true);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function saveExpenseForm(targetStatus) {
    if (!expenseForm.reportValidity()) return;

    const editId = document.getElementById("expense-edit-id").value.trim();
    const formData = new FormData();
    formData.append("title", document.getElementById("expense-title").value.trim());
    formData.append("vendor", document.getElementById("expense-vendor").value.trim());
    formData.append("reference", document.getElementById("expense-reference").value.trim());
    formData.append("expenseType", document.getElementById("expense-type").value);
    formData.append("supplierId", document.getElementById("expense-supplier-id").value.trim());
    formData.append("quoteId", document.getElementById("expense-quote").value.trim());
    formData.append("projectId", document.getElementById("expense-project").value.trim());
    formData.append("businessPurpose", document.getElementById("expense-purpose").value.trim());
    formData.append("category", document.getElementById("expense-category").value);
    formData.append("amount", document.getElementById("expense-amount").value);
    formData.append("currency", (document.getElementById("expense-currency").value || "INR").trim().toUpperCase());
    formData.append("expenseDate", document.getElementById("expense-date").value);
    try {
      formData.append("customFields", JSON.stringify(collectCustomFields()));
    } catch (error) {
      setExpenseFormError(error.message);
      return;
    }

    const desc = document.getElementById("expense-description").value.trim();
    formData.append("description", desc);

    if (editId) {
      formData.append("resubmitAs", targetStatus);
      if (receiptMarkedForRemoval && !selectedReceiptFile) {
        formData.append("removeReceipt", "true");
      }
    } else {
      formData.append("status", targetStatus);
    }

    if (selectedReceiptFile) formData.append("receipt", selectedReceiptFile);

    const url = editId
      ? `${getApiBaseUrl()}/api/v1/expenses/${encodeURIComponent(editId)}`
      : `${getApiBaseUrl()}/api/v1/expenses`;
    const method = editId ? "PATCH" : "POST";

    const saveDraft = document.getElementById("save-draft-button");
    const submitButton = document.getElementById("submit-expense-button");
    saveDraft.disabled = true;
    submitButton.disabled = true;
    let submittedSuccessfully = false;
    setExpenseFormError("");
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
      const responseData = await res.json().catch(() => ({}));
      const savedExpense = responseData.expense;
      if (targetStatus === "draft" && !savedExpense?._id) {
        throw new Error("The draft was saved, but the server did not return its expense ID.");
      }
      if (targetStatus === "draft") {
        document.getElementById("expense-edit-id").value = savedExpense._id;
        document.getElementById("modal-title").textContent = "Edit expense";
        activeExpenseReceipt = savedExpense.receipt || null;
        selectedReceiptFile = null;
      } else {
        setExpenseFormDisabled(true);
        submittedSuccessfully = true;
      }
      const savedStatus = targetStatus === "draft" ? "Draft" : "Submitted";
      setExpenseStatus(savedStatus);
      expenseFormDirty = false;
      showToast(
        targetStatus === "draft"
          ? "Expense saved as a draft."
          : editId
            ? "Expense updated and resubmitted."
            : "Expense submitted for approval."
      );
      if (targetStatus !== "draft") {
        closeModal(true);
        setView("overview");
      } else {
        await fetchMyExpenses();
      }
    } catch (err) {
      setExpenseFormError(err.message);
    } finally {
      if (!submittedSuccessfully) {
        saveDraft.disabled = false;
        submitButton.disabled = false;
      }
    }
  }

  roleSelect.addEventListener("change", () => {
    if (authenticatedUser) {
      roleSelect.value = authenticatedUser.role;
      return;
    }
    setRole(roleSelect.value);
    showToast(`Switched preview role to ${roleSelect.value}.`);
  });

  const accountMenuToggle = document.getElementById("account-menu-toggle");
  const accountMenuPanel = document.getElementById("account-menu-panel");
  accountMenuToggle.addEventListener("click", () => {
    const open = accountMenuToggle.getAttribute("aria-expanded") !== "true";
    accountMenuToggle.setAttribute("aria-expanded", String(open));
    accountMenuPanel.hidden = !open;
  });
  document.addEventListener("click", event => {
    if (!event.target.closest(".account-menu-wrap")) {
      accountMenuToggle.setAttribute("aria-expanded", "false");
      accountMenuPanel.hidden = true;
    }
  });

  const themeToggle = document.getElementById("theme-toggle");
  function applyTheme(theme) {
    const dark = theme === "dark";
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    themeToggle.textContent = dark ? "☾" : "☼";
    themeToggle.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    themeToggle.title = dark ? "Switch to light theme" : "Switch to dark theme";
  }
  applyTheme("light");
  themeToggle.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
  });

  const sidebarToggle = document.getElementById("sidebar-toggle");
  function applySidebarState(collapsed) {
    sidebar.classList.toggle("collapsed", collapsed);
    sidebarToggle.textContent = collapsed ? "›" : "‹";
    sidebarToggle.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
    sidebarToggle.title = collapsed ? "Expand sidebar" : "Collapse sidebar";
  }
  applySidebarState(false);
  sidebarToggle.addEventListener("click", () => {
    const collapsed = !sidebar.classList.contains("collapsed");
    applySidebarState(collapsed);
  });
  document.querySelectorAll("[data-submenu-toggle]").forEach(toggle => {
    toggle.addEventListener("click", () => {
      const name = toggle.dataset.submenuToggle;
      const submenu = document.querySelector(`[data-submenu="${name}"]`);
      const expanded = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(expanded));
      submenu.hidden = !expanded;
      const chevron = toggle.querySelector(".nav-chevron");
      if (chevron) chevron.textContent = expanded ? "⌄" : "›";
      toggle.closest(".nav-group").classList.toggle("is-expanded", expanded);
    });
  });
  document.querySelectorAll("[data-coming-soon]").forEach(button => {
    button.addEventListener("click", () => {
      showToast(`${button.dataset.comingSoon} is not available in this workspace yet.`);
    });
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
  expenseForm.addEventListener("input", markExpenseFormDirty);
  expenseForm.addEventListener("change", markExpenseFormDirty);
  document.getElementById("expense-receipt").addEventListener("change", event => {
    handleExpenseReceipt(event.target.files && event.target.files[0]);
  });
  const receiptInput = document.getElementById("expense-receipt");
  const receiptDropzone = document.getElementById("receipt-dropzone");
  const openReceiptPicker = () => {
    receiptInput.value = "";
    receiptInput.click();
  };
  document.getElementById("receipt-browse-button").addEventListener("click", openReceiptPicker);
  document.getElementById("receipt-replace-button").addEventListener("click", openReceiptPicker);
  receiptDropzone.addEventListener("click", event => {
    if (event.target.closest("button")) return;
    openReceiptPicker();
  });
  receiptDropzone.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openReceiptPicker();
    }
  });
  receiptDropzone.addEventListener("dragover", event => {
    event.preventDefault();
    receiptDropzone.classList.add("is-dragging");
  });
  receiptDropzone.addEventListener("dragleave", () => receiptDropzone.classList.remove("is-dragging"));
  receiptDropzone.addEventListener("drop", event => {
    event.preventDefault();
    receiptDropzone.classList.remove("is-dragging");
    handleExpenseReceipt(event.dataTransfer.files && event.dataTransfer.files[0]);
  });
  document.getElementById("receipt-remove-button").addEventListener("click", removeExpenseReceipt);
  document.getElementById("receipt-zoom-in").addEventListener("click", () => {
    expenseReceiptZoom = Math.min(2.5, expenseReceiptZoom + 0.2);
    updateReceiptZoom();
  });
  document.getElementById("receipt-zoom-out").addEventListener("click", () => {
    expenseReceiptZoom = Math.max(0.6, expenseReceiptZoom - 0.2);
    updateReceiptZoom();
  });
  document.getElementById("add-custom-field-button").addEventListener("click", () => {
    addCustomFieldRow();
    markExpenseFormDirty();
  });
  document.getElementById("expense-vendor").addEventListener("input", event => {
    const selected = expenseLookups.suppliers.find(
      item => item.name.toLowerCase() === event.target.value.trim().toLowerCase(),
    );
    document.getElementById("expense-supplier-id").value = selected ? selected.id : "";
  });

  document.getElementById("close-detail-modal").addEventListener("click", closeDetailModal);
  document.getElementById("detail-close-btn").addEventListener("click", closeDetailModal);
  detailModal.addEventListener("click", event => { if (event.target === detailModal) closeDetailModal(); });

  document.querySelectorAll("[data-close-approval-inspector]").forEach(button =>
    button.addEventListener("click", closeApprovalInspector)
  );
  approvalInspectorModal.addEventListener("click", event => {
    if (event.target === approvalInspectorModal) closeApprovalInspector();
  });
  document.querySelectorAll("[data-close-approval-action]").forEach(button =>
    button.addEventListener("click", closeApprovalAction)
  );
  approvalActionModal.addEventListener("click", event => {
    if (event.target === approvalActionModal) closeApprovalAction();
  });
  document.getElementById("refresh-approvals").addEventListener("click", loadApprovalQueue);
  document.getElementById("approval-history-filter").addEventListener("change", loadApprovalHistory);

  document.getElementById("approval-action-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!activeApprovalAction) return;
    const note = document.getElementById("approval-action-note").value.trim();
    if ((activeApprovalAction.action === "reject" || activeApprovalAction.action === "correction") && !note) {
      const errorElement = document.getElementById("approval-action-error");
      errorElement.textContent = activeApprovalAction.action === "reject"
        ? "A rejection reason is required."
        : "A correction note is required.";
      errorElement.hidden = false;
      return;
    }
    submitApprovalAction(activeApprovalAction.action, activeApprovalAction.expenseId, note);
  });

  document.getElementById("detail-view-receipt-btn").addEventListener("click", () => {
    if (activeDetailExpense && activeDetailExpense._id) {
      openReceipt(activeDetailExpense._id);
    }
  });
  document.getElementById("detail-activity-load-more").addEventListener("click", () => {
    if (activeDetailExpense && activeDetailExpense._id) {
      void loadExpenseActivity(activeDetailExpense._id);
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
    if (event.key === "Escape" && !approvalInspectorModal.hidden) closeApprovalInspector();
    if (event.key === "Escape" && !approvalActionModal.hidden) closeApprovalAction();
    if (event.key === "Escape") {
      accountMenuToggle.setAttribute("aria-expanded", "false");
      accountMenuPanel.hidden = true;
      notificationsPanel.hidden = true;
      notificationToggleButtons.forEach(button => {
        button.setAttribute("aria-expanded", "false");
      });
    }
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
  document.getElementById("finance-switcher-toggle").addEventListener("click", event => {
    event.stopPropagation();
    const menu = document.getElementById("finance-switcher-menu");
    const opened = menu.hidden;
    menu.hidden = !opened;
    event.currentTarget.setAttribute("aria-expanded", String(opened));
  });
  document.getElementById("finance-search-toggle").addEventListener("click", () => {
    const input = document.getElementById("finance-search-input");
    const button = document.getElementById("finance-search-toggle");
    const opening = input.hidden;
    input.hidden = !opening;
    button.setAttribute("aria-expanded", String(opening));
    if (opening) input.focus();
    else {
      input.value = "";
      renderFinanceDashboard();
    }
  });
  document.getElementById("finance-search-input").addEventListener("input", renderFinanceDashboard);
  document.getElementById("finance-currency-selector").addEventListener("change", event => {
    financeCurrency = event.currentTarget.value;
    renderFinanceDashboard();
  });
  document.getElementById("finance-employees-action").addEventListener("click", () => {
    const input = document.getElementById("finance-search-input");
    input.hidden = false;
    document.getElementById("finance-search-toggle").setAttribute("aria-expanded", "true");
    input.focus();
    document.getElementById("finance-ledger-title").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.getElementById("finance-export-action").addEventListener("click", exportFinanceLedger);
  notificationToggleButtons.forEach(button =>
    button.addEventListener("click", toggleNotifications),
  );
  notificationMarkAll.addEventListener("click", markAllNotificationsAsRead);
  notificationLoadMore.addEventListener("click", () => {
    void loadNotifications();
  });
  document.getElementById("finance-avatar").addEventListener("click", () => {
    showToast(authenticatedUser ? `${authenticatedUser.name} · ${authenticatedUser.role}` : "ExpenseDesk account");
  });

  document.addEventListener("click", event => {
    if (
      !notificationsPanel.hidden &&
      !notificationsPanel.contains(event.target) &&
      !notificationToggleButtons.some(button => button.contains(event.target))
    ) {
      notificationsPanel.hidden = true;
      notificationToggleButtons.forEach(button => {
        button.setAttribute("aria-expanded", "false");
      });
    }
    const switcherMenu = document.getElementById("finance-switcher-menu");
    const switcherToggle = document.getElementById("finance-switcher-toggle");
    if (switcherMenu && !switcherMenu.hidden &&
      !switcherMenu.contains(event.target) &&
      !switcherToggle.contains(event.target)) {
      switcherMenu.hidden = true;
      switcherToggle.setAttribute("aria-expanded", "false");
    }
    const financeStatusButton = event.target.closest("button[data-finance-status][data-id]");
    if (financeStatusButton) {
      updateFinanceExpenseStatus(
        financeStatusButton.dataset.id,
        financeStatusButton.dataset.financeStatus,
      );
      return;
    }
    const financeEntityToggle = event.target.closest("button[data-finance-toggle]");
    if (financeEntityToggle) {
      const entityId = financeEntityToggle.dataset.financeToggle;
      if (expandedFinanceEntities.has(entityId)) expandedFinanceEntities.delete(entityId);
      else expandedFinanceEntities.add(entityId);
      renderFinanceDashboard();
      return;
    }
    const approvalButton = event.target.closest("button[data-approval-action][data-id]");
    if (approvalButton) {
      const action = approvalButton.dataset.approvalAction;
      const id = approvalButton.dataset.id;
      if (action === "inspect") openApprovalInspector(id);
      else openApprovalAction(action, id);
      return;
    }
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
  loadCurrentUser().then(user => {
    if (!user) {
      loadDashboardExpenses();
      return;
    }
    loadDashboardExpenses();
    const canApprove = ["manager", "finance", "admin"].includes(user.role);
    if (canApprove) {
      const requestedView = new URLSearchParams(window.location.search).get("view");
      setView(requestedView === "approval-history" ? "approval-history" : "approvals");
      return;
    }
    if (launchCreateExpense && user.role === "employee") {
      window.history.replaceState(null, "", window.location.pathname);
      openExpenseModal();
    }
  });
})();