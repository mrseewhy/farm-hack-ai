import { Site, PageHeader } from "@/components/marketing/site";
import { Partners } from "@/components/marketing/partners";

const title = "Partners";
const description = "Work with us to design a paid pilot for your farming community, from the first crop question to a local expert’s follow-up.";

export const metadata = { title: "Partners | FarmHack AI", description };

export default function PartnersPage() {
  return (
    <Site>
      <PageHeader title={title} description={description} />
      <Partners />
    </Site>
  );
}
