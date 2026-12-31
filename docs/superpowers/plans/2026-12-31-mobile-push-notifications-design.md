# Mobile Push Notification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Web Push Notifications for Android and iOS (as PWA) to ensure agents receive instant alerts for new inbound messages.

**Architecture:** 
1. Service Worker: Handles background message reception.
2. Permission Handler: Logic in `dashboard-shell.tsx` to request notifications.
3. Push API Integration: Browser-native push notification dispatch.

**Tech Stack:** Next.js, Service Workers, Web Push API, Supabase.

**Spec:** Current CRM notification requirements.

## Global Constraints

- Must work on Chrome/Android and iOS (PWA mode).
- Service worker registration must not block initial page load.
- User permission must be requested explicitly.

## Review Focus

- **Permission Handling:** Ensuring users aren't spammed with requests.
- **Service Worker Lifecycle:** Managing registration and updates correctly.
- **Device Compatibility:** iOS PWA push notification nuances.
- **Data Integrity:** Ensuring push notifications are linked to specific accounts.
- **Battery/Performance:** Service worker efficiency for background tasks.

---

### Task 1: Service Worker Setup

**Files:**
- Create: `public/sw.js`

- [ ] **Step 1: Create `public/sw.js`**
  Add logic to handle `push` events and show notifications.

- [ ] **Step 2: Commit**
  `git add public/sw.js`
  `git commit -m "feat: add service worker for push notifications"`

### Task 2: Notification Permission Logic

**Files:**
- Modify: `src/components/layout/sidebar.tsx` or `src/app/(dashboard)/dashboard-shell.tsx`

**Interfaces:**
- Consumes: `Notification API`

- [ ] **Step 1: Implement Permission Request UI**
  Add a button or banner in the dashboard shell to request notification permissions.

- [ ] **Step 2: Implement Registration Logic**
  Register the service worker when the page loads.

- [ ] **Step 3: Commit**
  `git add src/app/(dashboard)/dashboard-shell.tsx`
  `git commit -m "feat: add notification permission and sw registration"`

### Task 3: Backend Dispatch Integration

**Files:**
- Modify: `src/lib/notifications/push.ts`

- [ ] **Step 1: Update push dispatch logic**
  Ensure notifications are dispatched to subscribed endpoints.

- [ ] **Step 2: Commit**
  `git add src/lib/notifications/push.ts`
  `git commit -m "feat: integrate backend push notification dispatch"`
