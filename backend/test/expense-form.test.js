const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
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

function createExpenseService(expense) {
  const organization = { _id: new Types.ObjectId(), defaultCurrency: "INR" };
  const manager = { _id: new Types.ObjectId() };
  const history = [];
  const audits = [];
  const organizationModel = {
    findOne: () => queryResult(organization),
    create: async () => organization,
  };
  const expenseModel = {
    create: async values => {
      const saved = { ...values };
      return saved;
    },
    findById: () => queryResult(expense),
  };
  const historyModel = {
    create: async entry => {
      history.push(entry);
      return entry;
    },
  };
  const auditLogModel = {
    create: async entry => {
      audits.push(entry);
      return entry;
    },
  };
  const notificationModel = { create: async entry => entry };
  const userModel = {
    findById: () => queryResult({ managerId: manager._id }),
  };
  return {
    service: new ExpensesService(
      organizationModel,
      expenseModel,
      historyModel,
      auditLogModel,
      notificationModel,
      userModel,
    ),
    organization,
    history,
    audits,
  };
}

test("creates an expense with validated receipt metadata and custom fields", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "expensedesk-receipt-"));
  const harness = createExpenseService();
  harness.service.receiptStorageDir = tempDir;
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  try {
    const expense = await harness.service.createExpense(
      {
        id: new Types.ObjectId().toString(),
        name: "Test Employee",
        email: "employee@example.test",
        role: "employee",
      },
      {
        title: "Client travel",
        businessPurpose: "Visit client office",
        description: "Travel for an onsite meeting.",
        category: "Travel",
        amount: 1250,
        currency: "INR",
        expenseDate: "2026-12-10",
        expenseType: "reimbursable",
        reference: "INV-2026-10",
        vendor: "Example Hotel",
        supplierId: "supplier-17",
        quoteId: "quote-22",
        projectId: "project-9",
        customFields: [
          { key: "Cost center", type: "text", value: "CC-100" },
          { key: "Guest count", type: "number", value: "4" },
        ],
        status: "draft",
      },
      {
        originalname: "receipt.png",
        mimetype: "image/png",
        size: png.length,
        buffer: png,
      },
    );

    assert.equal(expense.status, "draft");
    assert.equal(expense.reference, "INV-2026-10");
    assert.equal(expense.expenseType, "reimbursable");
    assert.equal(expense.supplierId, "supplier-17");
    assert.equal(expense.quoteId, "quote-22");
    assert.equal(expense.projectId, "project-9");
    assert.equal(expense.customFields[1].value, 4);
    assert.equal(expense.receipt.mimeType, "image/png");
    assert.deepEqual(
      await fs.readFile(path.join(tempDir, ...expense.receipt.storageKey.split("/"))),
      png,
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("edits and resubmits an owned correction-requested expense with custom fields", async () => {
  const userId = new Types.ObjectId();
  const expense = {
    _id: new Types.ObjectId(),
    organizationId: new Types.ObjectId(),
    employeeId: userId,
    status: "correction_requested",
    title: "Old title",
    businessPurpose: "Old purpose",
    category: "Travel",
    amount: 100,
    currency: "INR",
    expenseDate: new Date("2026-12-01"),
    managerComments: "Add the missing reference.",
    correctionNote: "Add the missing reference.",
    customFields: [],
    save: async function save() {
      return this;
    },
  };
  const harness = createExpenseService(expense);
  const updated = await harness.service.editAndResubmitExpense(
    {
      id: userId.toString(),
      name: "Test Employee",
      email: "employee@example.test",
      role: "employee",
    },
    expense._id.toString(),
    {
      title: "Updated title",
      businessPurpose: "Updated purpose",
      reference: "REF-9",
      customFields: [{ key: "Trip code", type: "text", value: "TR-18" }],
      resubmitAs: "pending",
    },
  );

  assert.equal(updated.status, "pending");
  assert.equal(updated.title, "Updated title");
  assert.equal(updated.reference, "REF-9");
  assert.equal(updated.correctionNote, "");
  assert.deepEqual(updated.customFields, [
    { key: "Trip code", type: "text", value: "TR-18" },
  ]);
  assert.equal(harness.history[0].action, "resubmitted");
});

test("blocks editing approved, paid, and processed expenses", async () => {
  for (const status of ["approved", "paid", "processed"]) {
    const userId = new Types.ObjectId();
    const expense = {
      _id: new Types.ObjectId(),
      employeeId: userId,
      status,
    };
    const harness = createExpenseService(expense);
    await assert.rejects(
      harness.service.editAndResubmitExpense(
        {
          id: userId.toString(),
          name: "Test Employee",
          email: "employee@example.test",
          role: "employee",
        },
        expense._id.toString(),
        { title: "Not allowed" },
      ),
      error => error.getStatus() === 400 && /cannot be edited/i.test(error.message),
    );
  }
});
