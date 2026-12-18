import { Site, PageHeader, contactDetails } from "@/components/marketing/site";
import { HowItWorks } from "@/components/marketing/how-it-works";

const title = "How it Works";
const description = "Follow a tomato grower’s question from the first yellow leaf to a photo, an assessment and a follow-up in the field.";

export const metadata = { title: "How it Works | FarmHack AI", description };

export default function HowItWorksPage() {
  return (
    <Site>
      <PageHeader title={title} description={description} />
      <HowItWorks whatsappUrl={contactDetails().whatsappUrl} />
    </Site>
  );
}
