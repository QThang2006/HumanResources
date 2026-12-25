require('reflect-metadata');
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { extractKnowledgePdf } = require('../dist/modules/documents/knowledge-pdf');
const { DocumentsService } = require('../dist/modules/documents/documents.service');
const fakePdf = Buffer.from('%PDF-1.4\nTest fixture');
const policy = 'Employees must submit leave requests before their first day of absence.';

test('text PDFs use parser output and do not invoke OCR', async () => {
  const result = await extractKnowledgePdf(fakePdf, async bytes => {
    assert.equal(bytes.byteOffset, 0);
    assert.equal(bytes.buffer.byteLength, bytes.byteLength, 'Parser input must not share Node Buffer pool bytes');
    return { text: policy };
  }, { isAvailable() { throw Error('OCR must not be used'); } });
  assert.deepEqual(result, { text: policy, method: 'TEXT' });
});
test('scan PDFs use real vision output only; no AI, malformed, empty or incomplete output cannot be indexed', async () => {
  let received;
  const parse = async () => ({ text: '  ' });
  const result = await extractKnowledgePdf(fakePdf, parse, { isAvailable: () => true, generateJsonWithPart: async (...args) => { received = args; return { text: policy, complete: true }; } });
  assert.deepEqual(result, { text: policy, method: 'OCR' });
  assert.equal(received[1].inlineData.mimeType, 'application/pdf');
  assert.equal(Buffer.from(received[1].inlineData.data, 'base64').toString(), fakePdf.toString());
  await assert.rejects(() => extractKnowledgePdf(fakePdf, parse, { isAvailable: () => false }), /PDF ảnh scan/);
  for (const output of [null, { text: '', complete: true }, { text: policy, complete: false }, { text: policy }, { text: 123, complete: true }]) {
    await assert.rejects(() => extractKnowledgePdf(fakePdf, parse, { isAvailable: () => true, generateJsonWithPart: async () => output }), /Không nhận dạng được đầy đủ/);
  }
});
test('corrupt, non-PDF, failed and timed-out OCR return actionable errors', async () => {
  const parse = async () => ({ text: '' });
  await assert.rejects(() => extractKnowledgePdf(Buffer.from('HTML'), parse, {}), /PDF hợp lệ/);
  await assert.rejects(() => extractKnowledgePdf(fakePdf, async () => { throw Error('bad parser'); }, {}), /Không đọc được PDF/);
  await assert.rejects(() => extractKnowledgePdf(fakePdf, parse, { isAvailable: () => true, generateJsonWithPart: async () => { throw Error('API failure'); } }), /Không nhận dạng/);
  await assert.rejects(() => extractKnowledgePdf(fakePdf, parse, { isAvailable: () => true, generateJsonWithPart: () => new Promise(() => {}) }, 5), /Không nhận dạng/);
});
test('upload indexes a real text PDF, retains visibility and marks extraction method', async () => {
  const dir = path.join(process.cwd(), 'uploads/documents'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `.scrum30-unit-${process.pid}.pdf`); fs.copyFileSync(path.join(__dirname, 'fixtures/cv-vietnamese.pdf'), file);
  const states = [], storedChunks = [];
  const repo = { create: data => ({ ...data, id: 77 }), save: async data => { states.push({ ...data }); return data; } };
  const service = new DocumentsService(repo, { create: row => row, save: async row => storedChunks.push(row), delete: async () => { storedChunks.length = 0; } }, {
    chunkText: text => [text], generateEmbedding: async () => [1],
  }, {}, { isAvailable: () => false });
  try {
    await service.uploadPdf({ path: file, originalname: 'policy.pdf', mimetype: 'application/pdf' }, 1, 'HR_ADMIN_ONLY');
    assert.equal(states.at(-1).status, 'READY'); assert.equal(states.at(-1).visibility, 'HR_ADMIN_ONLY');
    assert.equal(states.at(-1).extractionMethod, 'TEXT'); assert.ok(storedChunks[0].content.trim().length >= 20);
    service.vectorService.generateEmbedding = async () => { throw Error('Internal API key details'); };
    await assert.rejects(() => service.uploadPdf({ path: file, originalname: 'policy.pdf', mimetype: 'application/pdf' }, 1), error => error.getStatus() === 502 && !error.message.includes('API key'));
    assert.equal(states.at(-1).status, 'FAILED'); assert.equal(storedChunks.length, 0);
  } finally { fs.rmSync(file, { force: true }); }
});
