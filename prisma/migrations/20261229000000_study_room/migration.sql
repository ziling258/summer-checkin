ALTER TABLE "user" ADD COLUMN "roomStyle" JSONB;
ALTER TABLE "studyrecord" ADD COLUMN "planId" TEXT, ADD COLUMN "todoId" TEXT;
ALTER TABLE "studyrecord" ADD CONSTRAINT "studyrecord_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "studyrecord" ADD CONSTRAINT "studyrecord_todoId_fkey" FOREIGN KEY ("todoId") REFERENCES "todo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "chatmessage" ADD COLUMN "room" TEXT NOT NULL DEFAULT '大厅';
CREATE INDEX "chatmessage_room_createdAt_idx" ON "chatmessage"("room","createdAt");
