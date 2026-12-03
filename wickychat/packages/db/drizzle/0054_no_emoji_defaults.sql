ALTER TABLE "forum_categories" ALTER COLUMN "emoji" SET DEFAULT 'comments';--> statement-breakpoint
ALTER TABLE "note_assignments" ALTER COLUMN "icon" SET DEFAULT 'pen-to-square';--> statement-breakpoint
ALTER TABLE "notes" ALTER COLUMN "icon" SET DEFAULT 'file-lines';--> statement-breakpoint
UPDATE "forum_categories" SET "emoji" = CASE "emoji" WHEN '💬' THEN 'comments' WHEN '📚' THEN 'book' WHEN '🎭' THEN 'masks-theater' WHEN '💡' THEN 'lightbulb' WHEN '📢' THEN 'bullhorn' ELSE 'comments' END WHERE "emoji" !~ '^[a-z-]+$';--> statement-breakpoint
UPDATE "notes" SET "icon" = CASE "icon" WHEN '📝' THEN 'pen-to-square' WHEN '🧪' THEN 'flask' ELSE 'file-lines' END WHERE "icon" !~ '^[a-z-]+$';--> statement-breakpoint
UPDATE "note_assignments" SET "icon" = CASE "icon" WHEN '🧪' THEN 'flask' ELSE 'pen-to-square' END WHERE "icon" !~ '^[a-z-]+$';
