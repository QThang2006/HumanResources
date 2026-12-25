const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const receiver = path.join(root, 'deploy/receive-deploy.sh');
const imageTag = 'a'.repeat(40);
const members = ['docker-compose.app.yml', 'deploy/deploy-production.sh', 'deploy/nginx/hr-enterprise.conf', 'hr-images.tar.gz'];

// This fake deployment runs only inside a fresh temporary directory. It never
// invokes Docker, SSH, MySQL, n8n, or the real production deployment script.
const fakeDeploy = `#!/bin/bash
set -euo pipefail
test "\${HR_DEPLOY_LOCK_HELD}" = 1
if flock -n "\${PROJECT_DIR}/.deploy.lock" true; then
  echo 'Production lock was not held' >&2
  exit 88
fi
test ! -e /proc/$$/fd/9
test -s "\${IMAGES_ARCHIVE}"
gzip -t "\${IMAGES_ARCHIVE}"
mkdir "\${PROJECT_DIR}/active-deploy"
trap 'rmdir "\${PROJECT_DIR}/active-deploy"' EXIT
printf 'start:%s:%s:%s\\n' "\${IMAGE_TAG}" "\${IMAGES_ARCHIVE}" "$(cat "\${PROJECT_DIR}/docker-compose.app.yml")" >> "\${PROJECT_DIR}/events"
sleep 0.15
test "\${DOCKER_USERNAME}" = example
printf 'end:%s\\n' "\${IMAGE_TAG}" >> "\${PROJECT_DIR}/events"
exit "\${FAKE_DEPLOY_EXIT:-0}"
`;

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-deploy-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'project with spaces');
  const source = path.join(dir, 'source');
  fs.mkdirSync(path.join(source, 'deploy/nginx'), { recursive: true });
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(source, members[0]), 'version-one');
  fs.writeFileSync(path.join(source, members[1]), fakeDeploy);
  fs.writeFileSync(path.join(source, members[2]), 'nginx-configuration');
  const gzip = spawnSync('gzip', ['-c'], { input: 'synthetic Docker image archive' });
  assert.equal(gzip.status, 0);
  fs.writeFileSync(path.join(source, members[3]), gzip.stdout);
  return { dir, source, project };
}

function archive(f, selected = members) {
  const result = spawnSync('tar', ['-cf', '-', '-C', f.source, ...selected]);
  assert.equal(result.status, 0, result.stderr.toString());
  return result.stdout;
}

function digest(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }

function run(f, bytes, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('bash', [receiver, 'example', options.tag || imageTag, options.id || '123-1', options.checksum || digest(bytes)], {
      env: { ...process.env, PROJECT_DIR: f.project, ...options.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.stdin.on('error', err => { if (err.code !== 'EPIPE') reject(err); });
    child.on('close', code => resolve({ code, stdout, stderr }));
    child.stdin.end(bytes);
  });
}

function assertUntouched(f) {
  assert.equal(fs.existsSync(path.join(f.project, 'docker-compose.app.yml')), false);
  assert.equal(fs.existsSync(path.join(f.project, 'events')), false);
  assert.equal(fs.readdirSync(f.project).some(name => name.startsWith('.deploy-')), false);
}

test('verified package deploys with a private archive, parent-owned lock, and cleanup', async t => {
  const f = fixture(t);
  const result = await run(f, archive(f));
  assert.equal(result.code, 0, result.stderr);
  const events = fs.readFileSync(path.join(f.project, 'events'), 'utf8').trim().split('\n');
  assert.equal(events.length, 2);
  assert.match(events[0], /\.deploy-123-1\.[^/]+\/package\/hr-images\.tar\.gz:version-one$/);
  assert.equal(fs.readFileSync(path.join(f.project, 'deploy/nginx/hr-enterprise.conf'), 'utf8'), 'nginx-configuration');
  assert.equal(fs.readdirSync(f.project).some(name => name.startsWith('.deploy-')), false);
});

test('overlapping transfers serialize deployment and cannot consume each other archives', async t => {
  const f = fixture(t);
  const first = archive(f);
  fs.writeFileSync(path.join(f.source, members[0]), 'version-two');
  const second = archive(f);
  const results = await Promise.all([
    run(f, first, { id: '124-1' }),
    run(f, second, { id: '125-1', tag: 'b'.repeat(40) }),
  ]);
  for (const result of results) assert.equal(result.code, 0, result.stderr);
  const events = fs.readFileSync(path.join(f.project, 'events'), 'utf8').trim().split('\n');
  assert.equal(events.length, 4);
  assert.ok(events[0].startsWith('start:'));
  assert.equal(events[1], `end:${events[0].split(':')[1]}`);
  assert.ok(events[2].startsWith('start:'));
  assert.equal(events[3], `end:${events[2].split(':')[1]}`);
  assert.ok(events.some(line => line.endsWith(':version-one')));
  assert.ok(events.some(line => line.endsWith(':version-two')));
  assert.equal(fs.readdirSync(f.project).some(name => name.startsWith('.deploy-')), false);
});

test('wrong checksum and interrupted transfer fail before publishing configuration', async t => {
  const f = fixture(t);
  const bytes = archive(f);
  const wrong = await run(f, bytes, { checksum: '0'.repeat(64) });
  assert.notEqual(wrong.code, 0);
  assertUntouched(f);
  const truncated = await run(f, bytes.subarray(0, Math.floor(bytes.length / 2)), { checksum: digest(bytes) });
  assert.notEqual(truncated.code, 0);
  assertUntouched(f);
});

test('missing and unexpected archive members are rejected before extraction', async t => {
  const f = fixture(t);
  for (const selected of [members.slice(0, -1), [...members, 'deploy/deploy-production.sh']]) {
    const result = await run(f, archive(f, selected));
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /Unexpected or missing/);
    assertUntouched(f);
  }
});

