# InfraOps – Complete Usability & Functional Audit

**Audit Date:** 2026-12-01  
**Scope:** All 28 Next.js App Router pages, global layout/navigation (`Sidebar`, `Header`, `AuthContext`), Express REST APIs, and RBAC enforcement.

---

## Critical Findings

1. **No Demo Mode / Stakeholder Evaluation Path**
   - **Location:** `frontend/src/app/login/page.tsx`, `backend/src/modules/auth/`
   - **Issue:** Users without real SSH-reachable Linux servers or seeded credentials cannot explore InfraOps dashboards, monitoring charts, alerts, or RBAC safely.
   - **Impact:** Stakeholders and evaluators see empty tables and `0` metrics across `/`, `/servers`, `/monitoring`, and `/alerts`.

2. **Mobile & Tablet Navigation Broken (`Sidebar.tsx`)**
   - **Location:** `frontend/src/components/layout/Sidebar.tsx`
   - **Issue:** Sidebar renders as a permanent flex column (`w-64` or `w-20`) with no mobile drawer or responsive breakpoint (`md:hidden` / slide-over). On `390×844` mobile viewports, the sidebar squeezes main content into a narrow strip and causes horizontal overflow.
   - **Impact:** Unusable on mobile devices and cramped on `768×1024` tablets.

3. **Non-Functional / Decorative Controls in Global Header (`Header.tsx`)**
   - **Location:** `frontend/src/components/layout/Header.tsx`
   - **Issues:**
     - Global search bar (`Search servers, IPs, containers, or assets... (Ctrl + K)`) has no `onChange`, no `Ctrl+K` listener, and no search behavior; its fixed `w-96` width also overflows mobile screens.
     - `Quick Terminal` button has no `onClick` handler or SSH console implementation.
     - Notification Bell displays a hardcoded pulsing red dot (`bg-destructive`) with no `onClick` handler or real alert count.
     - Environment badge is hardcoded to `Development`.
   - **Impact:** Misleads users with fake interactive controls and fake unread alert indicators.

---

## High Findings

4. **Fake SSO/LDAP & Dead Links on Login Page (`login/page.tsx`)**
   - **Location:** `frontend/src/app/login/page.tsx`
   - **Issues:** `OIDC / SAML` and `LDAP / AD` buttons have no handlers; `Forgot password?` points to `#`; `← Back to Infrastructure Dashboard` links to `/` which immediately redirects back to `/login` when unauthenticated.

5. **Parent Sidebar Item Not Highlighted on Nested Routes (`Sidebar.tsx`)**
   - **Location:** `frontend/src/components/layout/Sidebar.tsx` (`line 109`)
   - **Issue:** Active check uses `pathname === item.href`, so `/monitoring/servers`, `/alerts/rules`, `/infrastructure/software`, and `/settings/roles` do not highlight their parent sidebar item.

6. **Unimplemented AI Assistant Placeholder (`ai-assistant/page.tsx`)**
   - **Location:** `frontend/src/app/ai-assistant/page.tsx`
   - **Issue:** Renders an empty `ModuleShell` with no functionality, while `Sidebar.tsx` advertises it with an `AI` badge.

7. **Hardcoded Decorative Worker Status in Sidebar Footer (`Sidebar.tsx`)**
   - **Location:** `frontend/src/components/layout/Sidebar.tsx` (`lines 154–167`)
   - **Issue:** Always displays `Worker Node Active — Syncing infrastructure...` regardless of actual backend/worker health.

---

## Medium Findings

8. **Missing Client-Side Search & Filter on `/docker` and `/websites`**
   - **Location:** `frontend/src/app/docker/page.tsx`, `frontend/src/app/websites/page.tsx`
   - **Issue:** Unlike `/alerts` and `/infrastructure/software`, `/docker` and `/websites` lack search/status filters for large inventories.

9. **Confirmation Dialogs Missing for Destructive Actions**
   - **Location:** `frontend/src/app/alerts/rules/page.tsx`, `frontend/src/app/alerts/notifications/page.tsx`, `frontend/src/components/assets/AssetInventoryView.tsx`
   - **Issue:** Clicking delete on custom rules, notification channels, or assets executes immediately without a confirmation prompt.

10. **Inconsistent Loading & Error States Across Pages**
    - **Location:** `frontend/src/app/page.tsx`, `frontend/src/app/monitoring/*`, `frontend/src/app/reports/page.tsx`
    - **Issue:** Some pages show plain text `"Loading..."` instead of consistent skeletons or actionable retry banners on API failure.

---

## Low Findings

11. **Report Export Buttons Use `window.open` Without Inline Feedback**
    - **Location:** `frontend/src/app/reports/page.tsx`
    - **Issue:** `window.open` can be blocked by popup blockers; a direct anchor download or `fetch` blob download with feedback is more reliable.

12. **Auth Loading Screen Flicker**
    - **Location:** `frontend/src/context/AuthContext.tsx`
    - **Issue:** Protected pages render briefly before `refreshUser()` completes and redirects to `/login`.
