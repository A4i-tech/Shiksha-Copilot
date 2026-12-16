#!/usr/bin/env node
'use strict';

const mongoose = require('mongoose');
const CryptoJS = require('crypto-js');
const School = require('../models/school.model');
const ClassModel = require('../models/school.class.model');
const User = require('../models/user.model');
const { enableSchool } = require('./proactive-enable-school');

const TEACHER_ROLE_ID = new mongoose.Types.ObjectId('7368696b7368615f74636872');
const SCHOOL_ID = 990001;
const BOARD = 'BSE-TG';
const MEDIUM = 'english';
const WED = 3;
const THU = 4;
const PERIOD_START = { 1: '08:55', 2: '09:40', 3: '10:30', 4: '11:15', 5: '13:00', 6: '13:45' };
const PERIOD_MINUTES = 45;
const SECTIONS = [[6, 'C'], [7, 'A'], [8, 'A'], [8, 'B']];

const addMinutes = (hhmm, minutes) => {
  const [h, m] = hhmm.split(':').map(Number);
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const slot = (dayOfWeek, period, cls, section, subject) => ({
  dayOfWeek, period, fromTime: PERIOD_START[period], toTime: addMinutes(PERIOD_START[period], PERIOD_MINUTES),
  class: cls, section, subject,
});

const item = (cls, section, subject, name) => ({ board: BOARD, medium: MEDIUM, class: cls, section, subject, name, sem: 0 });

const CAST = [
  {
    name: 'Lakshmi', phone: '9000000899',
    classes: [item(7, 'A', 'science', 'Science'), item(8, 'A', 'physics', 'Physics'),
      item(8, 'B', 'physics', 'Physics'), item(8, 'B', 'science', 'Science')],
    timetable: [slot(WED, 2, 8, 'B', 'Science'), slot(WED, 4, 8, 'A', 'Physics'),
      slot(THU, 3, 8, 'B', 'Science'), slot(THU, 5, 7, 'A', 'Science')],
  },
  {
    name: 'Ravi', phone: '9000000898',
    classes: [item(6, 'C', 'science', 'Science')],
    timetable: [slot(THU, 5, 6, 'C', 'Science')],
  },
  {
    name: 'Meena', phone: '9000000897',
    classes: [item(8, 'A', 'maths', 'Maths')],
    timetable: [slot(THU, 5, 8, 'A', 'Maths')],
  },
];

const MEENA_BUSY_SLOT = slot(THU, 3, 8, 'A', 'Maths');

async function ensureSchool() {
  const school = await School.findOne({ schoolId: SCHOOL_ID });
  if (school) return school;
  return School.create({
    schoolId: SCHOOL_ID, name: 'Agentic Demo School', boards: [BOARD], mediums: [MEDIUM],
    state: 'Telangana', zone: 'Demo Zone', district: 'Demo District', block: 'Demo Block', type: 'urban',
  });
}

async function ensureSections(school) {
  let classDoc = await ClassModel.findOne({ schoolId: school._id, medium: MEDIUM, board: BOARD });
  if (!classDoc) {
    const year = new Date().getUTCFullYear();
    classDoc = await ClassModel.create({
      board: BOARD, medium: MEDIUM, start: year, end: year + 1, schoolId: school._id, classDetails: [],
    });
  }
  const missing = SECTIONS.filter(([standard, section]) =>
    !classDoc.classDetails.some((d) => d.standard === standard && d.section === section));
  if (missing.length) {
    await ClassModel.updateOne({ _id: classDoc._id }, {
      $push: {
        classDetails: {
          $each: missing.map(([standard, section]) => ({
            section, standard, boysStrength: 20, girlsStrength: 20, totalStrength: 40,
          })),
        },
      },
    });
  }
}

async function upsertTeacher(school, cast, pin, pinSecret, now) {
  let user = await User.findOne({ 'identity.phone': cast.phone });
  if (!user) {
    user = await User.create({
      identity: { name: cast.name, phone: cast.phone },
      roles: [{ role: TEACHER_ROLE_ID, dep: school._id }],
      isLoginAllowed: true,
      loginAttempts: [],
    });
  }
  await User.updateOne({ _id: user._id }, {
    $set: {
      roles: [{ role: TEACHER_ROLE_ID, dep: school._id }],
      otp: CryptoJS.AES.encrypt(pin, pinSecret).toString(),
      'profiles.teacher.classes': cast.classes,
      'profiles.teacher.timetable': cast.timetable,
      'profiles.teacher.timetableSource': 'seed',
      'profiles.teacher.timetableUpdatedAt': now,
    },
  });
  return user;
}

async function seedDemo({ meenaBusy, pin, pinSecret }) {
  const now = new Date();
  const school = await ensureSchool();
  await ensureSections(school);
  const teachers = [];
  for (const cast of CAST) {
    const timetable = cast.name === 'Meena' && meenaBusy
      ? [...cast.timetable, MEENA_BUSY_SLOT]
      : cast.timetable;
    teachers.push(await upsertTeacher(school, { ...cast, timetable }, pin, pinSecret, now));
  }
  const config = await enableSchool(school._id);
  return {
    schoolId: SCHOOL_ID,
    schoolObjectId: String(school._id),
    teachers: teachers.map((t, i) => ({ name: CAST[i].name, id: String(t._id) })),
    meenaBusy: Boolean(meenaBusy),
    proactiveEnabled: config.enabled,
  };
}

async function main() {
  const argv = process.argv.slice(2);
  require('dotenv').config();
  const fail = (message) => {
    console.error(message);
    process.exit(1);
  };

  if (process.env.NODE_ENV === 'production' && !argv.includes('--force')) {
    fail('Refusing to seed NODE_ENV=production. Pass --force to seed anyway.');
  }
  const MONGO_URL = process.env.MONGO_URL;
  if (!MONGO_URL) fail('MONGO_URL env var is required. Set it in .env or the shell, then run again.');
  const pin = process.env.DEMO_TEACHER_PIN;
  if (!/^\d{4}$/.test(pin || '')) fail('DEMO_TEACHER_PIN must be exactly 4 digits. Set a 4-digit PIN, then run again.');
  const pinSecret = process.env.PIN_SECRET_KEY;
  if (!pinSecret) fail('Missing env var PIN_SECRET_KEY. Set it in .env or the shell, then run again.');

  await mongoose.connect(MONGO_URL);
  try {
    const summary = await seedDemo({ meenaBusy: argv.includes('--meena-busy'), pin, pinSecret });
    console.log(JSON.stringify(summary, null, 2));
  } catch (err) {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) main();

module.exports = { seedDemo, CAST };
