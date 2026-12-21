jest.mock('../../../middlewares/auth.js', () => ({
  isAuthenticated: (req, res, next) => {
    req.user = global.testUser;
    next();
  },
}));
jest.mock('../../../aggregation/user.aggregation', () => ({ getClasswithGroupedSubjects: jest.fn() }));
jest.mock('../../../models/school.class.model', () => ({ find: jest.fn() }));

const express = require('express');
const request = require('supertest');
const userAggregation = require('../../../aggregation/user.aggregation');
const SchoolClass = require('../../../models/school.class.model');
const { sectionId } = require('../../../helper/section.helper');

const teacherUser = {
  _id: 'teacher-1',
  roles: [{ role: { scopeType: 'SCHOOL' }, dep: 'school-1' }],
  profiles: { teacher: { facilities: [{ type: 'Lab' }] } },
};

describe('GET /api/teacher/class-profile', () => {
  let app;

  beforeEach(() => {
    global.testUser = teacherUser;
    userAggregation.getClasswithGroupedSubjects.mockReset();
    SchoolClass.find.mockReturnValue({ lean: () => Promise.resolve([]) });
    app = express();
    app.use('/api', require('../../../routes/class.profile.routes.js'));
  });

  it('returns one entry per section, including two sections of the same class', async () => {
    userAggregation.getClasswithGroupedSubjects.mockResolvedValue([
      {
        name: 'Maths', board: 'CBSE', medium: 'English', class: 8, section: 'A',
        subjects: [{ subjectName: 'Maths', sem: 1 }],
        room: { projector: true, ifpPanel: false, power: 'reliable' },
        boysStrength: 20, girlsStrength: 15,
      },
      {
        name: 'Science', board: 'CBSE', medium: 'English', class: 8, section: 'B',
        subjects: [{ subjectName: 'Science', sem: 2 }],
        room: null,
        boysStrength: 18, girlsStrength: 17,
      },
    ]);

    const res = await request(app).get('/api/teacher/class-profile');

    expect(res.status).toBe(200);
    expect(res.body.data.teacherId).toBe('teacher-1');
    expect(res.body.data.schoolId).toBe('school-1');
    expect(res.body.data.classes).toEqual([
      {
        sectionId: sectionId('school-1', 'CBSE', 'English', 8, 'A', 'Maths'),
        board: 'CBSE', medium: 'English', class: 8, section: 'A',
        subject: 'Maths', subjects: [{ key: 'Maths', sem: 1 }],
        strength: { boys: 20, girls: 15, total: 35 },
        abilitySpread: null,
        room: { projector: true, ifpPanel: false, power: 'reliable' },
        facilities: [{ type: 'Lab' }],
      },
      {
        sectionId: sectionId('school-1', 'CBSE', 'English', 8, 'B', 'Science'),
        board: 'CBSE', medium: 'English', class: 8, section: 'B',
        subject: 'Science', subjects: [{ key: 'Science', sem: 2 }],
        strength: { boys: 18, girls: 17, total: 35 },
        abilitySpread: null,
        room: null,
        facilities: [{ type: 'Lab' }],
      },
    ]);
    expect(userAggregation.getClasswithGroupedSubjects).toHaveBeenCalledWith('teacher-1');
  });

  it('returns every sem of a class group in subjects', async () => {
    userAggregation.getClasswithGroupedSubjects.mockResolvedValue([
      {
        name: 'English 2', board: 'CBSE', medium: 'English', class: 2, section: 'A',
        subjects: [{ subjectName: 'english 2_1', sem: 1 }, { subjectName: 'english 2_2', sem: 2 }],
        room: null,
        boysStrength: null, girlsStrength: null,
      },
    ]);

    const res = await request(app).get('/api/teacher/class-profile');

    expect(res.body.data.classes[0].subject).toBe('English 2');
    expect(res.body.data.classes[0].subjects).toEqual([
      { key: 'english 2_1', sem: 1 },
      { key: 'english 2_2', sem: 2 },
    ]);
    expect(res.body.data.classes[0]).not.toHaveProperty('sem');
  });

  it('falls back to the school class record when the teacher item has no strength', async () => {
    SchoolClass.find.mockReturnValue({ lean: () => Promise.resolve([{ board: 'CBSE', medium: 'English', classDetails: [{ standard: 6, section: 'A', boysStrength: 4, girlsStrength: 5 }] }]) });
    userAggregation.getClasswithGroupedSubjects.mockResolvedValue([{ board: 'CBSE', medium: 'English', class: 6, section: 'A', subjects: [], room: null }]);

    const res = await request(app).get('/api/teacher/class-profile');

    expect(res.body.data.classes[0].strength).toEqual({ boys: 4, girls: 5, total: 9 });
  });

  it('returns null boys, girls and total when strength is missing', async () => {
    userAggregation.getClasswithGroupedSubjects.mockResolvedValue([
      {
        board: 'CBSE', medium: 'English', class: 6, section: 'A',
        subjects: [{ subjectName: 'Maths', sem: 1 }],
        room: null,
        boysStrength: null, girlsStrength: null,
      },
    ]);

    const res = await request(app).get('/api/teacher/class-profile');

    expect(res.body.data.classes[0].strength).toEqual({ boys: null, girls: null, total: null });
  });

  it('returns an empty class list for a user without a teacher profile', async () => {
    global.testUser = { _id: 'admin-1', roles: [], profiles: {} };

    const res = await request(app).get('/api/teacher/class-profile');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ teacherId: null, schoolId: null, classes: [] });
    expect(userAggregation.getClasswithGroupedSubjects).not.toHaveBeenCalled();
  });
});
