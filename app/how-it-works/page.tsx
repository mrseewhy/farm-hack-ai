import { Site, PageHeader, contactDetails } from "@/components/marketing/site";
import { HowItWorks } from "@/components/marketing/how-it-works";

const title = "How it works";
const description = "See how a tomato grower can use a photo and a few observations to decide what to check in the field.";

export const metadata = { title: "How it works | FarmHack AI", description };

export default function HowItWorksPage() {
  return (
    <Site>
      <PageHeader title={title} description={description} />
      <HowItWorks whatsappUrl={contactDetails().whatsappUrl} />
    </Site>
  );
}
