# Deploying the web app

A Docker stack of the web app and its own Postgres. The pipeline stays on your Mac and sends the
server the tables the web app reads.

## Create the stack in Portainer

1. Stacks → Add stack → Repository. Name it `nse`.
2. Repository URL `https://github.com/rakeshpetit/nse-analysis`, reference `refs/heads/main`,
   compose path `deploy/compose.yaml`.
3. Set the environment variables:

| Variable            | Value                                                                  |
| ------------------- | ---------------------------------------------------------------------- |
| `DB_ADMIN_PASSWORD` | A new password, letters and digits only                                |
| `WEB_DB_PASSWORD`   | Another one, letters and digits only (it goes into a URL)              |
| `WEB_BIND`          | Optional. `127.0.0.1` by default; `0.0.0.0` opens the port to everyone |
| `WEB_PORT`          | Optional, default `3000`                                               |

Both passwords are applied only when the database volume is first created.

## Send the data

From the repo root on your Mac, after `yarn daily`, and again whenever the data changes:

```sh
deploy/publish-data.sh user@server
```

The SSH user must be able to run `docker`. If the database container is not `nse-db-1`, set
`DB_CONTAINER`. Until the first upload, pages show an error.

## Reach it

For HTTPS with no open port, run a Cloudflare quick tunnel on the server:

```sh
docker run -d --name nse-tunnel --restart unless-stopped --network nse_default \
  cloudflare/cloudflared tunnel --no-autoupdate --url http://web:3000
docker logs nse-tunnel   # shows the https://….trycloudflare.com address
```

The address changes when the tunnel container restarts. The app has no login.
