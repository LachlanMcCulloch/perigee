# Container acceptance
The foundation gate supplies a non-root multi-stage image and generic compose.yaml with a private bind by default, persistent /data and health check. Provide .env.example without secrets. Verify fresh install, restart, upgrade, restore and isolated disposable test runs. No production host settings belong here.

## Local verification
Use Node 24. Run `docker build -t perigee:local .` and `sh tests/container.sh` to test a disposable non-root container and verify setup stays closed on restart. Compose binds loopback. Configure a trusted HTTPS reverse proxy that preserves Host, with PUBLIC_ORIGIN set to that HTTPS origin without a trailing slash. Set a random BOOTSTRAP_TOKEN privately and remove it after setup. The volume at /data contains private records including original snapshots. See apps/server/identity.md for backup and rollback. Never share a populated volume with a test instance.
