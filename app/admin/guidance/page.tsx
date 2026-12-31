import { getGuidanceExperts, getKnowledgeArticles } from "@/lib/data/actions/admin";
import { GuidanceLibrary } from "./guidance-library";

export default async function GuidancePage() {
  const [articles, people] = await Promise.all([getKnowledgeArticles(), getGuidanceExperts()]);
  return <GuidanceLibrary articles={articles} people={people} />;
}
