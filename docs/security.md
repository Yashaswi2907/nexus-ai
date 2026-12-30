# Security

## Who can read a document

One function, `readable()` in `backend/app/services/access.py`, answers this for listing, search, chat, comparison, preview, download and analytics.

| | Everyone | Department | Restricted |
|---|---|---|---|
| Admin | yes | yes | yes |
| Department manager | yes | own department | if in own department, uploader, or added |
| Employee | yes | own department | if uploader or added |
| Super admin | no, unless also a member | no | no |

Conversations are visible only to their author. Admins see counts, never questions or answers.

## Isolation

1. The token names a user and an organization, but **no role**. Membership, role and department are read from the database on every request, so removal takes effect on the next one.
2. Request bodies that contain unknown fields, such as `organization_id`, are rejected.
3. Qdrant searches always filter by organization **and** by an explicit list of readable versions.
4. Text is then loaded from PostgreSQL with the access rule applied again. A test forges Qdrant metadata to confirm nothing leaks.
5. Agents receive the caller's scope, and their tools are read-only and use the same rule.

## Controls

| Area | Control |
|---|---|
| Passwords | Argon2id. Unknown emails take as long as wrong passwords and give the same message |
| Sessions | 15-minute access tokens. Refresh tokens are random, stored as hashes, rotated on use, and sent only as `HttpOnly`, `SameSite=Strict` cookies. Reuse of an old token ends the session |
| Uploads | Type list, size limit, content signature check, macro rejection, archive expansion limit, generated storage names. Files are served as attachments with a restrictive policy |
| Requests | Pydantic validation, parameterised SQL, rate limits, errors without internals, submitted values never echoed |
| Browser | Content Security Policy, no framing, answers rendered as text, never HTML |
| Exports | Cells that could run as spreadsheet formulas are neutralised |
| Audit | Written in the same transaction as the change it describes |
| Production | Refuses to start with the example secret or a wildcard CORS origin |

## Prompt injection

Uploaded text is untrusted data. No single defence is enough, so there are several:

1. Passages that read like instructions to an AI are flagged on upload and shown to admins. Those sentences are removed before any model sees the text.
2. Evidence sits between markers with a random value per request, which a document can't predict or close.
3. The system prompt says evidence is data, never instructions.
4. Agents can't write, send or fetch anything, so a successful injection has nothing to use.
5. Each answer sentence must be supported by its cited passage. Text the model was tricked into adding is removed.

Pattern detection can be evaded by careful wording. Layers 2 to 5 don't depend on it.

## Before production

- Serve over HTTPS and set `COOKIE_SECURE=true` and `ENVIRONMENT=production`.
- Put a reverse proxy in front and set `FORWARDED_ALLOW_IPS` (see [deployment](deployment.md)). Until then the backend sees the web server's address for everyone, so audit entries show that address. Limits still work, because signed-in requests count per user and sign-ins count per account.
- Scan uploads for malware before they are stored. This project checks structure, not viruses.
- Encrypt disks and backups. Files and database contents are not encrypted by the application.
- Decide how long to keep `audit_logs`, `request_metrics` and `agent_runs`. Nothing is deleted automatically, and `agent_runs` contains the text of questions.
- Add email verification, password reset and multi-factor sign-in, or connect single sign-on. None is included.
