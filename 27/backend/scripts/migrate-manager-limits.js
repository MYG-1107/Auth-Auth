const fs = require('node:fs');
const mongoose = require('mongoose');

if (!process.env.MONGODB_URI && fs.existsSync('.env')) {
  process.loadEnvFile('.env');
}

async function migrateManagerLimits() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI must be configured before migrating manager limits.');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  const users = mongoose.connection.collection('users');
  const [limitResult, currencyResult] = await Promise.all([
    users.updateMany(
      { role: 'manager', $or: [{ approvalLimit: { $exists: false } }, { approvalLimit: null }] },
      { $set: { approvalLimit: 10_000 } },
    ),
    users.updateMany(
      {
        role: 'manager',
        $or: [
          { approvalLimitCurrency: { $exists: false } },
          { approvalLimitCurrency: null },
        ],
      },
      { $set: { approvalLimitCurrency: 'INR' } },
    ),
  ]);

  console.log(
    `Manager limit migration complete: ${limitResult.modifiedCount} limits and ${currencyResult.modifiedCount} currencies updated.`,
  );
}

migrateManagerLimits()
  .catch((error) => {
    console.error('Manager limit migration failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
