# InfraOps – Known Limitations & Incomplete Features

1. **Browser Automation / Visual Screenshot Verification**
   - Live Chrome DevTools browser automation could not connect (`DevToolsActivePort` not found / remote debugging not enabled on the host Chrome instance). Responsive layout checks (`1920×1080`, `1366×768`, `768×1024`, `390×844`) and live browser screenshots require enabling Chrome remote debugging (`chrome://inspect/#remote-debugging`).

2. **AI Assistant (`/ai-assistant`)**
   - Currently a placeholder `ModuleShell` page (`frontend/src/app/ai-assistant/page.tsx`). Removed from the main sidebar navigation until an LLM/diagnostics backend is implemented so users are not presented with a non-functional feature.

3. **Live Remote Linux SSH Targets**
   - No external SSH-reachable Linux host is configured in the local Docker Compose environment; SSH discovery, monitoring collectors, and runbook execution were verified using mocked SSH executors, local TCP/HTTP/SMTP test servers, and live PostgreSQL/Redis containers.

4. **Demo Mode Scope**
   - Demo Mode simulates 12 servers, Docker, websites, monitoring snapshots, alerts, rules, users, roles, reports, and audit logs in an isolated per-session Redis dataset (`24h` TTL). Creating custom alert rules or notification channels in Demo Mode is restricted to read/toggle operations on the demo ruleset.
