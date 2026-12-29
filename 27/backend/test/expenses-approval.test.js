const assert = require("node:assert/strict");
const test = require("node:test");
const { Types } = require("mongoose");
const { ExpensesService } = require("../dist/expenses/expenses.service");

function queryResult(value) {
  return {
    select() {
      return this;
    },
    lean() {
      return this;
    },
    exec: async () => value,
  };
}

function createHarness(options = {}) {
  const managerId = new Types.ObjectId();
  const employeeId = options.employeeId || new Types.ObjectId();
  const higherApproverId = new Types.ObjectId();
  const organizationId = options.organizationId || new Types.ObjectId();
  const actorOrganizationId =
    options.actorOrganizationId === undefined
      ? organizationId
      : options.actorOrganizationId;
  const expenseOrganizationId =
    options.expenseOrganizationId || organizationId;
  const higherApproverOrganizationId =
    options.higherApproverOrganizationId === undefined
      ? expenseOrganizationId
      : options.higherApproverOrganizationId;
  const actorRole = options.actorRole || "manager";
  const actor = {
    _id: managerId,
    role: actorRole,
    isActive: true,
    organizationId: actorOrganizationId,
    approvalLimit: options.approvalLimit ?? 10_000,
    approvalLimitCurrency: options.approvalLimitCurrency || "INR",
  };
  const user = {
    id: String(managerId),
    role: actorRole,
    name: "Test Manager",
    email: "manager@example.test",
  };
  const expense = {
    _id: new Types.ObjectId(),
    organizationId: expenseOrganizationId,
    employeeId,
    assignedManagerId: options.assignedManagerId || managerId,
    amount: options.amount ?? 5_000,
    currency: options.currency || "INR",
    status: options.status || "pending",
    escalatedTo: options.escalatedTo,
    title: "Test expense",
    save: async function save() {
      return this;
    },
  };
  const approvalHistory = [];
  const auditEntries = [];
  const notifications = [];
  const queuedEmails = [];
  const historyModel = {
    create: async entry => {
      const saved = { ...entry, _id: new Types.ObjectId(), createdAt: new Date() };
      approvalHistory.push(saved);
      return saved;
    },
  };
  const auditLogModel = {
    create: async entry => {
      const saved = { ...entry, _id: new Types.ObjectId() };
      auditEntries.push(saved);
      return saved;
    },
  };
  const notificationModel = {
    create: async entry => {
      if (options.notificationFailure) {
        throw new Error("notification persistence failed");
      }
      notifications.push(entry);
      return entry;
    },
  };
  const userModel = {
    findById: id => {
      const idValue = String(id);
      if (idValue === String(managerId)) {
        return queryResult(actor);
      }
      if (idValue === String(employeeId)) {
        return queryResult({
          _id: employeeId,
          email: "employee@example.test",
          organizationId: expenseOrganizationId,
        });
      }
      if (idValue === String(higherApproverId)) {
        return queryResult({
          _id: higherApproverId,
          email: "approver@example.test",
          organizationId: higherApproverOrganizationId,
        });
      }
      return queryResult(null);
    },
    findOne: filter =>
      queryResult(
        options.noHigherApprover ||
          String(filter.organizationId) !==
            String(higherApproverOrganizationId) ||
          (options.higherApproverRole &&
            !filter.role.$in.includes(options.higherApproverRole))
          ? null
          : {
              _id: higherApproverId,
              role: options.higherApproverRole || "finance",
              isActive: true,
              organizationId: higherApproverOrganizationId,
            },
      ),
  };
  const emailOutboxService = {
    sendExpenseNotificationEmail: async (recipient, type, data, eventId) => {
      if (options.emailFailure) {
        throw new Error("email outbox unavailable");
      }
      queuedEmails.push({ recipient, type, data, eventId });
      return "outbox-id";
    },
  };
  const expenseModel = {
    findById: () => queryResult(expense),
    findOne: filter =>
      queryResult(
        String(filter.organizationId) === String(expense.organizationId) &&
          String(filter._id) === String(expense._id)
          ? expense
          : null,
      ),
    find: filter => ({
      sort() {
        return this;
      },
      populate() {
        return this;
      },
      lean() {
        return this;
      },
      exec: async () =>
        String(filter.organizationId) === String(expense.organizationId) &&
        filter.status === expense.status
          ? [expense]
          : [],
    }),
    findOneAndUpdate: (filter, update) => ({
      exec: async () => {
        if (String(filter._id) !== String(expense._id)) return null;
        if (
          filter.organizationId &&
          String(filter.organizationId) !== String(expense.organizationId)
        ) {
          return null;
        }
        if (filter.status !== expense.status) return null;
        if (
          filter.employeeId &&
          filter.employeeId.$ne.toString() === expense.employeeId.toString()
        ) {
          return null;
        }
        if (
          filter.assignedManagerId &&
          filter.assignedManagerId.toString() !== expense.assignedManagerId.toString()
        ) {
          return null;
        }
        Object.assign(expense, update.$set);
        return expense;
      },
    }),
  };
  const service = new ExpensesService(
    {
      findById: id =>
        queryResult(
          String(id) === String(organizationId)
            ? {
                _id: organizationId,
                name: "Test Organization",
                defaultCurrency: "INR",
              }
            : null,
        ),
    },
    expenseModel,
    historyModel,
    auditLogModel,
    notificationModel,
    userModel,
    emailOutboxService,
  );
  service.logger.warn = () => {};

  return {
    service,
    user,
    expense,
    managerId,
    organizationId,
    higherApproverId,
    approvalHistory,
    auditEntries,
    notifications,
    queuedEmails,
  };
}

