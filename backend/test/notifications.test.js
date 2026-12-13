const assert = require("node:assert/strict");
const test = require("node:test");
const { Types } = require("mongoose");
const { NotificationsController } = require("../dist/expenses/notifications.controller");
const { NotificationsService } = require("../dist/expenses/notifications.service");

function queryResult(value) {
  return {
    select() {
      return this;
    },
    exec: async () => value,
  };
}

function createHarness() {
  const organizationId = new Types.ObjectId();
  const otherOrganizationId = new Types.ObjectId();
  const userAId = new Types.ObjectId();
  const userBId = new Types.ObjectId();
  const userA = {
    _id: userAId,
    organizationId,
    role: "employee",
    isActive: true,
  };
  const userB = {
    _id: userBId,
    organizationId,
    role: "employee",
    isActive: true,
  };
  const userARequest = {
    id: String(userAId),
    role: "employee",
    name: "User A",
    email: "user-a@example.test",
  };
  const now = Date.now();
  const notifications = [
    {
      _id: new Types.ObjectId(),
      recipientId: userAId,
      organizationId,
      isRead: false,
      createdAt: new Date(now - 1000),
    },
    {
      _id: new Types.ObjectId(),
      recipientId: userAId,
      organizationId,
      isRead: true,
      createdAt: new Date(now - 2000),
    },
    {
      _id: new Types.ObjectId(),
      recipientId: userAId,
      organizationId: otherOrganizationId,
      isRead: false,
      createdAt: new Date(now),
    },
    {
      _id: new Types.ObjectId(),
      recipientId: userBId,
      organizationId,
      isRead: false,
      createdAt: new Date(now),
    },
  ];
  const matches = (item, filter) =>
    (!filter.recipientId ||
      String(item.recipientId) === String(filter.recipientId)) &&
    (!filter.organizationId ||
      String(item.organizationId) === String(filter.organizationId)) &&
    (filter.isRead === undefined || item.isRead === filter.isRead) &&
    (!filter._id || String(item._id) === String(filter._id));
  const notificationModel = {
    find(filter) {
      let skip = 0;
      let limit = notifications.length;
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
          notifications
            .filter(item => matches(item, filter))
            .sort((left, right) => right.createdAt - left.createdAt)
            .slice(skip, skip + limit),
      };
    },
    countDocuments: filter => ({
      exec: async () => notifications.filter(item => matches(item, filter)).length,
    }),
    findOneAndUpdate: (filter, update) => ({
      exec: async () => {
        const notification = notifications.find(item => matches(item, filter));
        if (notification) {
          Object.assign(notification, update.$set);
        }
        return notification || null;
      },
    }),
    updateMany: (filter, update) => ({
      exec: async () => {
        const unread = notifications.filter(item => matches(item, filter));
        for (const notification of unread) {
          Object.assign(notification, update.$set);
        }
        return { modifiedCount: unread.length };
      },
    }),
  };
  const userModel = {
    findById: id =>
      queryResult(
        [userA, userB].find(user => String(user._id) === String(id)) || null,
      ),
  };

  return {
    service: new NotificationsService(notificationModel, userModel),
    userA,
    userB,
    userARequest,
    notifications,
  };
}

test("notification APIs list, count and update only the session user's organization records", async () => {
  const harness = createHarness();
  const result = await harness.service.listMyNotifications(
    harness.userARequest,
    "1",
    "1",
  );
  assert.equal(result.notifications.length, 1);
  assert.equal(result.total, 2);
  assert.equal(result.totalPages, 2);
  assert.equal(
    String(result.notifications[0].organizationId),
    String(harness.userA.organizationId),
  );
  assert.equal(await harness.service.getMyUnreadCount(harness.userARequest), 1);

  const modifiedCount = await harness.service.markAllMyNotificationsAsRead(
    harness.userARequest,
  );
  assert.equal(modifiedCount, 1);
  assert.equal(
    harness.notifications.find(
      item => String(item.recipientId) === String(harness.userA._id) &&
        String(item.organizationId) === String(harness.userA.organizationId) &&
        !item.isRead,
    ),
    undefined,
  );
  assert.equal(
    harness.notifications.find(
      item => String(item.recipientId) === String(harness.userB._id),
    ).isRead,
    false,
  );
});

test("a user cannot read another user's notification", async () => {
  const harness = createHarness();
  const otherUserNotification = harness.notifications.find(
    item => String(item.recipientId) === String(harness.userB._id),
  );

  await assert.rejects(
    harness.service.markMyNotificationAsRead(
      harness.userARequest,
      String(otherUserNotification._id),
    ),
    error => error.getStatus() === 404,
  );
  assert.equal(otherUserNotification.isRead, false);
});

test("notification controller uses the authenticated session user, not request data", async () => {
  const sessionUser = {
    id: String(new Types.ObjectId()),
    role: "employee",
    name: "Session User",
    email: "session@example.test",
  };
  let receivedUser;
  const controller = new NotificationsController({
    listMyNotifications: async user => {
      receivedUser = user;
      return { notifications: [] };
    },
  });
  await controller.listMyNotifications(
    {
      authenticated: { user: sessionUser },
      body: { userId: String(new Types.ObjectId()) },
    },
    "1",
    "20",
  );
  assert.equal(receivedUser, sessionUser);
});
