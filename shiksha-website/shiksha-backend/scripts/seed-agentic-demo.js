#!/usr/bin/env node
'use strict';

require('dotenv').config();
const mongoose = require('mongoose');
const CryptoJS = require('crypto-js');
const School = require('../models/school.model');
const ClassModel = require('../models/school.class.model');
const MasterSubject = require('../models/master.subject.model');
const Chapter = require('../models/chapter.model');
const User = require('../models/user.model');
const Schedule = require('../models/schedule.model');
const { CONTENT_STATUS } = require('../constants/content-status');

const DAY_MS = 86400000;
const TEACHER_ROLE_ID = new mongoose.Types.ObjectId('7368696b7368615f74636872');
const BOARD = 'BSE-TG';
const MEDIUM = 'english';

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
  fail('Refusing to seed NODE_ENV=production. Pass --force to seed anyway.');
}

const MONGO_URL = process.env.MONGO_URL;
if (!MONGO_URL) fail('MONGO_URL env var is required');

const missingEnv = ['DEMO_TEACHER_PHONE', 'DEMO_TEACHER_PIN', 'PIN_SECRET_KEY'].find((name) => !process.env[name]);
if (missingEnv) fail(`Missing env var ${missingEnv}. Set it in .env or the shell, then run again.`);

const PIN = process.env.DEMO_TEACHER_PIN;
if (!/^\d{4}$/.test(PIN)) fail('DEMO_TEACHER_PIN must be exactly 4 digits. Set a 4-digit PIN, then run again.');

const schoolId = Number(process.env.DEMO_SCHOOL_ID || 990001);
if (!Number.isInteger(schoolId)) fail('DEMO_SCHOOL_ID must be a whole number. Fix it, then run again.');

