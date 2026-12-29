const assert = require("node:assert/strict");
const test = require("node:test");
const { Types } = require("mongoose");
const { EmailOutboxService } = require("../dist/email/email-outbox.service");
const { ResendEmailService } = require("../dist/email/resend.service");

function queryResult(value) {
  return { exec: async () => value };
}

function createHarness(sendEmail) {
  const records = [];
  const logs = [];
  const model = {
    findOneAndUpdate(filter, update) {
      if (update.$setOnInsert) {
        let record = records.find(item => item.dedupeKey === filter.dedupeKey);
        if (!record) {
          record = {
            _id: new Types.ObjectId(),
            ...update.$setOnInsert,
          };
          records.push(record);
        }
        return queryResult(record);
      }

      const record = records
        .filter(
          item =>
            item.status === filter.status &&
            item.attemptCount < filter.attemptCount.$lt &&
            (item.nextRetryAt <= filter.$or[0].nextRetryAt.$lte ||
              (filter.$or[1].type.$in.includes(item.type) &&
                item.expiresAt <= filter.$or[1].expiresAt.$lte)),
        )
        .sort((left, right) => left.nextRetryAt - right.nextRetryAt)[0];
      if (!record) {
        return queryResult(null);
      }

      record.attemptCount += update.$inc.attemptCount;
      record.nextRetryAt = update.$set.nextRetryAt;
      return queryResult(record);
    },
    updateOne(filter, update) {
      return {
        exec: async () => {
          const record = records.find(
            item =>
              String(item._id) === String(filter._id) &&
              item.status === filter.status,
          );
          if (!record) {
            return { matchedCount: 0 };
          }
          Object.assign(record, update.$set);
          for (const key of Object.keys(update.$unset || {})) {
            delete record[key];
          }
          return { matchedCount: 1 };
        },
      };
    },
  };
  const resendEmailService = new ResendEmailService({
    getOrThrow: () => "test-api-key",
  });
  resendEmailService.resend.emails.send = sendEmail;
  resendEmailService.logger.error = message => logs.push(String(message));
  resendEmailService.logger.log = message => logs.push(String(message));
  const createService = sender => {
    const emailService = sender
      ? new ResendEmailService({ getOrThrow: () => "test-api-key" })
      : resendEmailService;
    if (sender) {
      emailService.resend.emails.send = sender;
    }
    emailService.logger.error = message => logs.push(String(message));
    emailService.logger.log = message => logs.push(String(message));
    const service = new EmailOutboxService(model, emailService);
    service.logger.warn = message => logs.push(String(message));
    service.logger.error = message => logs.push(String(message));
    return service;
  };
  const claimNext = now =>
    model
      .findOneAndUpdate(
        {
          status: "pending",
          attemptCount: { $lt: 5 },
          $or: [
            { nextRetryAt: { $lte: now } },
            {
              type: { $in: ["verification", "password_reset"] },
              expiresAt: { $lte: now },
            },
          ],
        },
        {
          $inc: { attemptCount: 1 },
          $set: { nextRetryAt: new Date(now.getTime() + 60_000) },
        },
        { new: true, sort: { nextRetryAt: 1, createdAt: 1 } },
      )
      .exec();

  return {
    records,
    logs,
    model,
    claimNext,
    createService,
    service: createService(),
  };
}

