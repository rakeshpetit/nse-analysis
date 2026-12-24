# Deploying the web app

The web app runs as the `momo-screener` container on the VPS, next to the other services. Its
compose block and first-time setup are in the `VPS-config` repo. The pipeline stays on your Mac.

```sh
export VPS_HOST=user@server
deploy/ship-app.sh                # after a code change
deploy/ship-app.sh "" rollback    # back to the previous image
deploy/publish-data.sh            # after `yarn daily`
```

`ship-app.sh` needs Docker running on the Mac and builds what is in the working tree. Both
scripts need SSH access as a user who can run `docker`.
