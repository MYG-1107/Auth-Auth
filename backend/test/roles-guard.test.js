const assert = require("node:assert/strict");
const test = require("node:test");
const { Reflector } = require("@nestjs/core");
const { RolesGuard } = require("../dist/auth/roles.guard");
const { ExpensesController } = require("../dist/expenses/expenses.controller");

const guard = new RolesGuard(new Reflector());

function contextFor(method, role) {
  return {
    getHandler: () => ExpensesController.prototype[method],
    getClass: () => ExpensesController,
    switchToHttp: () => ({
      getRequest: () => ({ authenticated: role ? { user: { role } } : undefined }),
    }),
  };
}

const cases = {
  listApprovalQueue: ["manager", "finance", "admin"],
  approveExpense: ["manager", "finance", "admin"],
  escalateExpense: ["manager"],
  markExpensePaid: ["finance", "admin"],
  getFinanceDashboard: ["finance", "admin"],
  createExpense: ["employee", "manager", "finance", "admin"],
};

test("each route allows only its roles", () => {
  for (const [method, allowed] of Object.entries(cases)) {
    for (const role of ["employee", "manager", "finance", "admin"]) {
      const run = () => guard.canActivate(contextFor(method, role));
      if (allowed.includes(role)) {
        assert.equal(run(), true, `${role} should reach ${method}`);
      } else {
        assert.throws(run, { status: 403 }, `${role} should not reach ${method}`);
      }
    }
  }
});

test("a protected route rejects a request with no user", () => {
  assert.throws(() => guard.canActivate(contextFor("approveExpense")), { status: 403 });
});
