import { Site, PageHeader, contactDetails } from "@/components/marketing/site";
import { FAQBrowser } from "@/components/marketing/faq-browser";
import { NextStep } from "@/components/marketing/inner-page";
import { dailyAssessmentLimit } from "@/lib/rate-limit";

const title = "FAQs";
const description = "Find help with crop questions, photo uploads, saved chats, privacy and working with FarmHack AI.";

export const metadata = { title: "FAQs | FarmHack AI", description };

export default function QuestionsPage() {
  return (
    <Site>
      <PageHeader title={title} description={description} />
      <FAQBrowser whatsappUrl={contactDetails().whatsappUrl} limit={dailyAssessmentLimit()} />
      <NextStep title="Still have a question?" text="Tell us what you were trying to do and where you got stuck. For questions about your plants, use the crop chat." href="/contact" label="Contact our team" />
    </Site>
  );
}
