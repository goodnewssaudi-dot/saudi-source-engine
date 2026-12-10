# Cloud storage architecture

Saudi Source Engine uses a dedicated Supabase project for cloud persistence.

## Database
- `publisher_sources`: canonical catalogue of publisher sources.
- `scan_runs`: one record per manual scan.
- `source_scan_results`: immutable per-run source results.
- `source_scan_state`: latest result per source for fast startup.
- `app_settings`: server-managed application settings.

## Private Storage buckets
- `site-assets`
- `scan-archives`
- `source-evidence`

All buckets are private. Server routes access Supabase using server-only environment variables; no secret key is exposed to the browser.

## Application routes
- `GET /api/sources`: reads the catalogue and latest cloud scan state.
- `POST /api/scan-runs` and `PATCH /api/scan-runs`: create and finalize scan history.
- `POST /api/discover`: discover public publisher feeds and persist both history and latest state.
- `GET|POST|DELETE /api/storage`: authenticated private file listing, download, upload, and deletion.
- `GET /api/health`: checks the cloud database connection.

## Security
Row Level Security is enabled on every public table. The source catalogue is publicly readable; scan records, application settings, and Storage objects require the server-only internal key. Storage administration routes also require the server admin header.
