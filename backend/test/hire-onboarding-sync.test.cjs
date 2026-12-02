const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ApplicationsService,
  resolveHireJoinAndDueDates,
} = require('../dist/modules/applications/applications.service.js');
const { Application, ApplicationStatus } = require('../dist/entities/application.entity.js');
const { Department } = require('../dist/entities/department.entity.js');
const { Job, JobStatus } = require('../dist/entities/job.entity.js');
const { Offer, OfferStatus } = require('../dist/entities/offer.entity.js');
const { Interview, InterviewResult } = require('../dist/entities/interview.entity.js');
const { User, UserRole } = require('../dist/entities/user.entity.js');
const { OnboardingTask } = require('../dist/entities/onboarding-task.entity.js');
const { TrainingCourse, TrainingCourseType } = require('../dist/entities/training-course.entity.js');
const { EmployeeTraining, TrainingStatus } = require('../dist/entities/employee-training.entity.js');

function createHireFixture({
  departmentManagerId = 30,
  offerStartDate = '2026-12-01',
  withOffer = true,
  courses = [
    { id: 1, title: 'An toàn thông tin', type: TrainingCourseType.MANDATORY, isArchived: false },
    { id: 2, title: 'Văn hóa doanh nghiệp', type: TrainingCourseType.MANDATORY, isArchived: false },
    { id: 3, title: 'Khóa học cũ', type: TrainingCourseType.MANDATORY, isArchived: true },
    { id: 4, title: 'Kỹ năng mềm', type: TrainingCourseType.SOFT_SKILL, isArchived: false },
  ],
} = {}) {
  const savedUsers = [];
  const savedTasks = [];
  const savedTrainings = [];
  const job = {
    id: 10,
    title: 'Backend Engineer',
    departmentId: 5,
    status: JobStatus.OPEN,
    headcount: 3,
    deadline: '2099-12-31',
    updatedAt: new Date('2026-11-20T00:00:00Z'),
  };
  const app = {
    id: 101,
    jobId: 10,
    candidateName: 'Nguyễn Minh Khoa',
    candidateEmail: 'khoa.nguyen@example.test',
    candidatePhone: '0901234567',
    status: withOffer ? ApplicationStatus.OFFERED : ApplicationStatus.INTERVIEWING,
    hiredUserId: null,
    updatedAt: new Date('2026-11-20T00:00:00Z'),
  };

  const manager = {
    getRepository: (entity) => {
      if (entity === Application) {
        return {
          findOne: async () => app,
          save: async (row) => Object.assign(app, row),
          countBy: async ({ status }) => (status === ApplicationStatus.HIRED && app.status === ApplicationStatus.HIRED ? 1 : 0),
        };
      }
      if (entity === Job) {
        return {
          findOneBy: async () => job,
          findOne: async () => job,
          save: async (row) => Object.assign(job, row),
        };
      }
      if (entity === Department) {
        return {
          findOneBy: async () => ({ id: 5, name: 'Kỹ thuật', managerId: departmentManagerId }),
        };
      }
      if (entity === Offer) {
        return {
          findOne: async () =>
            withOffer
              ? {
                  id: 77,
                  applicationId: app.id,
                  version: 1,
                  status: OfferStatus.ACCEPTED,
                  startDate: offerStartDate,
                }
              : null,
        };
      }
      if (entity === Interview) {
        return {
          findOne: async () => ({ id: 55, round: 1, result: InterviewResult.PASSED }),
        };
      }
      if (entity === User) {
        return {
          findOneBy: async (where) => {
            if (where.id) return savedUsers.find((u) => u.id === where.id) || null;
            if (where.email) return savedUsers.find((u) => u.email === where.email) || null;
            return null;
          },
          create: (value) => ({ ...value }),
          save: async (value) => {
            const record = { ...value, id: 500 + savedUsers.length + 1 };
            savedUsers.push(record);
            return record;
          },
        };
      }
      if (entity === OnboardingTask) {
        return {
          create: (value) => ({ ...value }),
          save: async (rows) => {
            savedTasks.push(...rows);
            return rows;
          },
          countBy: async ({ userId }) => savedTasks.filter((t) => t.userId === userId).length,
        };
      }
      if (entity === TrainingCourse) {
        return {
          find: async ({ where }) =>
            courses.filter((course) =>
              Object.entries(where).every(([key, value]) => course[key] === value),
            ),
        };
      }
      if (entity === EmployeeTraining) {
        return {
          create: (value) => ({ ...value }),
          save: async (rows) => {
            savedTrainings.push(...rows);
            return rows;
          },
          countBy: async ({ userId }) => savedTrainings.filter((t) => t.userId === userId).length,
        };
      }
      throw new Error('Unexpected repository: ' + entity?.name);
    },
  };

  const db = { transaction: async (fn) => fn(manager) };
  const n8n = {
    triggerEmployeeHired: async () => true,
    triggerJobsChanged: async () => true,
  };
  const service = new ApplicationsService({}, db, {}, {}, n8n, {}, { get: () => '' }, {}, {});
  const hrActor = { id: 2, role: UserRole.HR, departmentId: 5 };
  return { service, hrActor, app, savedUsers, savedTasks, savedTrainings };
}

