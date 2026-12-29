const assert = require("node:assert/strict");
const test = require("node:test");
const { Types } = require("mongoose");
const { AuditLogsController } = require("../dist/expenses/audit-logs.controller");
const { AuditLogsService } = require("../dist/expenses/audit-logs.service");

function queryResult(value) {
  return {
    select() {
      return this;
    },
    exec: async () => value,
  };
}

function createHarness(role = "employee") {
  const organizationId = new Types.ObjectId();
  const otherOrganizationId = new Types.ObjectId();
  const actorId = new Types.ObjectId();
  const otherEmployeeId = new Types.ObjectId();
  const actor = {
    _id: actorId,
    organizationId,
    role,
    isActive: true,
  };
  const user = {
    id: String(actorId),
    role,
    name: "Test User",
    email: "user@example.test",
  };
  const ownExpenseId = new Types.ObjectId();
  const assignedExpenseId = new Types.ObjectId();
  const otherExpenseId = new Types.ObjectId();
  const outsideExpenseId = new Types.ObjectId();
  const expenses = [
    { _id: ownExpenseId, organizationId, employeeId: actorId },
    {
      _id: assignedExpenseId,
      organizationId,
      employeeId: otherEmployeeId,
      assignedManagerId: actorId,
    },
    {
      _id: otherExpenseId,
      organizationId,
      employeeId: otherEmployeeId,
    },
    {
      _id: outsideExpenseId,
      organizationId: otherOrganizationId,
      employeeId: otherEmployeeId,
      assignedManagerId: actorId,
    },
  ];
  const auditLogs = [
    {
      _id: new Types.ObjectId(),
      organizationId,
      entityType: "expense",
      entityId: ownExpenseId,
      action: "expense_created",
      ipAddress: "192.0.2.1",
      metadata: { sensitive: "private" },
      createdAt: new Date("2026-01-05"),
    },
    {
      _id: new Types.ObjectId(),
      organizationId,
      entityType: "expense",
      entityId: assignedExpenseId,
      action: "expense_approved",
      ipAddress: "192.0.2.2",
      metadata: { sensitive: "private" },
      createdAt: new Date("2026-01-04"),
    },
    {
      _id: new Types.ObjectId(),
      organizationId,
      entityType: "expense",
      entityId: otherExpenseId,
      action: "expense_paid",
      ipAddress: "192.0.2.3",
      metadata: { sensitive: "private" },
      createdAt: new Date("2026-01-03"),
    },
    {
      _id: new Types.ObjectId(),
      organizationId: otherOrganizationId,
      entityType: "expense",
      entityId: outsideExpenseId,
      action: "expense_rejected",
      ipAddress: "192.0.2.4",
      metadata: { sensitive: "private" },
      createdAt: new Date("2026-01-02"),
    },
    {
      _id: new Types.ObjectId(),
      organizationId,
      entityType: "organization",
      entityId: new Types.ObjectId(),
      action: "organization_updated",
      ipAddress: "192.0.2.5",
      metadata: { sensitive: "private" },
      createdAt: new Date("2026-01-01"),
    },
  ];
  const matches = (item, filter) => {
    if (
      filter.organizationId &&
      String(item.organizationId) !== String(filter.organizationId)
    ) {
      return false;
    }
    if (filter.entityType && item.entityType !== filter.entityType) {
      return false;
    }
    if (filter.entityId) {
      if (filter.entityId.$in) {
        if (
          !filter.entityId.$in.some(
            id => String(item.entityId) === String(id),
          )
        ) {
          return false;
        }
      } else if (String(item.entityId) !== String(filter.entityId)) {
        return false;
      }
    }
    return true;
  };
  const auditLogModel = {
    find(filter) {
      let skip = 0;
      let limit = auditLogs.length;
      return {
        sort() {
          return this;
        },
        skip(value) {
          skip = value;
          return this;
        },
        limit(value) {
          limit = value;
          return this;
        },
        lean() {
          return this;
        },
        exec: async () =>
          auditLogs
            .filter(item => matches(item, filter))
            .slice()
            .sort((left, right) => right.createdAt - left.createdAt)
            .slice(skip, skip + limit),
      };
    },
    countDocuments: filter => ({
      exec: async () => auditLogs.filter(item => matches(item, filter)).length,
    }),
  };
  const expenseModel = {
    find(filter) {
      return {
        select() {
          return this;
        },
        lean() {
          return this;
        },
        exec: async () =>
          expenses.filter(expense => {
            if (
              String(expense.organizationId) !== String(filter.organizationId)
            ) {
              return false;
            }
            if (filter._id && String(expense._id) !== String(filter._id)) {
              return false;
            }
            if (filter.employeeId) {
              return String(expense.employeeId) === String(filter.employeeId);
            }
            if (filter.$or) {
              return filter.$or.some(condition =>
                Object.entries(condition).some(
                  ([key, value]) => String(expense[key]) === String(value),
                ),
              );
            }
            return false;
          }),
      };
    },
  };
  const userModel = {
    findById: () => queryResult(actor),
  };

  return {
    service: new AuditLogsService(auditLogModel, expenseModel, userModel),
    actor,
    user,
    ownExpenseId,
    assignedExpenseId,
    otherExpenseId,
    auditLogs,
  };
}

