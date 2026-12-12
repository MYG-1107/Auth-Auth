const assert = require("node:assert/strict");
const test = require("node:test");
const { Types } = require("mongoose");
const { ExpensesService } = require("../dist/expenses/expenses.service");

function queryResult(value) {
  return {
    select() {
      return this;
    },
    exec: async () => value,
  };
}

function createHarness(options = {}) {
  const managerId = new Types.ObjectId();
  const employeeId = options.employeeId || new Types.ObjectId();
  const higherApproverId = new Types.ObjectId();
  const actor = {
    _id: managerId,
    role: "manager",
    isActive: true,
    approvalLimit: options.approvalLimit ?? 10_000,
    approvalLimitCurrency: options.approvalLimitCurrency || "INR",
  };
  const user = {
    id: String(managerId),
    role: "manager",
    name: "Test Manager",
    email: "manager@example.test",
  };
  const expense = {
    _id: new Types.ObjectId(),
    organizationId: new Types.ObjectId(),
    employeeId,
    assignedManagerId: options.assignedManagerId || managerId,
    amount: options.amount ?? 5_000,
    currency: options.currency || "INR",
    status: options.status || "pending",
    title: "Test expense",
    save: async function save() {
      return this;
    },
  };
  const approvalHistory = [];
  const auditEntries = [];
  const historyModel = {
    create: async entry => {
      const saved = { ...entry, _id: new Types.ObjectId(), createdAt: new Date() };
      approvalHistory.push(saved);
      return saved;
    },
  };
  const auditLogModel = {
    create: async entry => {
      auditEntries.push(entry);
      return entry;
    },
  };
  const userModel = {
    findById: id => queryResult(String(id) === String(managerId) ? actor : null),
    findOne: () =>
      queryResult(
        options.noHigherApprover
          ? null
          : { _id: higherApproverId, role: "finance", isActive: true },
      ),
  };
  const expenseModel = {
    findById: () => queryResult(expense),
    findOneAndUpdate: (filter, update) => ({
      exec: async () => {
        if (String(filter._id) !== String(expense._id)) return null;
        if (filter.status !== expense.status) return null;
        if (filter.employeeId.$ne.toString() === expense.employeeId.toString()) return null;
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
    {},
    expenseModel,
    historyModel,
    auditLogModel,
    {},
    userModel,
  );

  return {
    service,
    user,
    expense,
    managerId,
    higherApproverId,
    approvalHistory,
    auditEntries,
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
