require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { PerformanceReviewService } = require('../dist/modules/training/performance-review.service');

test('own history filters the authenticated user and sorts periods newest first', async () => {
  let options;
  const service = new PerformanceReviewService({ find: async value => {
    options = value;
    return [{ id: 12, userId: 4, reviewPeriod: '2026-11', kpiScore: '85.50', ratingRank: 'GOOD',
      managerComment: '<script>private feedback</script>', createdAt: new Date('2026-11-30T08:00:00Z'),
      aiSummaryFeedback: 'internal', reviewer: { id: 3, fullName: 'Quản lý', email: 'private@example.invalid', passwordHash: 'never-return' } }];
  } }, {}, {});
  const result = await service.getMyReviews(4);
  assert.deepEqual(options.where, { userId: 4 });
  assert.deepEqual(options.order, { reviewPeriod: 'DESC', createdAt: 'DESC', id: 'DESC' });
  assert.deepEqual(options.select.reviewer, { id: true, fullName: true });
  assert.equal(result[0].kpiScore, 85.5);
  assert.deepEqual(result[0].reviewer, { id: 3, fullName: 'Quản lý' });
  assert.deepEqual(Object.keys(result[0]).sort(), ['id', 'reviewPeriod', 'kpiScore', 'ratingRank', 'managerComment', 'createdAt', 'reviewer'].sort());
  assert.doesNotMatch(JSON.stringify(result), /passwordHash|never-return|private@example|aiSummaryFeedback/);
  assert.equal(result[0].managerComment, '<script>private feedback</script>');
});

test('empty history and historical missing reviewer/comment have safe responses; zero score is preserved', async () => {
  const empty = new PerformanceReviewService({ find: async () => [] }, {}, {});
  assert.deepEqual(await empty.getMyReviews(9), []);
  const old = new PerformanceReviewService({ find: async () => [{ id: 1, kpiScore: '0.00', managerComment: '', reviewer: null }] }, {}, {});
  const [row] = await old.getMyReviews(4);
  assert.equal(row.kpiScore, 0); assert.equal(row.reviewer, null); assert.equal(row.managerComment, null);
});

test('invalid identity is rejected before querying any history', async () => {
  const service = new PerformanceReviewService({ find: () => { throw Error('must not query'); } }, {}, {});
  for (const id of [undefined, null, 0, -1, '4', NaN, 1.5]) {
    await assert.rejects(service.getMyReviews(id), error => error.getStatus() === 403);
  }
});
