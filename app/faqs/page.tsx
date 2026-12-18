import { Site, PageHeader, contactDetails } from "@/components/marketing/site";
import { FAQBrowser } from "@/components/marketing/faq-browser";
import { NextStep } from "@/components/marketing/inner-page";
import { dailyAssessmentLimit } from "@/lib/rate-limit";

const title = "FAQs";
const description = "Find answers about crop questions, photos, your account and partnerships.";

export const metadata = { title: "FAQs | FarmHack AI", description };

export default function QuestionsPage() {
  return (
    <Site>
      <PageHeader title={title} description={description} />
      <FAQBrowser whatsappUrl={contactDetails().whatsappUrl} limit={dailyAssessmentLimit()} />
      <NextStep title="Have a question about your crop?" text="Describe what changed, when you noticed it and which plants are affected." href="/chat" label="Ask FarmHack AI" />
    </Site>
  );
}
