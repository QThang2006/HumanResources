require('reflect-metadata');
const test = require('node:test'), assert = require('node:assert/strict');
const { DocumentsService } = require('../dist/modules/documents/documents.service');
const { OnboardingService } = require('../dist/modules/onboarding/onboarding.service');
const { readableDocumentVisibilities, canReadDocument, redactDocumentHistory } = require('../dist/modules/documents/document-access');
const visibilities = ['ALL_EMPLOYEES', 'MANAGERS_ONLY', 'HR_ADMIN_ONLY'];
const documents = visibilities.map((visibility, i) => ({ id: i + 1, title: `Policy ${i + 1}`, visibility, status: 'READY', chunks: [] }));
const chunks = documents.map(document => ({ id: document.id * 10, documentId: document.id, document, chunkIndex: 0, content: `Verified policy ${document.id} content.`, embedding: [1] }));

test('document access matrix denies unknown roles and treats old unclassified records as company-wide', () => {
  for (const [role, expected] of [['SUPERADMIN', 3], ['HR', 3], ['MANAGER', 2], ['EMPLOYEE', 1], ['UNKNOWN', 0], [undefined, 0]]) {
    assert.equal(readableDocumentVisibilities(role).length, expected);
    assert.equal(documents.filter(document => canReadDocument(document, role)).length, expected);
  }
  assert.equal(canReadDocument({}, 'EMPLOYEE'), true);
  assert.equal(canReadDocument({ visibility: 'invalid' }, 'HR'), false);
});

test('list and retrieval filter before ranking, deduplication and AI; non-ready chunks remain hidden', async () => {
  let ranked;
  const service = new DocumentsService({ find: async () => documents }, {
    find: async () => [...chunks, { ...chunks[0], id: 99, document: { ...documents[0], status: 'FAILED' } }],
  }, { generateEmbedding: async () => [1], findSimilar: (_query, input) => { ranked = input; return input.map(chunk => ({ chunk, similarity: 0.9 })); } });
  assert.equal((await service.findAll('MANAGER')).length, 2);
  const result = await service.searchKnowledgeBase('policy', 10, 'EMPLOYEE');
  assert.deepEqual(ranked.map(chunk => chunk.documentId), [1]);
  assert.deepEqual(result.map(row => row.documentId), [1]);
  assert.deepEqual(await service.searchKnowledgeBase('policy', 10, undefined), []);
});

test('rag-answer hydrates trusted content by accessible chunk ID and discards client-supplied content', async () => {
  const service = new DocumentsService({}, { find: async () => chunks }, {});
  let canonical;
  service.generateGroundedAnswer = async (_query, contexts) => { canonical = contexts; return contexts; };
  await service.answerForRole('policy', chunks.map(chunk => ({ chunkId: chunk.id, documentId: 999, documentTitle: 'Forged', content: 'SECRET_FROM_CLIENT' })), 'EMPLOYEE');
  assert.equal(canonical.length, 1);
  assert.equal(canonical[0].content, chunks[0].content);
  assert.equal(canonical[0].documentTitle, documents[0].title);
  assert.doesNotMatch(JSON.stringify(canonical), /SECRET_FROM_CLIENT|Forged/);
  await service.answerForRole('policy', [{ chunkId: 30 }], 'EMPLOYEE');
  assert.deepEqual(canonical, []);
});

test('authenticated RAG fails closed when retrieval fails rather than invoking an unchecked workflow', async () => {
  const original = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; throw Error('Must not send'); };
  const service = new DocumentsService({}, { find: async () => { throw Error('DB unavailable'); } }, { generateEmbedding: async () => [1] }, {}, { generateJson: async () => null });
  try { await assert.rejects(() => service.searchThroughWorkflow('policy', 3, 'Bearer fake', 'MANAGER'), error => error.getStatus() === 502); assert.equal(calls, 0); }
  finally { global.fetch = original; }
});

test('stored conversation sources are redacted after role change, deletion or ambiguous duplicate titles', () => {
  const history = [{ role: 'user', content: 'Question' }, { role: 'assistant', content: 'CONFIDENTIAL', sourceDocuments: ['Policy 3'] }];
  assert.equal(redactDocumentHistory(history, documents, 'HR')[1].content, 'CONFIDENTIAL');
  assert.doesNotMatch(JSON.stringify(redactDocumentHistory(history, documents, 'EMPLOYEE')), /CONFIDENTIAL|Policy 3/);
  assert.doesNotMatch(JSON.stringify(redactDocumentHistory(history, [], 'HR')), /CONFIDENTIAL/);
  assert.doesNotMatch(JSON.stringify(redactDocumentHistory(history, [...documents, { title: 'Policy 3', visibility: 'ALL_EMPLOYEES' }], 'EMPLOYEE')), /CONFIDENTIAL/);
  assert.equal(history[1].content, 'CONFIDENTIAL', 'Stored history is not destructively rewritten');
});

test('Copilot uses the same access rule for retrieval, fallback context and persisted multi-turn history', async () => {
  let prompt, ranked;
  const docs = documents.map(document => ({ ...document, chunks: chunks.filter(chunk => chunk.documentId === document.id) }));
  const history = [{ id: 1, role: 'assistant', content: 'OLD_PRIVATE_RESPONSE', sourceDocuments: ['Policy 3'], createdAt: new Date() }];
  const service = new OnboardingService({}, {}, { find: async () => docs }, {}, {}, { findOne: async () => ({ id: 4, role: 'EMPLOYEE', fullName: 'Employee' }) }, {}, {
    isAvailable: () => true, generateText: async p => { prompt = p; return 'Public response'; },
  }, { generateEmbedding: async () => [1], findSimilar: (_query, input) => { ranked = input; return []; } }, {}, undefined, {
    find: async () => history, create: row => row, save: async rows => rows,
  });
  const response = await service.chatWithCopilot(4, 'What policy applies?');
  assert.deepEqual(ranked.map(chunk => chunk.documentId), [1]);
  assert.deepEqual(response.sourceDocuments, ['Policy 1']);
  assert.doesNotMatch(prompt, /OLD_PRIVATE_RESPONSE|Policy 2|Policy 3|Verified policy [23]/);
  assert.doesNotMatch(JSON.stringify(await service.getCopilotHistory(4)), /OLD_PRIVATE_RESPONSE|Policy 3/);
});