test("approves expenses below the limit and exactly at the limit", async () => {
  for (const amount of [9_999.99, 10_000]) {
    const harness = createHarness({ amount });
    const result = await harness.service.approveExpense(
      harness.user,
      String(harness.expense._id),
    );
    assert.equal(result.status, "approved");
    assert.equal(harness.approvalHistory[0].action, "approved");
    assert.equal(harness.notifications[0].type, "expense_approved");
    assert.equal(
      String(harness.notifications[0].recipientId),
      String(harness.expense.employeeId),
    );
    assert.equal(harness.queuedEmails[0].type, "expense_approved");
    assert.equal(harness.queuedEmails[0].recipient, "employee@example.test");
  }
});

test("blocks approval above the manager limit and requires escalation", async () => {
  const harness = createHarness({ amount: 10_000.01 });
  await assert.rejects(
    harness.service.approveExpense(harness.user, String(harness.expense._id)),
    error => error.getStatus() === 400 && /exceeds your.*approval limit/i.test(error.message),
  );
  assert.equal(harness.expense.status, "pending");
  assert.equal(harness.approvalHistory.length, 0);
});

test("blocks a manager from approving their own expense", async () => {
  const harness = createHarness({ employeeId: undefined });
  harness.expense.employeeId = new Types.ObjectId(harness.user.id);
  await assert.rejects(
    harness.service.approveExpense(harness.user, String(harness.expense._id)),
    error => error.getStatus() === 403 && /own expense/i.test(error.message),
  );
  assert.equal(harness.expense.status, "pending");
});

test("requires a rejection reason and records a valid rejection", async () => {
  const harness = createHarness();
  await assert.rejects(
    harness.service.rejectExpense(harness.user, String(harness.expense._id), "  "),
    error => error.getStatus() === 400 && /rejection reason/i.test(error.message),
  );
  const result = await harness.service.rejectExpense(
    harness.user,
    String(harness.expense._id),
    "Receipt does not match the amount.",
  );
  assert.equal(result.status, "rejected");
  assert.equal(result.rejectionReason, "Receipt does not match the amount.");
  assert.equal(harness.approvalHistory[0].action, "rejected");
  assert.equal(harness.notifications[0].type, "expense_rejected");
  assert.equal(harness.queuedEmails[0].type, "expense_rejected");
});

test("requires and records a correction note", async () => {
  const harness = createHarness();
  await assert.rejects(
    harness.service.requestExpenseCorrection(
      harness.user,
      String(harness.expense._id),
      "",
    ),
    error => error.getStatus() === 400 && /correction note/i.test(error.message),
  );
  const result = await harness.service.requestExpenseCorrection(
    harness.user,
    String(harness.expense._id),
    "Please add the business purpose.",
  );
  assert.equal(result.status, "correction_requested");
  assert.equal(result.correctionNote, "Please add the business purpose.");
  assert.equal(harness.approvalHistory[0].action, "correction_requested");
  assert.equal(harness.notifications[0].type, "expense_correction_requested");
  assert.equal(harness.queuedEmails[0].type, "expense_correction_requested");
});

test("escalates an expense and routes it to an elevated approver", async () => {
  const harness = createHarness({ amount: 12_000 });
  const result = await harness.service.escalateExpense(
    harness.user,
    String(harness.expense._id),
    "Above my approval authority.",
  );
  assert.equal(result.status, "escalated");
  assert.equal(String(result.escalatedTo), String(harness.higherApproverId));
  assert.equal(harness.approvalHistory[0].action, "escalated");
  assert.equal(harness.approvalHistory[0].comments, "Above my approval authority.");
  assert.equal(harness.notifications[0].type, "expense_escalated");
  assert.equal(harness.queuedEmails[0].recipient, "approver@example.test");
  assert.equal(
    String(harness.notifications[0].recipientId),
    String(harness.higherApproverId),
  );
});

