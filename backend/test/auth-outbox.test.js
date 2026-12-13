const assert = require("node:assert/strict");
const test = require("node:test");
const { Types } = require("mongoose");
const { AuthService } = require("../dist/auth/auth.service");
const {
  EmailOutboxUnavailableError,
} = require("../dist/email/email-outbox.service");

function createAuthService() {
  const account = {
    _id: new Types.ObjectId(),
    name: "Test Employee",
    email: "employee@example.test",
    isActive: true,
    isEmailVerified: true,
  };
  let accountExists = false;
  const users = {
    exists: async () => accountExists,
    create: async values => ({ ...values, _id: account._id }),
    findOne: async () => (accountExists ? account : null),
  };
  const verificationTokens = {
    deleteMany: async () => ({ deletedCount: 0 }),
    create: async values => values,
  };
  const passwordResetTokens = {
    deleteMany: async () => ({ deletedCount: 0 }),
    create: async values => values,
  };
  const emailOutbox = {
    sendVerificationEmail: async () => {
      throw new EmailOutboxUnavailableError();
    },
    sendPasswordResetEmail: async () => {
      throw new EmailOutboxUnavailableError();
    },
  };
  const service = new AuthService(
    users,
    verificationTokens,
    passwordResetTokens,
    {},
    emailOutbox,
    { getOrThrow: () => "http://localhost:5500" },
  );
  service.logger.warn = () => {};

  return {
    service,
    setAccountExists: value => {
      accountExists = value;
    },
  };
}

test("signup and forgot-password stay generic when outbox persistence fails", async () => {
  const harness = createAuthService();

  const newAccountResponse = await harness.service.register({
    name: "Test Employee",
    email: "employee@example.test",
    password: "A-Long-Test-Password-123!",
    confirmPassword: "A-Long-Test-Password-123!",
  });
  harness.setAccountExists(true);
  const existingAccountResponse = await harness.service.register({
    name: "Test Employee",
    email: "employee@example.test",
    password: "A-Long-Test-Password-123!",
    confirmPassword: "A-Long-Test-Password-123!",
  });
  assert.deepEqual(newAccountResponse, existingAccountResponse);

  const knownAccountResponse = await harness.service.forgotPassword({
    email: "employee@example.test",
  });
  harness.setAccountExists(false);
  const unknownAccountResponse = await harness.service.forgotPassword({
    email: "employee@example.test",
  });
  assert.deepEqual(knownAccountResponse, unknownAccountResponse);
});
