# API

Base path `/api/v1`. The complete, generated reference is at `/api/docs` on the running backend.

## Conventions

- **Authentication:** `Authorization: Bearer <access_token>`. Tokens last 15 minutes. `POST /auth/refresh` uses the HttpOnly cookie to issue a new one.
- **Organization:** taken from the token and checked against the database. It is never a parameter. Unknown body fields are rejected.
- **Errors:** always the same shape. A record you can't access answers `404`, the same as one that doesn't exist.

```json
{ "error": { "code": "duplicate_document", "message": "This file is already in the library as \"Travel policy\".", "request_id": "3f0c…", "details": { "document_id": "…" } } }
```

- **Request IDs:** every response has `X-Request-ID`. Send your own (8 to 64 letters, digits or hyphens) to trace a call.
- **Pages:** `page` and `page_size`, answered as `{ items, total, page, page_size }`.
- **Rate limits:** `429` with `Retry-After`.

## Endpoints

| Area | Endpoints | Who |
|---|---|---|
| Sign-in | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/switch-organization`, `GET /auth/invitations/{token}` | Anyone, or signed in |
| Profile | `GET PATCH /users/me`, `POST /users/me/password`, `POST /organizations` | Signed in |
| Documents | `GET /documents`, `POST /documents/upload`, `GET PATCH DELETE /documents/{id}`, `POST /documents/{id}/versions`, `/documents/{id}/reindex`, `GET /documents/{id}/content`, `/documents/{id}/download` | Readers. Changes: uploader, department manager, admin |
| Access | `GET POST /documents/{id}/permissions`, `DELETE /documents/{id}/permissions/{permission_id}` | As above |
| Knowledge | `POST /search`, `POST /compare`, `GET /departments` | Members |
| Chat | `POST /chat`, `POST /chat/stream`, `GET /conversations`, `GET PATCH DELETE /conversations/{id}`, `PUT /messages/{id}/feedback` | The conversation's owner |
| Analytics | `GET /analytics/overview?days=30&tz=Asia/Kolkata` | Members see their own, admins see all |
| Administration | `GET /admin/overview`, `/admin/users`, `/admin/roles`, `/admin/invitations`, `/admin/departments`, `/admin/settings`, `/admin/audit-logs`, `/admin/audit-logs/export`, `/admin/monitoring`, `/admin/health`, and their `POST`, `PATCH`, `DELETE` forms | Admin. Managers can list their department |
| Evaluation | `GET /evaluations/options`, `POST /evaluations/run`, `GET /evaluations/results`, `/evaluations/results/{id}`, `/evaluations/results/{id}/export` | Admin |
| Platform | `GET /platform/overview`, `PATCH /platform/organizations/{id}` | Super admin |
| Health | `GET /api/health/live`, `/api/health/ready` (no version prefix) | Anyone |

## Examples

```bash
API=http://localhost:8000/api/v1
TOKEN=$(curl -s $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@nexus.example","password":"NexusDemo!2026"}' | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')

curl -s $API/search -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"query":"audit log retention","strategy":"hybrid_rerank","top_k":3}'

curl -s $API/documents/upload -H "Authorization: Bearer $TOKEN" -F files=@policy.pdf -F access_level=organization
```

Uploads answer `207` with one entry per file, so a bad file doesn't block the others.

### Streaming

```bash
curl -N $API/chat/stream -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"message":"How long are audit logs kept?"}'
```

| Event `type` | Meaning |
|---|---|
| `conversation` | Conversation and question were saved |
| `run` | Agent run started, with the engine in use |
| `step` | An agent step started or finished, with duration and detail |
| `token` | Part of the unverified draft |
| `draft_reset` | Discard the draft, a rewrite follows |
| `notice` | Something the reader should know, such as the model stopping |
| `message` | The verified answer with citations. Replaces the draft |
| `error` | The run failed. The question is kept |

Lines starting with `:` are keep-alives.
