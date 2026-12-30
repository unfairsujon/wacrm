# AI Webhook Error Logging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement robust error logging for the AI autoreply and WhatsApp webhook systems to improve observability and debugging in the live production environment.

**Architecture:** Create an `automation_logs` entry for significant failures within the `processMessage` and `processWebhook` functions. We will ensure that this logging doesn't block the webhook response, maintaining Meta's 20s timeout requirement.

**Tech Stack:** Next.js (App Router), Supabase JS, TypeScript.

**Spec:** Current `src/app/api/whatsapp/webhook/route.ts` and `src/app/api/ai/autoreply/[conversationId]/route.ts`.

## Global Constraints

- No blocking operations in the webhook response path.
- All logs must be scoped by `accountId` for multi-tenant isolation.
- Error handling must not cause webhook retry loops.

## Review Focus

- **Webhook Timeout:** Ensuring `after()` callback handles the logging without impacting the 200 OK response.
- **Database Load:** Preventing excessive logging from overwhelming the `automation_logs` table (using selective logging).
- **Security:** Ensuring the loggers do not leak sensitive PII in error messages.
- **Concurrency:** Ensuring multiple parallel webhook events don't race while writing logs.
- **Silent Failures:** Ensuring logging errors themselves don't propagate to the webhook handler and break message processing.

---

### Task 1: Create Automation Log Utility

**Files:**
- Create: `src/lib/logs/automation-logger.ts`

**Interfaces:**
- Produces: `logAutomationError(supabase: any, accountId: string, error: Error | unknown, context: object)`

- [ ] **Step 1: Create `src/lib/logs/automation-logger.ts`**
  Implement the function to insert into `automation_logs`.

- [ ] **Step 2: Commit**
  `git add src/lib/logs/automation-logger.ts`
  `git commit -m "feat: add automation error logger utility"`

### Task 2: Integrate Logger into Webhook Handler

**Files:**
- Modify: `src/app/api/whatsapp/webhook/route.ts`

**Interfaces:**
- Consumes: `logAutomationError` from `Task 1`

- [ ] **Step 1: Import `logAutomationError` into `webhook/route.ts`**

- [ ] **Step 2: Update `processMessage` catch blocks to call the logger**
  Wrap critical errors in `processMessage` with the logger.

- [ ] **Step 3: Commit**
  `git add src/app/api/whatsapp/webhook/route.ts`
  `git commit -m "feat: integrate automation logger in webhook handler"`

### Task 3: Integrate Logger into AI Autoreply

**Files:**
- Modify: `src/app/api/ai/autoreply/[conversationId]/route.ts`

**Interfaces:**
- Consumes: `logAutomationError` from `Task 1`

- [ ] **Step 1: Import `logAutomationError`**

- [ ] **Step 2: Update catch blocks and error paths to log failures**

- [ ] **Step 3: Commit**
  `git add src/app/api/ai/autoreply/[conversationId]/route.ts`
  `git commit -m "feat: integrate automation logger in ai autoreply"`
