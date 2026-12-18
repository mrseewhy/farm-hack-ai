import { Site, PageHeader } from "@/components/marketing/site";
import { About } from "@/components/marketing/about";

const title = "About FarmHack AI";
const description = "We help growers recognise changes in their crops, explore possible causes and decide when to ask a local expert.";

export const metadata = { title: "About FarmHack AI", description };

export default function AboutPage() {
  return (
    <Site>
      <PageHeader title={title} description={description} />
      <About />
    </Site>
  );
}
