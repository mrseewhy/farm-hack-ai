import { Site, PageHeader } from "@/components/marketing/site";
import { Partners } from "@/components/marketing/partners";

const title = "Partners";
const description = "Work with us to improve crop health support for Nigerian growers through local pilots and independent agricultural review.";

export const metadata = { title: "Partners | FarmHack AI", description };

export default function PartnersPage() {
  return (
    <Site>
      <PageHeader title={title} description={description} />
      <Partners />
    </Site>
  );
}
