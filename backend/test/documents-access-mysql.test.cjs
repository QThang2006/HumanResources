require('reflect-metadata');
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { randomBytes, createHash } = require('node:crypto');
const bcrypt = require('bcrypt');
const { Test } = require('@nestjs/testing');
const { ConfigModule, ConfigService } = require('@nestjs/config');
const { TypeOrmModule } = require('@nestjs/typeorm');
const { DataSource } = require('typeorm');
const entities = require('../dist/entities');
const { Document } = require('../dist/entities/document.entity');
const { DocumentChunk } = require('../dist/entities/document-chunk.entity');
const { InterviewDelivery } = require('../dist/modules/applications/interview-delivery.entity');
const { PerformanceReviewSchedule } = require('../dist/modules/training/performance-review-schedule.entity');
const { AuthModule } = require('../dist/modules/auth/auth.module');
const { DocumentsController } = require('../dist/modules/documents/documents.controller');
const { DocumentsService } = require('../dist/modules/documents/documents.service');
const { VectorService } = require('../dist/modules/core/ai/vector.service');
const { GeminiService } = require('../dist/modules/core/ai/gemini.service');
const { TransformInterceptor } = require('../dist/common/interceptors/transform.interceptor');

test('SCRUM-30 authenticated MySQL: document access, PDF extraction and migration', {
  skip: process.env.TV4_LOCAL_MYSQL_TEST !== '1', timeout: 120000,
}, async t => {
  const env = require('dotenv').parse(fs.readFileSync(path.resolve(__dirname, '../.env')));
  assert.ok(['localhost', '127.0.0.1'].includes(env.DB_HOST)); assert.notEqual(env.DB_USERNAME, 'root');
  const prefix = 'tv4_scrum30_test_' + randomBytes(6).toString('hex') + '_';
  const secret = randomBytes(32).toString('hex'), ownedFiles = [], prompts = [];
  let app, db, baseline, ocrEnabled = true, failEmbedding = false;
  const vector = {
    chunkText: text => [text],
    generateEmbedding: async () => { if (failEmbedding) throw Error('Intentional embedding failure'); return [1, 0]; },
    findSimilar: (_query, chunks, topK) => chunks.slice(0, topK).map(chunk => ({ chunk, similarity: 0.9 })),
  };
  const gemini = {
    isAvailable: () => ocrEnabled,
    generateJson: async prompt => { prompts.push(prompt); return null; },
    generateJsonWithPart: async (_prompt, part) => {
      assert.equal(part.inlineData.mimeType, 'application/pdf');
      return { text: 'Leave requests must be approved by the direct manager before the first day of absence.', complete: true };
    },
  };
  async function fingerprint() {
    const available = new Set((await db.query('SELECT table_name AS name FROM information_schema.tables WHERE table_schema=DATABASE()')).map(row => row.name));
    const rows = [];
    for (const table of ['users', 'departments', 'documents', 'document_chunks', 'copilot_messages', 'performance_reviews', 'offboarding_cases']) {
      if (available.has(table)) rows.push([table, await db.query('SELECT * FROM `' + table + '` ORDER BY id')]);
    }
    return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  }
  t.after(async () => {
    try {
      if (db?.isInitialized) {
        const runner = db.createQueryRunner(); await runner.connect();
        try {
          const names = (await runner.query('SELECT table_name AS name FROM information_schema.tables WHERE table_schema=DATABASE()')).map(row => row.name).filter(name => name.startsWith(prefix));
          assert.ok(names.every(name => /^tv4_scrum30_test_[a-f0-9]{12}_[a-z0-9_]+$/.test(name)));
          await runner.query('SET FOREIGN_KEY_CHECKS=0');
          try { for (const name of names) await runner.query('DROP TABLE IF EXISTS `' + name + '`'); }
          finally { await runner.query('SET FOREIGN_KEY_CHECKS=1'); }
          if (baseline) assert.equal(await fingerprint(), baseline, 'Primary data must remain unchanged');
          console.log(`CLEANUP: removed ${names.length} SCRUM-30 QA tables; primary data unchanged.`);
        } finally { await runner.release(); }
      }
    } finally {
      if (app) await app.close();
      for (const file of ownedFiles) {
        assert.ok(path.resolve(file).startsWith(path.resolve(process.cwd(), 'uploads/documents') + path.sep));
        fs.rmSync(file, { force: true });
      }
    }
  });
  const module = await Test.createTestingModule({
    imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      TypeOrmModule.forRoot({ type: 'mysql', host: '127.0.0.1', port: Number(env.DB_PORT || 3306), username: env.DB_USERNAME, password: env.DB_PASSWORD, database: env.DB_DATABASE,
        entities: [...Object.values(entities).filter(value => typeof value === 'function'), InterviewDelivery, PerformanceReviewSchedule],
        entityPrefix: prefix, synchronize: false, logging: false, timezone: 'Z' }),
      TypeOrmModule.forFeature([Document, DocumentChunk]), AuthModule],
    controllers: [DocumentsController], providers: [DocumentsService, { provide: VectorService, useValue: vector }, { provide: GeminiService, useValue: gemini }],
  }).overrideProvider(ConfigService).useValue({ get: (key, fallback) => key === 'JWT_SECRET' ? secret : fallback }).compile();
  app = module.createNestApplication({ logger: false }); db = app.get(DataSource);
  assert.ok(db.entityMetadatas.every(meta => meta.tableName.startsWith(prefix)));
  baseline = await fingerprint(); await db.synchronize();
  app.setGlobalPrefix('api'); app.useGlobalInterceptors(new TransformInterceptor()); await app.listen(0, '127.0.0.1');
  const base = await app.getUrl(), service = app.get(DocumentsService), originalUpload = service.uploadPdf.bind(service);
  service.uploadPdf = (file, ...args) => { ownedFiles.push(file.path); return originalUpload(file, ...args); };
  const users = db.getRepository(entities.User), docs = db.getRepository(Document), chunkRepo = db.getRepository(DocumentChunk);
  const password = randomBytes(18).toString('hex'), passwordHash = await bcrypt.hash(password, 4), tokens = {};
  async function request(route, actor, method = 'GET', body) {
    const multipart = body instanceof FormData;
    const response = await fetch(base + '/api' + route, { method,
      headers: { ...(tokens[actor] ? { Authorization: `Bearer ${tokens[actor]}` } : {}), ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: multipart ? body : JSON.stringify(body) } : {}),
    }); return { status: response.status, body: await response.json() };
  }
  for (const [id, role] of [[1, 'SUPERADMIN'], [2, 'HR'], [3, 'MANAGER'], [4, 'EMPLOYEE']]) {
    await users.save({ id, role, fullName: role + ' QA', email: `scrum30-${id}@example.invalid`, passwordHash, isActive: true });
    const login = await request('/auth/login', null, 'POST', { email: `scrum30-${id}@example.invalid`, password });
    assert.equal(login.status, 201); tokens[id] = login.body.data.accessToken;
  }
  for (const [i, visibility] of ['ALL_EMPLOYEES', 'MANAGERS_ONLY', 'HR_ADMIN_ONLY'].entries()) {
    const doc = await docs.save({ uploadedBy: 2, title: 'Policy ' + (i + 1), fileUrl: 'unused-qa.pdf', status: 'READY', visibility });
    await chunkRepo.save({ documentId: doc.id, chunkIndex: 0, content: `Leave policy ${i + 1} applies to employees with valid approval.`, embedding: [1, 0] });
  }
  const publicChunk = await chunkRepo.findOneBy({ documentId: 1 });
  const privateChunk = await chunkRepo.findOneBy({ documentId: 3 });
  await t.test('authenticated roles control list/search; body role cannot elevate a manager', async () => {
    assert.equal((await request('/documents', null)).status, 401);
    for (const [actor, expected] of [[1, 3], [2, 3], [3, 2], [4, 1]]) {
      const list = await request('/documents', actor); assert.equal(list.status, 200); assert.equal(list.body.data.length, expected);
      const search = await request('/documents/search', actor, 'POST', { query: 'leave policy', topK: 10, role: 'SUPERADMIN' });
      assert.equal(search.status, 201); assert.equal(search.body.data.length, expected);
      assert.equal((await request('/documents/workflow-search', actor, 'POST', { query: 'leave policy', topK: 10 })).body.data.results.length, expected);
    }
    const before = prompts.length;
    const hidden = await request('/documents/rag-answer', 3, 'POST', { query: 'leave', contexts: [{ chunkId: privateChunk.id, content: 'FORGED_PRIVATE' }] });
    assert.equal(hidden.status, 201); assert.deepEqual(hidden.body.data.sources, []); assert.equal(prompts.length, before);
    await request('/documents/rag-answer', 3, 'POST', { query: 'leave', contexts: [{ chunkId: publicChunk.id, documentId: 3, documentTitle: 'FORGED_TITLE', content: 'FORGED_PRIVATE' }] });
    assert.match(prompts.at(-1), /Leave policy 1/); assert.doesNotMatch(prompts.at(-1), /FORGED_PRIVATE|FORGED_TITLE|Leave policy 3/);
    assert.equal((await request('/documents/1', 3, 'DELETE')).status, 403);
    assert.equal((await request('/documents/1', 4, 'DELETE')).status, 403);
  });
  function upload(fileName, visibility = 'ALL_EMPLOYEES', fixture = 'cv-scan.pdf') {
    const body = new FormData(); body.append('file', new Blob([fs.readFileSync(path.join(__dirname, 'fixtures', fixture))], { type: 'application/pdf' }), fileName);
    body.append('visibility', visibility); return body;
  }
  await t.test('scan upload persists selected audience and OCR output; employees/managers cannot upload', async () => {
    assert.equal((await request('/documents/upload', 3, 'POST', upload('denied.pdf'))).status, 403);
    assert.equal((await request('/documents/upload', 4, 'POST', upload('denied.pdf'))).status, 403);
    const response = await request('/documents/upload', 2, 'POST', upload('scan-policy.pdf', 'HR_ADMIN_ONLY'));
    assert.equal(response.status, 201); assert.ok(response.body.data.chunkCount > 0);
    const doc = await docs.findOneBy({ id: response.body.data.id }); assert.equal(doc.status, 'READY'); assert.equal(doc.visibility, 'HR_ADMIN_ONLY'); assert.equal(doc.extractionMethod, 'OCR');
    assert.equal((await request('/documents', 3)).body.data.some(row => row.id === doc.id), false);
    const before = await docs.count();
    assert.equal((await request('/documents/upload', 2, 'POST', upload('invalid-scope.pdf', 'PRIVATE_ME'))).status, 400);
    assert.equal(await docs.count(), before);
  });
  await t.test('unavailable OCR or failed embeddings never produce READY/zero chunks; errors remain actionable', async () => {
    ocrEnabled = false;
    const scan = await request('/documents/upload', 2, 'POST', upload('scan-no-ai.pdf'));
    assert.equal(scan.status, 400); assert.match(scan.body.message, /PDF ảnh scan/);
    let failed = await docs.findOneBy({ title: 'scan-no-ai.pdf' }); assert.equal(failed.status, 'FAILED'); assert.match(failed.processingError, /PDF ảnh scan/); assert.equal(await chunkRepo.countBy({ documentId: failed.id }), 0);
    ocrEnabled = true; failEmbedding = true;
    assert.equal((await request('/documents/upload', 2, 'POST', upload('embedding-failure.pdf'))).status, 502);
    failEmbedding = false;
    failed = await docs.findOneBy({ title: 'embedding-failure.pdf' }); assert.equal(failed.status, 'FAILED'); assert.equal(await chunkRepo.countBy({ documentId: failed.id }), 0);
    const ranked = await request('/documents/search', 2, 'POST', { query: 'leave', topK: 10 });
    assert.equal(ranked.body.data.some(row => row.documentId === failed.id), false);
  });
  await t.test('a database role downgrade overrides the old manager JWT', async () => {
    await users.update(3, { role: 'EMPLOYEE' });
    const result = await request('/documents', 3); assert.equal(result.status, 200);
    assert.ok(result.body.data.every(document => document.visibility === 'ALL_EMPLOYEES'));
  });
  await t.test('migration preserves existing documents and defaults legacy visibility to ALL_EMPLOYEES', async () => {
    const table = docs.metadata.tableName; assert.match(table, /^tv4_scrum30_test_[a-f0-9]{12}_documents$/);
    const before = await db.query('SELECT id,title,status,file_url FROM `' + table + '` ORDER BY id');
    await db.query('ALTER TABLE `' + table + '` DROP COLUMN visibility, DROP COLUMN processing_error, DROP COLUMN extraction_method');
    const migration = fs.readFileSync(path.join(__dirname, '../migrations/20261202_tv4_document_access.sql'), 'utf8');
    assert.equal((migration.match(/ALTER TABLE documents/g) || []).length, 1);
    await db.query(migration.replace('ALTER TABLE documents', 'ALTER TABLE `' + table + '`'));
    assert.deepEqual(await db.query('SELECT id,title,status,file_url FROM `' + table + '` ORDER BY id'), before);
    const rows = await db.query('SELECT visibility,processing_error,extraction_method FROM `' + table + '`');
    assert.ok(rows.every(row => row.visibility === 'ALL_EMPLOYEES' && row.processing_error === null && row.extraction_method === null));
  });
});
