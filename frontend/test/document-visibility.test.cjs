const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
const ts = require('typescript'), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');

function load(relative, mocks = {}) {
  const file = path.resolve(__dirname, relative); const m = new Module(file, module);
  m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file)); const original = m.require.bind(m);
  m.require = name => name === './document-visibility' ? load('../src/components/document-visibility.ts') : mocks[name] || original(name);
  m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, file);
  return m.exports;
}
test('visibility selector names all audiences, exposes help and reflects disabled/selected values', () => {
  const { DocumentVisibilityField } = load('../src/components/DocumentVisibilityField.tsx');
  const html = renderToStaticMarkup(React.createElement(DocumentVisibilityField, { value: 'HR_ADMIN_ONLY', disabled: true, onChange() {} }));
  assert.match(html, /Ai được xem tài liệu/); assert.match(html, /aria-describedby=/); assert.match(html, /disabled/);
  assert.match(html, /value="HR_ADMIN_ONLY" selected/);
  for (const label of ['Toàn bộ nhân viên', 'Quản lý, HR và Super Admin', 'Chỉ HR và Super Admin']) assert.ok(html.includes(label));
});
test('upload sends the chosen visibility as multipart alongside the file', async () => {
  let captured;
  const { documentsApi } = load('../src/api/documents.api.ts', { './client': { apiClient: { post: async (url, data) => { captured = { url, data }; return {}; } } } });
  const file = new File(['%PDF-test'], 'policy.pdf', { type: 'application/pdf' });
  await documentsApi.uploadPdf(file, 'HR_ADMIN_ONLY');
  assert.equal(captured.url, '/documents/upload'); assert.equal(captured.data.get('visibility'), 'HR_ADMIN_ONLY');
  assert.equal(captured.data.get('file').name, 'policy.pdf');
  await documentsApi.uploadPdf(file); assert.equal(captured.data.get('visibility'), 'ALL_EMPLOYEES');
});
test('Managers can read document scope/errors but do not receive upload or delete controls', () => {
  function render(role) {
    let index = 0;
    const document = { id: 1, title: 'Policy.pdf', status: 'FAILED', visibility: 'MANAGERS_ONLY', chunkCount: 0, processingError: 'PDF ảnh scan chưa đọc được.', uploader: null };
    const component = load('../src/components/KnowledgeBasePanel.tsx', {
      react: { ...React, useState(value) { const current = index++; return [current === 0 ? 'documents' : current === 1 ? [document] : current === 2 ? false : value, () => {}]; }, useEffect() {} },
      '../context/AuthContext': { useAuth: () => ({ user: { role } }) },
      '../api/documents.api': { documentsApi: {} },
      './DocumentVisibilityField': load('../src/components/DocumentVisibilityField.tsx'),
      './KnowledgeEvidence': {}, './KnowledgeAnswer': {}, './knowledge-evidence': { groupKnowledgeEvidence: () => [] },
    }).KnowledgeBasePanel;
    return renderToStaticMarkup(React.createElement(component, { presentation: 'admin' }));
  }
  const manager = render('MANAGER');
  assert.match(manager, /Quản lý, HR và Super Admin/); assert.match(manager, /PDF ảnh scan chưa đọc được/);
  assert.doesNotMatch(manager, /Ai được xem tài liệu|Xóa tài liệu Policy|Chọn file PDF/);
  const hr = render('HR'); assert.match(hr, /Ai được xem tài liệu/); assert.match(hr, /Xóa tài liệu Policy/);
});
