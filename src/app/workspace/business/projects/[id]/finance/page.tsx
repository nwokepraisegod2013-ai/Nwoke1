import ProjectFinancePanel from "@/components/finance/ProjectFinancePanel";

export default async function ProjectFinancePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectFinancePanel projectId={id} />;
}