test("leaves an escalation unassigned when elevated approvers are in another organization", async () => {
  const harness = createHarness({
    amount: 12_000,
    higherApproverOrganizationId: new Types.ObjectId(),
  });
  const result = await harness.service.escalateExpense(
    harness.user,
    String(harness.expense._id),
  );
  assert.equal(result.status, "escalated");
  assert.equal(result.escalatedTo, undefined);
  assert.equal(
    String(harness.notifications[0].recipientId),
    String(harness.expense.employeeId),
  );
  assert.equal(harness.notifications[0].type, "expense_escalated");
  assert.equal(harness.queuedEmails[0].recipient, "employee@example.test");
});

test("does not list another organization's unassigned escalations", async () => {
  const harness = createHarness({
    actorRole: "finance",
    actorOrganizationId: new Types.ObjectId(),
    status: "escalated",
  });
  const result = await harness.service.listApprovalQueue(harness.user);
  assert.deepEqual(result.expenses, []);
});

test("finance dashboard and finance actions stay within the actor's organization", async () => {
  const harness = createHarness({
    actorRole: "admin",
    expenseOrganizationId: new Types.ObjectId(),
  });
  const dashboard = await harness.service.listFinanceDashboard(harness.user);
  assert.equal(dashboard.organization.id, String(harness.organizationId));
  assert.deepEqual(dashboard.expenses, []);
  await assert.rejects(
    harness.service.markFinanceExpenseStatus(
      harness.user,
      String(harness.expense._id),
      "paid",
    ),
    error => error.getStatus() === 404,
  );
});

test("notifies employees when finance marks expenses paid or processed", async () => {
  for (const status of ["paid", "processed"]) {
    const harness = createHarness({
      actorRole: "finance",
      status: "approved",
    });
    const result = await harness.service.markFinanceExpenseStatus(
      harness.user,
      String(harness.expense._id),
      status,
    );
    assert.equal(result.status, status);
    assert.equal(harness.notifications[0].type, `expense_${status}`);
    assert.equal(
      String(harness.notifications[0].recipientId),
      String(harness.expense.employeeId),
    );
    assert.equal(harness.queuedEmails[0].type, `expense_${status}`);
    assert.equal(harness.queuedEmails[0].recipient, "employee@example.test");
  }
});

test("notification persistence failure does not fail an approval action", async () => {
  const harness = createHarness({
    notificationFailure: true,
    emailFailure: true,
  });
  const result = await harness.service.approveExpense(
    harness.user,
    String(harness.expense._id),
  );
  assert.equal(result.status, "approved");
  assert.equal(harness.notifications.length, 0);
  assert.equal(harness.queuedEmails.length, 0);
});

test("admin cannot view another organization's expense or receipt", async () => {
  const harness = createHarness({
    actorRole: "admin",
    actorOrganizationId: new Types.ObjectId(),
    status: "escalated",
  });
  harness.expense.employeeId = new Types.ObjectId(harness.user.id);
  await assert.rejects(
    harness.service.getExpenseDetails(
      harness.user,
      String(harness.expense._id),
    ),
    error => error.getStatus() === 403,
  );
  await assert.rejects(
    harness.service.getAuthorizedReceiptFile(
      harness.user,
      String(harness.expense._id),
    ),
    error => error.getStatus() === 403,
  );
});

test("admin cannot approve another organization's escalation", async () => {
  const harness = createHarness({
    actorRole: "admin",
    actorOrganizationId: new Types.ObjectId(),
    status: "escalated",
  });
  await assert.rejects(
    harness.service.approveExpense(
      harness.user,
      String(harness.expense._id),
    ),
    error => error.getStatus() === 403,
  );
});

test("records the approving actor, decision, timestamp, and audit event", async () => {
  const harness = createHarness();
  await harness.service.approveExpense(harness.user, String(harness.expense._id));
  assert.equal(String(harness.approvalHistory[0].actorId), harness.user.id);
  assert.equal(harness.approvalHistory[0].action, "approved");
  assert.ok(harness.approvalHistory[0].createdAt instanceof Date);
  assert.equal(harness.auditEntries[0].action, "expense_approved");
});

test("prevents a manager from acting on an expense assigned to someone else", async () => {
  const harness = createHarness({ assignedManagerId: new Types.ObjectId() });
  await assert.rejects(
    harness.service.approveExpense(harness.user, String(harness.expense._id)),
    error => error.getStatus() === 403 && /not assigned to you/i.test(error.message),
  );
  assert.equal(harness.expense.status, "pending");
});
