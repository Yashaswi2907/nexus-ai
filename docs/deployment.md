# Deployment

## One server with Docker Compose

This is the intended setup.

1. Install Docker and Ollama, copy the project over, and run `make env`.
2. In `.env`, set `ENVIRONMENT=production`, `COOKIE_SECURE=true` and `CORS_ORIGINS=https://your.domain`.
3. Run `make up`.
4. Put a reverse proxy with HTTPS in front of port 3000. It must not buffer responses, or answers won't stream, and it needs a read timeout of several minutes. With Caddy:

   ```
   your.domain {
     reverse_proxy localhost:3000 { flush_interval -1 }
   }
   ```

   Then set `FORWARDED_ALLOW_IPS=172.16.0.0/12` in `.env`, so audit entries and limits use each reader's own address. Do this only behind a proxy that overwrites `X-Forwarded-For`, as Caddy does. Otherwise anyone could fake their address. Don't expose port 3000 directly: set `FRONTEND_PORT=127.0.0.1:3000`.

5. Register the first account and create your organization. Don't seed demo accounts on a public server.

**Back up** the `postgres` and `uploads` volumes together:

```bash
C="docker compose --env-file .env -f infrastructure/docker-compose.yml"
$C exec -T postgres pg_dump -U nexus -Fc nexus > nexus.dump
$C cp backend:/data/uploads ./uploads-backup
```

**Upgrade** with a new copy of the code and `make up`. Migrations run before the API starts.

## Google Cloud Run (outline, not tested)

Nothing here has been deployed. It needs a project with billing, and these pieces:

| Piece | Service | Note |
|---|---|---|
| Frontend | Cloud Run | Build with `--build-arg BACKEND_URL=https://<backend-url>` |
| Backend | Cloud Run, 2 CPU and 4 GB or more, request timeout 3600 s | Keep one instance running with CPU always allocated, because the worker runs inside it |
| PostgreSQL | Cloud SQL | Set `DATABASE_URL` |
| Vectors | Qdrant Cloud, or a VM | Set `QDRANT_URL` and `QDRANT_API_KEY` |
| Files | Cloud Storage volume mount at `/data/uploads` | `services/storage.py` is the only file that touches storage |
| Language model | A GPU VM or Cloud Run with GPU running Ollama | Set `OLLAMA_URL`. Restrict it to private traffic, since Ollama has no authentication |
| Secrets | Secret Manager | `JWT_SECRET`, `DATABASE_URL` |

Run `alembic upgrade head` as a Cloud Run job before each release. With more than one backend instance, set `REDIS_URL` so rate limits are shared.