function resolveWednesday() {
  const i = process.argv.indexOf('--week-of');
  let anchor;
  if (i === -1) {
    const now = new Date();
    anchor = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  } else {
    const raw = process.argv[i + 1] || '';
    const t = Date.parse(`${raw}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== raw) {
      fail('--week-of must be a real date in YYYY-MM-DD form, for example 2026-12-07. Fix it, then run again.');
    }
    anchor = t;
  }
  const daysFromMonday = (new Date(anchor).getUTCDay() + 6) % 7;
  return new Date(anchor - daysFromMonday * DAY_MS + 2 * DAY_MS);
}

// subject is the master subject key. name is the display name. sem is the stored value.
// BSE-TG class 7 keeps integrated Science. Class 8 splits into Physics and Biology.
const TEACHER_CLASSES = [
  {
    board: BOARD, class: 7, medium: MEDIUM, subject: 'science', name: 'Science', sem: 0, section: 'A',
    boysStrength: 18, girlsStrength: 17, room: { projector: false, ifpPanel: false, power: 'reliable' },
  },
  {
    board: BOARD, class: 8, medium: MEDIUM, subject: 'physics', name: 'Physics', sem: 0, section: 'A',
    boysStrength: 19, girlsStrength: 16, room: { projector: true, ifpPanel: false, power: 'reliable' },
  },
  {
    board: BOARD, class: 8, medium: MEDIUM, subject: 'physics', name: 'Physics', sem: 0, section: 'B',
    boysStrength: 18, girlsStrength: 17, room: { power: 'intermittent' },
  },
];

// slot subject must equal the class item name (T1-18)
const TEACHER_TIMETABLE = [
  { dayOfWeek: 3, period: 2, fromTime: '09:40', toTime: '10:25', class: 8, section: 'B', subject: 'Physics' },
  { dayOfWeek: 3, period: 4, fromTime: '11:15', toTime: '12:00', class: 8, section: 'A', subject: 'Physics' },
  { dayOfWeek: 3, period: 6, fromTime: '13:45', toTime: '14:30', class: 7, section: 'A', subject: 'Science' },
  { dayOfWeek: 4, period: 3, fromTime: '10:25', toTime: '11:10', class: 8, section: 'B', subject: 'Physics' },
];

async function seed() {
  await mongoose.connect(MONGO_URL);
  const now = new Date();
  const wednesday = resolveWednesday();
  const created = { school: false, class: false, subject: false, chapter: false, teacher: false, schedule: false };

  let school = await School.findOne({ schoolId });
  if (!school) {
    school = await School.create({
      schoolId, name: 'Agentic Demo School', boards: [BOARD], mediums: [MEDIUM],
      state: 'Telangana', zone: 'Demo Zone', district: 'Demo District', block: 'Demo Block', type: 'urban',
    });
    created.school = true;
  }

  let classDoc = await ClassModel.findOne({ schoolId: school._id, medium: MEDIUM, board: BOARD });
  if (!classDoc) {
    classDoc = await ClassModel.create({
      board: BOARD, medium: MEDIUM, start: now.getFullYear(), end: now.getFullYear() + 1, schoolId: school._id,
      classDetails: [6, 7, 8].map((standard) => ({ section: 'A', standard, boysStrength: 20, girlsStrength: 20, totalStrength: 40 })),
    });
    created.class = true;
  }

  const subjects = {};
  for (const { subject: key, name, sem } of TEACHER_CLASSES) {
    if (subjects[key]) continue;
    let subject = await MasterSubject.findOne({ subjectName: key, boards: BOARD });
    if (!subject) {
      subject = await MasterSubject.create({ subjectName: key, name, sem, boards: [BOARD] });
      created.subject = true;
    }
    subjects[key] = subject;
  }

  let chapter = await Chapter.findOne({
    topics: /force/i, standard: 8, medium: MEDIUM, board: BOARD, subjectId: subjects.physics._id, isDeleted: false,
  });
  if (!chapter) {
    chapter = await Chapter.create({
      subjectId: subjects.physics._id, topics: 'Force', standard: 8, medium: MEDIUM, board: BOARD, isDeleted: false,
      status: CONTENT_STATUS.APPROVED, orderNumber: 1, isGrammar: false, learningOutcomes: [],
    });
    created.chapter = true;
  }

  const phone = process.env.DEMO_TEACHER_PHONE.trim();
  let teacher = await User.findOne({ 'identity.phone': phone });
  if (!teacher) {
    teacher = await User.create({
      identity: { name: 'Lakshmi', phone },
      roles: [{ role: TEACHER_ROLE_ID, dep: school._id }],
      isLoginAllowed: true,
      loginAttempts: [],
    });
    created.teacher = true;
  }
  await User.updateOne({ _id: teacher._id }, {
    $set: {
      otp: CryptoJS.AES.encrypt(PIN, process.env.PIN_SECRET_KEY).toString(),
      'profiles.teacher.classes': TEACHER_CLASSES,
      'profiles.teacher.timetable': TEACHER_TIMETABLE,
      'profiles.teacher.timetableSource': 'seed',
      'profiles.teacher.timetableUpdatedAt': now,
    },
  });

  const scheduleFields = {
    subject: 'Physics', schoolId: school._id, scheduleType: 'regular',
    class: 8, section: 'B', medium: MEDIUM, board: BOARD, topic: chapter.topics,
    scheduleDateTime: [{ date: wednesday, fromTime: '09:40', toTime: '10:25', period: 2 }],
  };
  let schedule = await Schedule.findOne({ teacherId: teacher._id, class: 8, section: 'B', 'scheduleDateTime.date': wednesday });
  if (!schedule) {
    schedule = await Schedule.create({ teacherId: teacher._id, ...scheduleFields });
    created.schedule = true;
  } else {
    await Schedule.updateOne({ _id: schedule._id }, { $set: scheduleFields });
  }

  console.log(JSON.stringify({
    schoolId,
    schoolObjectId: school._id,
    classId: classDoc._id,
    subjectIds: Object.fromEntries(Object.entries(subjects).map(([key, subject]) => [key, subject._id])),
    chapterId: chapter._id,
    teacherId: teacher._id,
    scheduleId: schedule._id,
    created,
  }, null, 2));
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
