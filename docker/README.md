# Container acceptance
The foundation gate supplies a non-root multi-stage image and generic compose.yaml with a private bind by default, persistent /data and health check. Provide .env.example without secrets. Verify fresh install, restart, upgrade, restore and isolated disposable test runs. No production host settings belong here.
