import { getKnowledgeArticles } from "@/lib/data/actions/admin";
import { GuidanceLibrary } from "./guidance-library";

export default async function GuidancePage() {
  const articles = await getKnowledgeArticles();
  return <GuidanceLibrary articles={articles} />;
}
