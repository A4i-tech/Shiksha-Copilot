#!/usr/bin/env node
'use strict';

require('dotenv').config();
const mongoose = require('mongoose');
const ProactiveSchoolConfig = require('../models/proactive.school.config.model');

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
  fail('Refusing to run in NODE_ENV=production. Pass --force to run anyway.');
}

const MONGO_URL = process.env.MONGO_URL;
if (!MONGO_URL) fail('MONGO_URL env var is required. Set it in .env or the shell, then run again.');

const schoolIdArg = process.argv[2];
if (!schoolIdArg) fail('Usage: node scripts/proactive-enable-school.js <schoolId>');
if (!mongoose.Types.ObjectId.isValid(schoolIdArg)) {
  fail('schoolId must be a 24-character ObjectId. Check the id, then run again.');
}

async function enable() {
  await mongoose.connect(MONGO_URL);
  const schoolId = new mongoose.Types.ObjectId(schoolIdArg);
  await ProactiveSchoolConfig.updateOne(
    { schoolId },
    { $set: { enabled: true }, $setOnInsert: { coverChannels: ['in_app'] } },
    { upsert: true }
  );
  const config = await ProactiveSchoolConfig.findOne({ schoolId });
  console.log(JSON.stringify({ schoolId: String(schoolId), enabled: config.enabled }));
  await mongoose.disconnect();
}

enable().catch((err) => {
  console.error('Enable school failed:', err.message);
  process.exit(1);
});
