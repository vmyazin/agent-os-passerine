CREATE TABLE "project_documents" (
	"project_id" text NOT NULL,
	"key" text NOT NULL,
	"revision" integer NOT NULL,
	"data" jsonb NOT NULL,
	CONSTRAINT "project_documents_project_id_key_pk" PRIMARY KEY("project_id","key")
);
--> statement-breakpoint
ALTER TABLE "project_documents" ADD CONSTRAINT "project_documents_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;