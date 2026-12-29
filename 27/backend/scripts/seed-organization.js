const fs = require('node:fs');
const mongoose = require('mongoose');

// Usage (from backend/):
//   node scripts/seed-organization.js <adminEmail> <managerEmail>
// Safe to run more than once.

if (!process.env.MONGODB_URI && fs.existsSync('.env')) {
  process.loadEnvFile('.env');
}

async function seedOrganization() {
  const [adminEmail, managerEmail] = process.argv
    .slice(2)
    .map((email) => email.trim().toLowerCase());

  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI must be configured.');
  }
  if (!adminEmail || !managerEmail || adminEmail === managerEmail) {
    throw new Error('Pass two different emails: <adminEmail> <managerEmail>.');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  const users = mongoose.connection.collection('users');
  const organizations = mongoose.connection.collection('organizations');

  // Check both accounts before changing anything.
  const admin = await users.findOne({ email: adminEmail });
  const manager = await users.findOne({ email: managerEmail });
  for (const [email, user] of [[adminEmail, admin], [managerEmail, manager]]) {
    if (!user) throw new Error(`No user with email ${email}. Sign up first.`);
    if (user.isActive === false) throw new Error(`User ${email} is inactive.`);
  }

  const now = new Date();
  const organization = await organizations.findOneAndUpdate(
    { slug: 'default-org' },
    {
      $set: { defaultCurrency: 'INR', updatedAt: now },
      $setOnInsert: { name: 'Default Organization', isActive: true, createdAt: now },
    },
    { upsert: true, returnDocument: 'after' },
  );

  // { field: null } matches both a missing field and an explicit null.
  const joined = await users.updateMany(
    { organizationId: null },
    { $set: { organizationId: organization._id, updatedAt: now } },
  );

  await users.updateOne({ _id: admin._id }, { $set: { role: 'admin', updatedAt: now } });
  await users.updateOne(
    { _id: manager._id },
    {
      $set: {
        role: 'manager',
        approvalLimit: manager.approvalLimit ?? 10_000,
        approvalLimitCurrency: manager.approvalLimitCurrency || 'INR',
        updatedAt: now,
      },
    },
  );

  const assigned = await users.updateMany(
    { role: 'employee', organizationId: organization._id, managerId: null },
    { $set: { managerId: manager._id, updatedAt: now } },
  );

  console.log(`Organization: ${organization.name} (${organization.defaultCurrency})`);
  console.log(`Users added to organization: ${joined.modifiedCount}`);
  console.log(`Admin: ${adminEmail}`);
  console.log(`Manager: ${managerEmail}`);
  console.log(`Employees assigned to manager: ${assigned.modifiedCount}`);
}

seedOrganization()
  .catch((error) => {
    console.error('Seeding failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
