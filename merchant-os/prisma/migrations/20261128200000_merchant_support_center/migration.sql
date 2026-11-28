CREATE TABLE "support_tickets" (
  "id" TEXT PRIMARY KEY, "ticketNumber" TEXT NOT NULL UNIQUE, "merchantId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL, "requestKey" TEXT NOT NULL UNIQUE,
  "kind" TEXT NOT NULL DEFAULT 'SUPPORT' CHECK ("kind" IN ('SUPPORT','COMPLAINT')),
  "category" TEXT NOT NULL CHECK ("category" IN ('SUBSCRIPTION','PAYMENT','TECHNICAL','ORDERS','OTHER')),
  "priority" TEXT NOT NULL DEFAULT 'NORMAL' CHECK ("priority" IN ('NORMAL','HIGH')),
  "status" TEXT NOT NULL DEFAULT 'WAITING_SUPPORT' CHECK ("status" IN ('WAITING_SUPPORT','WAITING_MERCHANT','RESOLVED','CLOSED')),
  "title" TEXT NOT NULL, "subscriptionRequestId" TEXT, "assignedToId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "support_tickets_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "merchants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "support_tickets_merchantId_updatedAt_idx" ON "support_tickets"("merchantId","updatedAt");
CREATE INDEX "support_tickets_status_updatedAt_idx" ON "support_tickets"("status","updatedAt");
CREATE TABLE "support_messages" (
  "id" TEXT PRIMARY KEY, "ticketId" TEXT NOT NULL, "requestKey" TEXT NOT NULL UNIQUE,
  "senderId" TEXT NOT NULL, "senderType" TEXT NOT NULL CHECK ("senderType" IN ('MERCHANT','SUPPORT','SYSTEM')),
  "senderName" TEXT NOT NULL, "content" TEXT NOT NULL, "isInternalNote" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_messages_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "support_messages_ticketId_createdAt_idx" ON "support_messages"("ticketId","createdAt");
CREATE TABLE "platform_support_settings" ("id" TEXT PRIMARY KEY DEFAULT 'GLOBAL', "whatsappPhone" TEXT NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL);
INSERT INTO "platform_support_settings" ("id","whatsappPhone","updatedAt") VALUES ('GLOBAL','+249915970000',CURRENT_TIMESTAMP);
