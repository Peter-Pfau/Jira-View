# Product Requirements Document (PRD)

## Product Overview
- **Product name**: Jira Backup Import Dashboard
- **Purpose**: Provide teams with a simple, modern web experience to ingest Jira Backup XML files and explore imported project data.
- **Target users**: Project managers, Jira admins, business analysts who need quick insights from backups without restoring to Jira Server/Data Center.
- **Primary platforms**: Desktop web (responsive down to tablet widths).

## Goals & Success Metrics
- **G1**: Let users import a Jira Backup XML in under 2 minutes.
- **G2**: Surface high-level project insights (issue counts, custom fields, users) immediately after import.
- **G3**: Enable powerful search/filter across imported entities with sub-second perceived response.
- **Success metrics**:
  - 80% of users complete first import without assistance.
  - Time-to-first-result (import complete → dashboard rendered) under 5 minutes for 50MB backup.
  - Search satisfaction score ≥ 4/5 in usability testing.

## Non-Goals
- Editing Jira data.
- Writing changes back to Jira or the XML file.
- Supporting non-XML backup formats.

## User Scenarios
1. **Jira Admin** validates fields after a migration by importing the backup and scanning attribute cards.
2. **Business Analyst** searches for specific issues/users to answer stakeholders questions without restoring the backup.
3. **Support Engineer** spot-checks configuration elements (workflows, statuses) for troubleshooting.

## User Stories
- As a Jira admin, I want to upload a backup file so I can verify project integrity.
- As an analyst, I want to see total counts for issues, projects, users, and custom fields so I can spot anomalies quickly.
- As an analyst, I want to search across issues/users/projects so I can answer stakeholder questions.
- As a support engineer, I want to re-import a newer backup without losing previous settings.

## Experience Principles
- **Modern & calm**: clean typography, generous whitespace, light/dark theming ready.
- **Guided**: contextual helper text during import; empty states clarify next steps.
- **Fast feedback**: show progress and status notifications during parsing/search.

## UX Information Architecture
- **Header**: Left-aligned product title. Right-aligned icons for search (global), notification badge, and kebab menu.
- **Kebab menu**:
  - `Import Backup` (primary entry point; opens modal).
  - `Configuration` (manage parsing settings, optional toggles).
  - `Help & Docs`.
- **Import modal**:
  - Drag-and-drop zone + `Browse` button.
  - File validation summary (size, encoding, schema checks).
  - Progress indicator (eg. linear loader) with cancellable action.
- **Dashboard grid**:
  - Card 1: Issues imported with sub-metrics (by status, by project).
  - Card 2: Projects imported with breakdown of active vs archived.
  - Card 3: Users imported with active/deactivated counts.
  - Card 4: Custom fields imported with type distribution.
  - Each card uses vibrant accent colors, icons, trend badges.
- **Search workspace**:
  - Prominent search bar with filter chips (Entity type, Project, Status).
  - Results list with tabbed views (Issues, Projects, Users, Fields).
  - Detail drawer on selection showing relevant attributes, linked metadata.

## Functional Requirements
1. **Backup Import**
   - Accepts `.zip` (compressed Jira backup) and `.xml` (extracted) files.
   - Validates file structure (presence of entities like `<Issue>`, `<Project>`).
   - Provides visual progress and success/failure messaging.
   - Stores parsed data in memory (initial release) with optional local persistence.
2. **Dashboard Metrics**
   - Display counts for core entities (Issues, Projects, Users, Custom Fields).
   - Update card metrics immediately after import.
   - Provide quick links from cards that pre-filter search results.
3. **Search & Filter**
   - Global search input with typeahead suggestions.
   - Support filters (entity type, project key, status).
   - Highlight matching terms in results.
4. **Configuration & Settings**
   - Modal section for toggling experimental parsers (eg. attachments parsing).
   - Store user preferences (theme, recent files) in local storage.
5. **Notifications**
   - Toast notifications for import success, warnings, and failures.
   - Error logs accessible from header for troubleshooting parse issues.

## Data Model (Initial)
- `Project`: key, name, description, lead, issueCount.
- `Issue`: key, summary, status, assignee, projectKey, updatedAt.
- `User`: username, displayName, email, active.
- `CustomField`: id, name, fieldType, context.
- `ImportMeta`: fileName, size, importedAt, parseDuration, warningCount.

## Technical Approach
- **Frontend**: HTML, modern CSS (CSS variables, flex/grid), vanilla JS (ES modules) with build tooling (Vite or custom Node.js script).
- **Backend**: Node.js Express server handling file upload, streaming XML parse (eg. `sax` parser).
- **State management**: Client-side store (React-like pattern with `Lit` or lightweight pub/sub) – keep dependencies minimal; evaluate Preact if complexity increases.
- **Parsing pipeline**: Stream XML to avoid memory spikes; map entities to structured JSON stored in Node.js cache; expose via REST endpoints (`/import`, `/stats`, `/search`).
- **Deployment**: Containerized Node.js app (Docker) or serverless-friendly (Netlify Functions) depending on scale.

## API Endpoints (MVP)
- `POST /api/import` – accepts file upload, triggers parse, returns job status.
- `GET /api/import/:id/status` – progress updates (0–100%, warnings).
- `GET /api/stats` – returns aggregated counts for dashboard cards.
- `GET /api/search` – query params `q`, `type`, `projectKey`, `status`.
- `GET /api/config` / `POST /api/config` – read/write preferences stored locally.

## Performance & Reliability
- Stream parsing to keep memory under 512MB for 200MB backups.
- Import process should recover from malformed entities (log warnings, continue).
- Add client-side caching for last search results to improve responsiveness.
- Provide retry mechanics for network interruptions during import.

## Security & Privacy
- Process files entirely client-side or within controlled Node.js environment; no data leaves user machine by default.
- Enforce file size limit (configurable, default 500MB).
- Sanitize displayed text to prevent XSS from malicious backup content.
- Offer optional file deletion from server cache after import completes.

## Accessibility
- Contrast ratio ≥ 4.5:1 for text on card backgrounds.
- Keyboard navigable modals, focus management on open/close.
- ARIA labels for buttons, menu items, search filters.

## Analytics (Optional Phase 2)
- Track import success/failure counts (anonymized).
- Monitor search query usage to prioritize entity enhancements.

## Rollout Strategy
1. Internal dogfood with synthetic backups (including provided sample).
2. Closed beta with hand-picked Jira admins; collect feedback on performance.
3. Public launch with documentation, quickstart guide, and changelog.

## Open Questions
- Should we persist parsed backups between sessions?
- Do we need download/export of filtered data?
- How should attachment references be handled (Phase 2?)?

## Acceptance Criteria Summary
- Users can import Jira Backup XML through modal and see dashboard metrics within acceptable performance window.
- Dashboard displays cards with accurate counts and modern styling.
- Search returns filtered results with highlight and quick navigation.
- Configuration modal stores preferences across sessions.

## Appendix
- **Design inspiration**: Material You spacing, glassmorphism accents (subtle blurs), muted gradients.
- **Testing plan**: Unit tests for parsing pipeline, integration tests for upload flow, UI snapshot tests for cards and search states.
