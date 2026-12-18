import { Site, PageHeader } from "@/components/marketing/site";
import { About } from "@/components/marketing/about";

const title = "About FarmHack AI";
const description = "FarmHack AI helps smallholder farmers in Nigeria investigate crop problems in English, Yoruba, Hausa and Igbo.";

export const metadata = { title: "About FarmHack AI", description };

export default function AboutPage() {
  return (
    <Site>
      <PageHeader title={title} description={description} />
      <About />
    </Site>
  );
}