test("deduplicates queued email and retries using the same Resend idempotency key", async () => {
  const keys = [];
  let sendCount = 0;
  const link = "https://example.test/verify?token=secret-verification-token";
  const harness = createHarness(async (_payload, options) => {
    keys.push(options.idempotencyKey);
    sendCount += 1;
    if (sendCount === 1) {
      throw new Error(`temporary provider failure for ${link}`);
    }
    return { data: { id: "resend-message-id" }, error: null };
  });
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  const firstId = await harness.service.sendVerificationEmail(
    "EMPLOYEE@example.test",
    "Employee",
    link,
    expiresAt,
  );
  const duplicateId = await harness.service.sendVerificationEmail(
    "employee@example.test",
    "Employee",
    link,
    expiresAt,
  );
  assert.equal(firstId, duplicateId);
  assert.equal(harness.records.length, 1);
  assert.equal(harness.records[0].recipient, "employee@example.test");
  assert.equal(harness.records[0].type, "verification");
  assert.equal(harness.records[0].status, "pending");
  assert.equal(harness.records[0].attemptCount, 0);
  assert.equal(harness.records[0].data.verificationUrl, link);

  const firstAttemptAt = new Date();
  await harness.service.processDueEmails(firstAttemptAt);
  assert.equal(harness.records[0].attemptCount, 1);
  assert.equal(harness.records[0].status, "pending");
  assert.equal(harness.records[0].lastError, "Email delivery failed.");
  assert.equal(harness.records[0].lastError.includes(link), false);
  assert.equal(harness.logs.join("\n").includes(link), false);
  assert.ok(harness.records[0].nextRetryAt > firstAttemptAt);

  await harness.service.processDueEmails(
    new Date(harness.records[0].nextRetryAt.getTime() + 1),
  );
  assert.equal(harness.records[0].attemptCount, 2);
  assert.equal(harness.records[0].status, "sent");
  assert.equal(harness.records[0].data, undefined);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], firstId);
  assert.equal(keys[1], firstId);

  await harness.service.processDueEmails(new Date(Date.now() + 10_000_000));
  assert.equal(sendCount, 2);
});

test("new verification and password-reset links produce distinct outbox emails", async () => {
  let sendCount = 0;
  const harness = createHarness(async () => {
    sendCount += 1;
    return { data: { id: `resend-${sendCount}` }, error: null };
  });
  const verificationExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const resetExpiry = new Date(Date.now() + 30 * 60 * 1000);

  const firstVerification = await harness.service.sendVerificationEmail(
    "employee@example.test",
    "Employee",
    "https://example.test/verify?token=first",
    verificationExpiry,
  );
  const secondVerification = await harness.service.sendVerificationEmail(
    "employee@example.test",
    "Employee",
    "https://example.test/verify?token=second",
    verificationExpiry,
  );
  const firstReset = await harness.service.sendPasswordResetEmail(
    "employee@example.test",
    "Employee",
    "https://example.test/reset?token=first",
    resetExpiry,
  );
  const secondReset = await harness.service.sendPasswordResetEmail(
    "employee@example.test",
    "Employee",
    "https://example.test/reset?token=second",
    resetExpiry,
  );

  assert.notEqual(firstVerification, secondVerification);
  assert.notEqual(firstReset, secondReset);
  await harness.service.processDueEmails(new Date());
  assert.equal(sendCount, 4);
});

