const assert = require("node:assert/strict");
const test = require("node:test");
const { Types } = require("mongoose");
const { AdminService } = require("../dist/admin/admin.service");

const query = value => ({ sort() { return this; }, exec: async () => value });

function createHarness() {
  const org = new Types.ObjectId();
  const otherOrg = new Types.ObjectId();
  const makeUser = (role, organizationId, extra = {}) => {
    const user = { _id: new Types.ObjectId(), role, isActive: true, organizationId, ...extra };
    user.get = key => user[key];
    user.set = (key, value) => { user[key] = value; };
    user.save = async () => user;
    return user;
  };
  const admin = makeUser("admin", org);
  const manager = makeUser("manager", org);
  const employee = makeUser("employee", org, { managerId: manager._id });
  const newcomer = makeUser("employee", undefined);
  const outsider = makeUser("employee", otherOrg);
  const all = [admin, manager, employee, newcomer, outsider];
  const audits = [];
  const users = {
    findById: id => query(all.find(u => String(u._id) === String(id)) || null),
    countDocuments: filter =>
      query(all.filter(u => String(u.managerId) === String(filter.managerId)).length),
  };
  const service = new AdminService(
    users,
    { countDocuments: () => query(0) },
    { create: async entry => audits.push(entry) },
  );
  const actor = { id: String(admin._id), role: "admin" };
  return { org, service, actor, admin, manager, employee, newcomer, outsider, audits };
}

test("admin changes a role and it is audited", async () => {
  const h = createHarness();
  const result = await h.service.updateRole(h.actor, String(h.employee._id), "finance");
  assert.equal(result.role, "finance");
  assert.equal(h.audits[0].action, "role_changed");
});

test("admin adds a new sign-up by assigning a manager", async () => {
  const h = createHarness();
  const result = await h.service.assignManager(h.actor, String(h.newcomer._id), String(h.manager._id));
  assert.equal(result.organizationId, String(h.org));
  assert.equal(result.managerId, String(h.manager._id));
});

test("unsafe admin changes are rejected", async () => {
  const h = createHarness();
  const id = user => String(user._id);
  await assert.rejects(h.service.updateRole(h.actor, id(h.admin), "employee"), { status: 400 });
  await assert.rejects(h.service.updateRole(h.actor, id(h.manager), "employee"), { status: 409 });
  await assert.rejects(h.service.updateRole(h.actor, id(h.outsider), "admin"), { status: 404 });
  await assert.rejects(h.service.assignManager(h.actor, id(h.manager), id(h.manager)), { status: 400 });
  await assert.rejects(h.service.assignManager(h.actor, id(h.employee), id(h.newcomer)), { status: 400 });
  assert.equal(h.audits.length, 0);
});
