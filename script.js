(() => {
  const panels = Array.from(document.querySelectorAll("[data-panel]"));
  const navLinks = Array.from(document.querySelectorAll("[data-view]"));
  const roleSelect = document.getElementById("role-select");
  const sidebar = document.getElementById("sidebar");
  const mobileMenu = document.getElementById("mobile-menu");
  const modal = document.getElementById("expense-modal");
  const toast = document.getElementById("toast");
  let toastTimer;

  const roleInfo = {
    employee: {name:"Aisha Morgan", greeting:"Good morning, Aisha", label:"Employee", subtitle:"Here’s what’s happening with your expenses.", context:"<strong>Employee view</strong> — you can submit and track your own expense claims in this preview.", allowed:["overview","my-expenses","access"], firstView:"overview"},
    manager: {name:"Priya Shah", greeting:"Good morning, Priya", label:"Manager", subtitle:"Review your team’s requests and approval workload.", context:"<strong>Manager view</strong> — review team requests, with decisions limited by your configured approval authority.", allowed:["overview","my-expenses","approvals","access"], firstView:"approvals"},
    finance: {name:"Finance Team", greeting:"Good morning, Finance", label:"Finance", subtitle:"Organization-wide visibility into expense activity.", context:"<strong>Finance view</strong> — see the organization-wide expense register in this static preview.", allowed:["overview","all-expenses","access"], firstView:"all-expenses"}
  };

  function showToast(message) {
    toast.textContent = message;
    toast.hidden = false;
    requestAnimationFrame(() => toast.classList.add("show"));
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("show");
      window.setTimeout(() => { toast.hidden = true; }, 220);
    }, 3400);
  }

  function setView(view) {
    const currentRole = roleInfo[roleSelect.value] || roleInfo.employee;
    const requested = currentRole.allowed.includes(view) ? view : currentRole.firstView;
    panels.forEach(panel => panel.classList.toggle("active", panel.dataset.panel === requested));
    navLinks.forEach(link => link.classList.toggle("active", link.dataset.view === requested));
    const activeLink = navLinks.find(link => link.dataset.view === requested);
    document.getElementById("breadcrumb-current").textContent = activeLink ? activeLink.textContent.trim() : "Overview";
    sidebar.classList.remove("open");
    mobileMenu.setAttribute("aria-expanded", "false");
  }

  function setRole(role) {
    const info = roleInfo[role] || roleInfo.employee;
    document.getElementById("sidebar-user-name").textContent = info.name;
    document.getElementById("sidebar-user-role").textContent = info.label + " · Demo preview";
    document.getElementById("greeting").innerHTML = info.greeting + ' <span class="wave">✳</span>';
    document.getElementById("overview-subtitle").textContent = info.subtitle;
    document.getElementById("role-context").innerHTML = '<span class="role-context-icon">i</span><span>' + info.context + '</span>';
    document.querySelectorAll(".manager-only").forEach(el => { el.hidden = role !== "manager"; });
    document.querySelectorAll(".finance-only").forEach(el => { el.hidden = role !== "finance"; });
    setView(info.firstView);
  }

  roleSelect.addEventListener("change", () => {
    setRole(roleSelect.value);
    showToast("Role preview changed. This is not a real login or access-control check.");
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

  function openModal() {
    modal.hidden = false;
    document.getElementById("expense-title").focus();
  }
  function closeModal() { modal.hidden = true; }
  document.querySelectorAll("[data-open-expense]").forEach(button => button.addEventListener("click", openModal));
  document.querySelectorAll("[data-close-expense]").forEach(button => button.addEventListener("click", closeModal));
  modal.addEventListener("click", event => { if (event.target === modal) closeModal(); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !modal.hidden) closeModal();
    if (event.key === "Escape" && sidebar.classList.contains("open")) {
      sidebar.classList.remove("open");
      mobileMenu.setAttribute("aria-expanded", "false");
    }
  });
  document.getElementById("expense-form").addEventListener("submit", event => {
    event.preventDefault();
    closeModal();
    event.currentTarget.reset();
    showToast("Preview only — no expense was submitted or saved.");
  });

  function filterTable(tableId) {
    const table = document.getElementById(tableId);
    if (!table) return;
    const search = document.querySelector('[data-table-search="' + tableId + '"]');
    const filter = document.querySelector('[data-table-filter="' + tableId + '"]');
    const query = search ? search.value.trim().toLowerCase() : "";
    const status = filter ? filter.value : "all";
    table.querySelectorAll("tbody tr").forEach(row => {
      const matchesText = row.textContent.toLowerCase().includes(query);
      const matchesStatus = status === "all" || row.dataset.status === status;
      row.hidden = !(matchesText && matchesStatus);
    });
  }
  ["my-expenses-table", "all-expenses-table"].forEach(tableId => {
    const search = document.querySelector('[data-table-search="' + tableId + '"]');
    const filter = document.querySelector('[data-table-filter="' + tableId + '"]');
    if (search) search.addEventListener("input", () => filterTable(tableId));
    if (filter) filter.addEventListener("change", () => filterTable(tableId));
  });

  document.querySelectorAll("[data-decision]").forEach(button => button.addEventListener("click", () => {
    const row = button.closest("tr");
    const action = button.dataset.decision === "approve" ? "Approved" : "Rejected";
    const name = row.querySelector(".expense-name strong").textContent;
    showToast(action + " is shown locally for " + name + ". No server request was made.");
    row.querySelector(".decision-actions").innerHTML = '<span class="status ' + (action === "Approved" ? "status-approved" : "status-rejected") + '">' + action + ' · Demo</span>';
  }));

  setRole(roleSelect.value);
})();