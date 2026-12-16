ALTER TABLE "notifications" ADD COLUMN "workspace_id" UUID;

ALTER TABLE "notifications"
ADD CONSTRAINT "notifications_workspace_id_fkey"
FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "notifications_workspace_id_user_id_read_at_created_at_idx"
ON "notifications"("workspace_id", "user_id", "read_at", "created_at");
