# Signal North — signalnorthdata.com

Static marketing and technical trust site for **Signal North** and **NorthTrace (powered by Veyra AI)**, deployed on Netlify.

## Pages

- `/` (`index.html`) — Signal North advisory overview, native 60fps Canvas/CSS brand reveal, Blueprint & Engagements, and Netlify contact form (`signal-north-inquiry`)
- `/northtrace/` (`northtrace/index.html`) — Data Trust Sprint overview, interactive 6-step deterministic fix replay stepper, 5-question executive FAQ, SQL Server assessment, and sprint inquiry form (`northtrace-sprint-inquiry`)
- `/northtrace/sample-report/` (`northtrace/sample-report/index.html`) — Synthetic November 2026 findings report generated from `trustsprint/report.py` with Print / Save PDF support
- `/northtrace/security/` (`northtrace/security/index.html`) — IT, Security & Legal data-handling reference covering M3 controls and zero-egress client-hosted Docker
- `/404.html` — Branded 404 page

## Local Preview

```bash
python3 -m http.server 8081 --directory .
```

Then open http://localhost:8081/.

## Deployment

Configured via `netlify.toml` (`publish = "."`, no build step required). Pushing to `main` triggers an automatic production deploy on Netlify; pull requests generate Deploy Previews.