test("admin and finance can read organization logs with non-admin redaction", async () => {
  const adminHarness = createHarness("admin");
  const adminResult = await adminHarness.service.listAuditLogs(
    adminHarness.user,
  );
  assert.equal(adminResult.total, 4);
  assert.equal(adminResult.logs[0].ipAddress, "192.0.2.1");
  assert.deepEqual(adminResult.logs[0].metadata, { sensitive: "private" });

  const financeHarness = createHarness("finance");
  const financeResult = await financeHarness.service.listAuditLogs(
    financeHarness.user,
  );
  assert.equal(financeResult.total, 4);
  assert.equal("ipAddress" in financeResult.logs[0], false);
  assert.equal("metadata" in financeResult.logs[0], false);
});

test("employees and managers see only logs for expenses they can access", async () => {
  const employeeHarness = createHarness("employee");
  const employeeResult = await employeeHarness.service.listAuditLogs(
    employeeHarness.user,
  );
  assert.equal(employeeResult.total, 1);
  assert.equal(
    String(employeeResult.logs[0].entityId),
    String(employeeHarness.ownExpenseId),
  );
  assert.equal("ipAddress" in employeeResult.logs[0], false);
  assert.equal("metadata" in employeeResult.logs[0], false);

  const managerHarness = createHarness("manager");
  const managerResult = await managerHarness.service.listAuditLogs(
    managerHarness.user,
  );
  assert.equal(managerResult.total, 2);
  assert.deepEqual(
    managerResult.logs.map(log => String(log.entityId)).sort(),
    [
      String(managerHarness.ownExpenseId),
      String(managerHarness.assignedExpenseId),
    ].sort(),
  );
});

test("expense-specific history respects organization and expense access filters", async () => {
  const managerHarness = createHarness("manager");
  const allowed = await managerHarness.service.listAuditLogs(
    managerHarness.user,
    undefined,
    undefined,
    String(managerHarness.assignedExpenseId),
  );
  assert.equal(allowed.total, 1);
  assert.equal(
    String(allowed.logs[0].entityId),
    String(managerHarness.assignedExpenseId),
  );

  const denied = await managerHarness.service.listAuditLogs(
    managerHarness.user,
    undefined,
    undefined,
    String(managerHarness.otherExpenseId),
  );
  assert.equal(denied.total, 0);
});

test("audit log pagination validates parameters and reports page totals", async () => {
  const harness = createHarness("admin");
  const result = await harness.service.listAuditLogs(
    harness.user,
    "2",
    "2",
  );
  assert.equal(result.page, 2);
  assert.equal(result.limit, 2);
  assert.equal(result.total, 4);
  assert.equal(result.totalPages, 2);
  assert.equal(result.logs.length, 2);
  await assert.rejects(
    harness.service.listAuditLogs(harness.user, "0"),
    error => error.getStatus() === 400,
  );
  await assert.rejects(
    harness.service.listAuditLogs(harness.user, undefined, "101"),
    error => error.getStatus() === 400,
  );
});

test("audit log controller uses the authenticated session user", async () => {
  const sessionUser = createHarness("employee").user;
  let receivedUser;
  const controller = new AuditLogsController({
    listAuditLogs: async user => {
      receivedUser = user;
      return { logs: [] };
    },
  });
  await controller.listAuditLogs(
    {
      authenticated: { user: sessionUser },
      body: { userId: String(new Types.ObjectId()) },
    },
    "1",
    "20",
  );
  assert.equal(receivedUser, sessionUser);
});
