# Production deployment isolation

## Problem and scope

Deploy jobs for SCRUM-20, SCRUM-24 and SCRUM-31 overlapped. The old receiver
extracted every package into the same project directory, then moved the same
`hr-images.tar.gz` to `/tmp`. SCRUM-24 failed at that move. Shared filenames allow
one deployment to consume another deployment's archive; overlapping runs are
confirmed, but the server-side sequence causing that particular failure is not.

This fix only changes deployment coordination and package delivery. Application
logic, images, Compose service definitions, database migrations, n8n workflows,
health checks and rollback behavior are preserved.

## Behavior

- Production deploy runs only from `main`. PR lint, tests and builds remain active.
- GitHub concurrency group `hr-production-deploy` permits one running deploy.
  `cancel-in-progress: false` avoids interrupting a deployment for a newer push.
  GitHub's default pending-run policy can replace an older queued job with a newer
  one; this is not a promise to deploy every intermediate commit in FIFO order.
- Each SSH attempt receives its package into a unique `.deploy-RUN-ATTEMPT.*`
  directory under `/var/www/HumanResources`; there is no shared image archive.
- A stalled transfer stops after 20 minutes. The receiver checks the whole-package
  SHA-256, exact file list, regular-file types and image gzip integrity before
  publishing configuration or starting deployment.
- A VPS `flock` on `.deploy.lock` protects configuration publication, deployment,
  health checks and rollback. Direct calls to the updated production script use
  the same lock. Lock acquisition waits at most 10 minutes.
- The production script receives its private image archive path. Temporary files
  are removed on normal completion/failure and handled termination. SIGKILL or a
  machine crash can leave a staging directory; do not remove one used by an active
  job. The OS releases process locks when their owners exit.
- The GitHub deploy job has a 60-minute limit. Existing SSH authentication,
  host-key handling and network settings are unchanged. These changes cannot fix
  a slow or unreachable SSH endpoint, or make an interrupted deploy transactional.

## Validation and rollout

```bash
bash -n deploy/receive-deploy.sh deploy/deploy-production.sh
node --test scripts/test-deploy.test.cjs
```

The tests use temporary directories and a fake deployment script: successful
delivery, concurrent deliveries, truncated transfers, incorrect checksums,
missing/duplicate members, corrupt gzip, symlinks, invalid tags, deployment failure
and retry, remote-command quoting and workflow wiring. No Docker, SSH, database or
n8n connection is made. The backend CI job also runs these checks.

Review and commit separately from SCRUM-30. After merging, deploy the current
`main`; do not rerun older workflow revisions. Wait for any jobs using the old
receiver to finish first: those revisions do not acquire the new lock. A real VPS
deployment and verification of the running image tags remain necessary after
review; neither has been executed as part of this local fix.

GitHub concurrency reference:
https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency
