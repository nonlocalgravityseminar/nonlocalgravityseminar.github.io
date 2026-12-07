# Form receiver (Cloudflare Worker)

Receives `POST /register` and `POST /talk`, validates the JSON, and creates an
issue in the private data repository. Optionally sends an email through Resend.

## Deploy

1. Create a **private** GitHub repository for submissions, e.g.
   `USER/nonlocal-gravity-data`.
2. Create a fine-grained token with **Issues: Read and write** on that
   repository only (Metadata: Read).
3. Edit `wrangler.toml`:

   ```toml
   [vars]
   GITHUB_REPO = "USER/nonlocal-gravity-data"
   ALLOWED_ORIGINS = "https://USER.github.io,http://127.0.0.1:8000"
   ```

4. Deploy:

   ```sh
   npx wrangler login
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler deploy
   ```

5. Put the resulting URL into `site.formEndpoint` in `../data/seminar.json`
   and rebuild the site.

## Local development

```sh
npx wrangler dev
```

Create `.dev.vars` (git-ignored) for local secrets:

```
GITHUB_TOKEN=github_pat_...
```

`wrangler dev` reads `GITHUB_REPO` and `ALLOWED_ORIGINS` from `wrangler.toml`.
Point `site.formEndpoint` at `http://127.0.0.1:8787` temporarily to test the
forms locally, then change it back before deploying. Use a throwaway data
repository if you do not want test issues in the real one.

## Routes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Health check, returns `{"ok":true}` |
| `POST` | `/register` | Registration: name, email, affiliation, public |
| `POST` | `/talk` | Talk proposal: title, speaker, email, affiliation, preferredDate, abstract, references, notes |

All requests must be JSON. The Worker rejects unknown origins, oversized
bodies, invalid emails, and submissions that fill the honeypot or arrive less
than two seconds after the form loaded.

## Optional email

Set `RESEND_API_KEY`, `ADMIN_EMAIL`, and `EMAIL_FROM` as Worker secrets/vars.
Without them the Worker still creates the GitHub issue; GitHub notifications
for the private repository are the fallback.