test('corrupt image gzip and symlink members cannot reach deployment', async t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.source, members[3]), 'invalid gzip');
  assert.notEqual((await run(f, archive(f))).code, 0);
  assertUntouched(f);
  fs.unlinkSync(path.join(f.source, members[3]));
  fs.symlinkSync('/etc/passwd', path.join(f.source, members[3]));
  const result = await run(f, archive(f));
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /Missing or invalid deploy file/);
  assertUntouched(f);
});

test('invalid image tag fails without creating staging files', async t => {
  const f = fixture(t);
  assert.notEqual((await run(f, archive(f), { tag: 'latest; echo unexpected' })).code, 0);
  assertUntouched(f);
});

test('deployment failure propagates, cleans staging, and releases lock for retry', async t => {
  const f = fixture(t);
  const bytes = archive(f);
  const failed = await run(f, bytes, { env: { FAKE_DEPLOY_EXIT: '42' } });
  assert.equal(failed.code, 42);
  assert.equal(fs.readdirSync(f.project).some(name => name.startsWith('.deploy-')), false);
  assert.equal((await run(f, bytes, { id: '123-2' })).code, 0);
});

test('SSH quoting delivers the receiver and all arguments without consuming archive stdin', async t => {
  const f = fixture(t);
  const bytes = archive(f);
  const quoted = spawnSync('bash', ['-c', 'printf "%q " bash -c "$(cat "$1")" -- example "$2" 888-1 "$3"', '--', receiver, imageTag, digest(bytes)], { encoding: 'utf8' });
  assert.equal(quoted.status, 0, quoted.stderr);
  const result = spawnSync('bash', ['-c', quoted.stdout], { input: bytes, env: { ...process.env, PROJECT_DIR: f.project } });
  assert.equal(result.status, 0, result.stderr.toString());
  assert.ok(fs.existsSync(path.join(f.project, 'events')));
});

test('workflow keeps CI on PRs, serializes main deploy, and uses the receiver', () => {
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/docker-ci.yml'), 'utf8');
  const deploy = workflow.split('  deploy-to-vps:')[1];
  assert.match(deploy, /github\.ref == 'refs\/heads\/main'/);
  assert.match(deploy, /group: hr-production-deploy\n\s+cancel-in-progress: false/);
  assert.match(deploy, /cat deploy\/receive-deploy\.sh/);
  assert.match(deploy, /GITHUB_RUN_ID.*GITHUB_RUN_ATTEMPT/);
  assert.doesNotMatch(deploy, /mv \/var\/www\/HumanResources\/hr-images/);
  assert.match(workflow, /node --test scripts\/test-deploy\.test\.cjs/);
  const production = fs.readFileSync(path.join(root, 'deploy/deploy-production.sh'), 'utf8');
  assert.match(production, /HR_DEPLOY_LOCK_HELD/);
  assert.match(production, /\.deploy\.lock/);
  assert.match(production, /exec flock --close -w 600/);
  assert.match(production, /env HR_DEPLOY_LOCK_HELD=1 bash/);
});
