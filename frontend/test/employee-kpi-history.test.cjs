const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
const ts = require('typescript'), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
const file = path.resolve(__dirname, '../src/components/EmployeeKpiHistory.tsx');
function load(mocks = {}) {
  const m = new Module(file, module); m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file));
  const original = m.require.bind(m); m.require = name => name.endsWith('.css') ? {} : mocks[name] ||
    (name === '../api/performance-reviews.api' ? { performanceReviewsApi: {} } : original(name));
  m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, file);
  return m.exports;
}
const row = { id: 1, reviewPeriod: '2026-11', kpiScore: 85.5, ratingRank: 'GOOD', managerComment: 'Hoàn thành tốt.\nCần chủ động hơn.', reviewer: { id: 3, fullName: 'Nguyễn Quản Lý' }, createdAt: '2026-11-30T18:00:00Z' };
function render(props = {}) {
  return renderToStaticMarkup(React.createElement(load().EmployeeKpiHistoryView, { reviews: [row], loading: false, error: '', onRefresh() {}, ...props }));
}
test('history shows period, score, rank, reviewer, multiline comment and Vietnam date without editing controls', () => {
  const html = render({ reviews: [row, { ...row, id: 2, reviewPeriod: '2026-10', kpiScore: 0, ratingRank: 'POOR' }] });
  for (const text of ['Tháng 11/2026', '85,5', 'Tốt', 'Nguyễn Quản Lý', 'Hoàn thành tốt.', 'Cần chủ động hơn.', '1/12/2026', 'Cần cải thiện']) assert.ok(html.includes(text), text);
  assert.ok(html.indexOf('Tháng 11/2026') < html.indexOf('Tháng 10/2026'));
  assert.equal((html.match(/Kỳ gần nhất/g) || []).length, 1);
  assert.match(html, />0<\/strong>/); assert.doesNotMatch(html, /<input|<textarea|Chấm điểm|Sửa điểm/);
});
test('loading, error with retry, empty and incomplete historical data remain distinct', () => {
  assert.match(render({ loading: true }), /role="status"/);
  assert.doesNotMatch(render({ loading: true }), /Hoàn thành tốt/);
  assert.match(render({ error: 'Không thể tải lịch sử đánh giá.' }), /role="alert"/);
  assert.match(render({ error: 'Lỗi mạng' }), /Thử lại/);
  assert.doesNotMatch(render({ error: 'Lỗi mạng' }), /Hoàn thành tốt/);
  assert.match(render({ reviews: [] }), /Chưa có đánh giá KPI/);
  const html = render({ reviews: [{ ...row, reviewer: null, managerComment: null, createdAt: 'invalid' }] });
  assert.match(html, /Chưa có thông tin/); assert.match(html, /Chưa có nhận xét/); assert.doesNotMatch(html, /Invalid Date/);
});
test('employee-provided comments are escaped rather than rendered as HTML', () => {
  const html = render({ reviews: [{ ...row, managerComment: '<script>alert(1)</script>' }] });
  assert.match(html, /&lt;script&gt;/); assert.doesNotMatch(html, /<script>/);
});
test('loader ignores a late response after unmount/reload and cancels the request', async () => {
  let effect, resolve, signal;
  const updates = [];
  const { EmployeeKpiHistory } = load({ react: { ...React, useState: value => [value, v => updates.push(v)], useEffect: fn => { effect = fn; } },
    '../api/performance-reviews.api': { performanceReviewsApi: { getMyReviews(s) { signal = s; return new Promise(r => { resolve = r; }); } } } });
  EmployeeKpiHistory(); const cleanup = effect(); const before = updates.length;
  cleanup(); resolve([row]); await new Promise(r => setImmediate(r));
  assert.equal(signal.aborted, true); assert.equal(updates.length, before);
});