test("expense emails use an event id and escape user-entered HTML", async () => {
  const requests = [];
  const harness = createHarness(async (payload, options) => {
    requests.push({ payload, options });
    return { data: { id: "resend-expense-id" }, error: null };
  });
  const eventId = new Types.ObjectId().toString();
  const data = {
    actorName: '<img src=x onerror="alert(1)">',
    expenseTitle: 'Trip <script>alert("x")</script>',
  };
  const firstId = await harness.service.sendExpenseNotificationEmail(
    "employee@example.test",
    "expense_submitted",
    data,
    eventId,
  );
  const duplicateId = await harness.service.sendExpenseNotificationEmail(
    "employee@example.test",
    "expense_submitted",
    data,
    eventId,
  );
  assert.equal(firstId, duplicateId);
  await harness.service.processDueEmails(new Date());

  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.idempotencyKey, firstId);
  assert.match(requests[0].payload.html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(requests[0].payload.html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.equal(requests[0].payload.html.includes(data.actorName), false);
  assert.equal(requests[0].payload.html.includes(data.expenseTitle), false);
});

test("reclaims a pending email after a worker crashes and its lease expires", async () => {
  let sendCount = 0;
  const harness = createHarness(async () => {
    sendCount += 1;
    return { data: { id: "resend-message-id" }, error: null };
  });
  const id = await harness.service.sendWelcomeEmail(
    "employee@example.test",
    "Employee",
  );
  const firstClaimAt = new Date();
  const abandonedJob = await harness.claimNext(firstClaimAt);
  assert.equal(String(abandonedJob._id), id);
  assert.equal(abandonedJob.status, "pending");
  assert.equal(abandonedJob.attemptCount, 1);
  assert.equal(
    await harness.service.processDueEmails(
      new Date(abandonedJob.nextRetryAt.getTime() - 1),
    ),
    0,
  );
  assert.equal(sendCount, 0);

  await harness.service.processDueEmails(
    new Date(abandonedJob.nextRetryAt.getTime() + 1),
  );
  assert.equal(sendCount, 1);
  assert.equal(harness.records[0].status, "sent");
  assert.equal(harness.records[0].attemptCount, 2);
});

test("two workers cannot claim and send the same outbox item concurrently", async () => {
  let sendCount = 0;
  const send = async () => {
    sendCount += 1;
    return { data: { id: "resend-message-id" }, error: null };
  };
  const harness = createHarness(send);
  const secondWorker = harness.createService(send);
  await harness.service.sendWelcomeEmail("employee@example.test", "Employee");

  await Promise.all([
    harness.service.processDueEmails(new Date()),
    secondWorker.processDueEmails(new Date()),
  ]);
  assert.equal(sendCount, 1);
  assert.equal(harness.records[0].status, "sent");
});

test("does not deliver verification or reset links after expiration", async () => {
  let sendCount = 0;
  const harness = createHarness(async () => {
    sendCount += 1;
    throw new Error("provider unavailable");
  });
  const now = new Date(Date.now() + 100);
  const verificationExpiry = new Date(now.getTime() + 30_000);
  const resetExpiry = new Date(now.getTime() + 5_000);
  await harness.service.sendVerificationEmail(
    "employee@example.test",
    "Employee",
    "https://example.test/verify?token=verification-token",
    verificationExpiry,
  );
  await harness.service.sendPasswordResetEmail(
    "employee@example.test",
    "Employee",
    "https://example.test/reset?token=reset-token",
    resetExpiry,
  );

  await harness.service.processDueEmails(now);
  assert.equal(sendCount, 2);
  await harness.service.processDueEmails(
    new Date(verificationExpiry.getTime() + 1),
  );
  assert.equal(sendCount, 2);
  assert.equal(
    harness.records.every(record => record.status === "failed"),
    true,
  );
  assert.equal(
    harness.records.every(record => record.lastError === "Email link expired before delivery."),
    true,
  );
  assert.equal(harness.records.every(record => record.data === undefined), true);
});

test("marks an email failed after five attempts and does not retry it again", async () => {
  let sendCount = 0;
  const link = "https://example.test/reset?token=secret-reset-token";
  const harness = createHarness(async () => {
    sendCount += 1;
    throw new Error(`provider unavailable for ${link}`);
  });
  await harness.service.sendPasswordResetEmail(
    "employee@example.test",
    "Employee",
    link,
    new Date(Date.now() + 60 * 60 * 1000),
  );

  let now = new Date();
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await harness.service.processDueEmails(now);
    assert.equal(harness.records[0].attemptCount, attempt);
    if (attempt < 5) {
      assert.equal(harness.records[0].status, "pending");
      now = new Date(harness.records[0].nextRetryAt.getTime() + 1);
    }
  }

  assert.equal(harness.records[0].status, "failed");
  assert.equal(harness.records[0].lastError, "Email delivery failed.");
  assert.equal(harness.records[0].nextRetryAt, undefined);
  assert.equal(harness.records[0].data, undefined);
  assert.equal(harness.records[0].lastError.includes(link), false);
  assert.equal(harness.logs.join("\n").includes(link), false);
  await harness.service.processDueEmails(new Date(Date.now() + 10_000_000));
  assert.equal(sendCount, 5);
});
