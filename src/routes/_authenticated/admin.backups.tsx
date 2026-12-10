import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/PageHeader";
import { BackupStudio } from "@/components/app/BackupStudio";
export const Route = createFileRoute("/_authenticated/admin/backups")({ head: () => ({ meta: [
  { title: "Backup services — Staggerly Admin" }, { name: "description", content: "Configure primary and backup services and find matching delivery services." }, { property: "og:title", content: "Backup services — Staggerly Admin" }, { property: "og:description", content: "Manage compatible backup services, reference costs and dispatch activity." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
] }), component: BackupsPage });
function BackupsPage() { return <><PageHeader title="Backup services & finder" /><BackupStudio /></>; }