test('SCRUM-22: resolveHireJoinAndDueDates calculates joinedDate and 30-day Vietnam dueAt across timezones', () => {
  const originalTz = process.env.TZ;
  try {
    for (const tz of ['UTC', 'Asia/Ho_Chi_Minh', 'America/Los_Angeles']) {
      process.env.TZ = tz;

      // With explicit Offer startDate (including leap year 2028)
      const fromOffer = resolveHireJoinAndDueDates('2028-02-01', new Date('2028-01-15T10:00:00Z'));
      assert.equal(fromOffer.joinedDateKey, '2028-02-01', tz);
      assert.equal(fromOffer.joinedDate.toISOString().slice(0, 10), '2028-02-01', tz);
      assert.equal(fromOffer.mandatoryDueAt.toISOString(), '2028-03-02T16:59:59.000Z', tz);
      assert.equal(fromOffer.mandatoryDueAt.getMilliseconds(), 0, tz);

      // Without Offer: uses Vietnam calendar day (2026-12-31T17:00:00Z = 2027-01-01 00:00:00 +07:00)
      const fromNow = resolveHireJoinAndDueDates(null, new Date('2026-12-31T17:00:00Z'));
      assert.equal(fromNow.joinedDateKey, '2027-01-01', tz);
      assert.equal(fromNow.joinedDate.toISOString().slice(0, 10), '2027-01-01', tz);
      assert.equal(fromNow.mandatoryDueAt.toISOString(), '2027-01-31T16:59:59.000Z', tz);
    }
  } finally {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  }
});

test('SCRUM-22: hireCandidate assigns department managerId, Offer startDate joinedDate, and active MANDATORY courses with 30-day dueAt', async () => {
  const fixture = createHireFixture({
    departmentManagerId: 42,
    offerStartDate: '2026-12-01',
    withOffer: true,
  });

  const receipt = await fixture.service.hireCandidate(101, fixture.hrActor);

  assert.equal(receipt.success, true);
  assert.equal(receipt.alreadyHired, false);
  assert.equal(receipt.onboardingTasksCount, 5);
  assert.equal(receipt.mandatoryCoursesAssignedCount, 2);

  assert.equal(fixture.savedUsers.length, 1);
  const createdUser = fixture.savedUsers[0];
  assert.equal(createdUser.departmentId, 5);
  assert.equal(createdUser.managerId, 42);
  assert.equal(createdUser.joinedDate.toISOString().slice(0, 10), '2026-12-01');

  assert.equal(fixture.savedTasks.length, 5);
  assert.equal(fixture.savedTrainings.length, 2);
  assert.deepEqual(
    fixture.savedTrainings.map((t) => t.courseId).sort((a, b) => a - b),
    [1, 2],
  );
  for (const training of fixture.savedTrainings) {
    assert.equal(training.userId, createdUser.id);
    assert.equal(training.status, TrainingStatus.ASSIGNED);
    assert.equal(training.progressPercent, 0);
    assert.equal(training.assignedByAi, false);
    assert.equal(training.dueAt.toISOString(), '2026-12-31T16:59:59.000Z');
  }

  // Idempotent replay returns alreadyHired=true and keeps mandatoryCoursesAssignedCount=2
  const replay = await fixture.service.hireCandidate(101, fixture.hrActor);
  assert.equal(replay.alreadyHired, true);
  assert.equal(replay.mandatoryCoursesAssignedCount, 2);
  assert.equal(fixture.savedTrainings.length, 2);
});

test('SCRUM-22: hireCandidate handles missing department manager (managerId=null), no Offer (today joinedDate), and zero mandatory courses', async () => {
  const fixture = createHireFixture({
    departmentManagerId: null,
    withOffer: false,
    courses: [
      { id: 3, title: 'Archived mandatory', type: TrainingCourseType.MANDATORY, isArchived: true },
      { id: 4, title: 'Elective', type: TrainingCourseType.SOFT_SKILL, isArchived: false },
    ],
  });

  const receipt = await fixture.service.hireCandidate(101, fixture.hrActor);

  assert.equal(receipt.mandatoryCoursesAssignedCount, 0);
  assert.equal(fixture.savedUsers[0].managerId, null);
  assert.ok(fixture.savedUsers[0].joinedDate instanceof Date);
  assert.equal(fixture.savedTrainings.length, 0);
});
