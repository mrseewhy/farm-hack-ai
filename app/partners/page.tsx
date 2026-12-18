import { Site, PageHeader } from "@/components/marketing/site";
import { Partners } from "@/components/marketing/partners";

const title = "Partners";
const description = "Work with us to test how AI guidance and local expertise can support growers in your community.";

export const metadata = { title: "Partners | FarmHack AI", description };

export default function PartnersPage() {
  return (
    <Site>
      <PageHeader title={title} description={description} />
      <Partners />
    </Site>
  );
}
