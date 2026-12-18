import Link from "next/link";
import Image from "next/image";
import { ArrowRight, ArrowUpRight, Camera, Check, MessageCircle, Smartphone } from "lucide-react";
import tomatoLeaf from "@/public/images/yellow-tomato-leaf.png";
import { NextStep, action, body, heading, section, subheading, textLink } from "./inner-page";

const report = [
  ["Which crop?", "Choose Tomato, Pepper, Maize, Cassava or Yam. For another crop, choose “Other / not sure” and type its name."],
  ["What changed?", "Describe the first sign you noticed. Include when it started and whether it affects one plant, one row or the whole field."],
  ["What else happened?", "Mention recent rain, changes in watering or anything you’ve already tried. Choose English, Yoruba, Hausa or Igbo before you send."],
];

const reply = [
  ["Observed signs", "Check that the reply describes what you saw. For these tomatoes, the older leaves changed first and the new growth is still green."],
  ["Possible causes", "These are explanations to investigate. A photo of a yellow leaf alone can’t establish why it changed."],
  ["Things to check", "Take the questions back to the field. For example, are the yellow leaves all on plants in the same part of the row?"],
  ["Suggested actions", "Start with observations you can make now. Keep a note of what you find so you can compare it with the next visit."],
  ["Uncertainty and local help", "High uncertainty means several explanations are still possible. Even a low uncertainty rating can be wrong. If plants are declining quickly or you’re considering a chemical treatment, ask an extension officer or agronomist to inspect the crop."],
];

export function HowItWorks({ whatsappUrl }: { whatsappUrl?: string }) {
  return (
    <>
      <section className={`${section} grid items-start gap-8 lg:grid-cols-2 lg:gap-16 xl:gap-24`}>
        <div>
          <p className="mb-4 text-sm font-semibold text-primary">01 &nbsp; / &nbsp; Describe the problem</p>
          <h2 className={heading}>Start with what you can see</h2>
          <p className={`${body} mt-5`}>You can ask a question without knowing the name of a pest or disease. A few details make it easier to narrow down what to check.</p>
          <figure className="mt-7 rounded-2xl bg-sidebar p-6 sm:p-8">
            <figcaption className="text-sm font-semibold text-primary">A tomato grower’s question</figcaption>
            <blockquote className="mt-3 font-heading text-xl leading-snug font-medium tracking-tight sm:text-2xl">“The lower leaves on four of my tomato plants started turning yellow three days ago. The new leaves are still green. It rained heavily last week. What should I check?”</blockquote>
          </figure>
        </div>
        <dl className="divide-y border-y">
          {report.map(([title, text]) => (
            <div key={title} className="py-6">
              <dt className={subheading}>{title}</dt>
              <dd className="mt-2 leading-relaxed text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="bg-sidebar">
        <div className={`${section} grid items-center gap-8 md:grid-cols-2 lg:gap-16 xl:gap-24`}>
          <Image
            src={tomatoLeaf}
            loading="eager"
            alt="A close view of a yellowing tomato leaf in daylight, with veins and spots in focus."
            sizes="(min-width: 1280px) 560px, (min-width: 768px) 46vw, 100vw"
            className="aspect-[5/4] w-full rounded-2xl object-cover md:aspect-square xl:aspect-[5/4]"
          />
          <div>
            <p className="mb-4 text-sm font-semibold text-primary">02 &nbsp; / &nbsp; Add a photo</p>
            <h2 className={heading}>Show the part that changed</h2>
            <p className={`${body} mt-5`}>A photo is optional. If you have one, tap the camera beside the message box and choose a clear image.</p>
            <ul className="mt-5 space-y-3">
              {[
                "Use daylight and check that the affected area is in focus.",
                "Use a close-up for spots or holes. Show the whole plant if the change affects its shape or growth.",
                "Keep faces, documents and private details out of the frame.",
              ].map((tip) => (
                <li key={tip} className="flex gap-3 leading-relaxed"><Check aria-hidden className="mt-1 size-5 shrink-0 text-primary" />{tip}</li>
              ))}
            </ul>
            <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Camera aria-hidden className="size-5 shrink-0" />JPEG, PNG or WebP up to 10 MB</p>
          </div>
        </div>
      </section>
      <section className={`${section} grid items-start gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20`}>
        <div>
          <p className="mb-4 text-sm font-semibold text-primary">03 &nbsp; / &nbsp; Read your reply</p>
          <h2 className={heading}>Take the answer back to the field</h2>
          <p className={`${body} mt-5`}>Read the assessment alongside your plants. The aim is to leave with a better question to investigate before you act.</p>
          <Link href="/chat" className={`${action} mt-6`}>Ask FarmHack AI <ArrowUpRight aria-hidden className="size-5" /></Link>
        </div>
        <dl className="space-y-6 border-l border-border pl-6 sm:pl-9">
          {reply.map(([title, text]) => (
            <div key={title} className="relative">
              <span aria-hidden className="absolute top-2.5 -left-[1.84rem] size-2.5 rounded-full bg-primary ring-4 ring-background sm:-left-[2.59rem]" />
              <dt className={subheading}>{title}</dt>
              <dd className="mt-2 leading-relaxed text-pretty text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="bg-sidebar">
        <div className={`${section} grid gap-10 md:grid-cols-2 lg:gap-20`}>
          <div>
            <p className="mb-4 text-sm font-semibold text-primary">04 &nbsp; / &nbsp; Follow up</p>
            <h2 className={heading}>Keep a record as your crop changes</h2>
            <div className={`${body} mt-5 space-y-4`}>
              <p>You get one guest question per public IP address. After you send it, the page shows your conversation alongside the option to register or sign in.</p>
              <p>Use the same browser within 24 hours. After signing in, choose <strong className="font-medium text-foreground">Add my guest chat to this account</strong> to keep the conversation.</p>
              <p>On your next visit, add a photo or an update to the same chat. For example, “Two days later, the yellow leaves are still on the same four plants. No other plants have changed.”</p>
            </div>
          </div>
          <div id="install" className="scroll-mt-28 self-start rounded-2xl border bg-background p-6 sm:p-8">
            <Smartphone aria-hidden className="mb-5 size-8 text-primary" />
            <h3 className={subheading}>Add FarmHack AI to your home screen</h3>
            <p className="mt-4 leading-relaxed"><strong>Android</strong> — Open the site in Chrome. From the menu, select “Add to Home screen” or “Install app” if available.</p>
            <p className="mt-3 leading-relaxed"><strong>iPhone</strong> — Open the site in Safari, tap Share and choose “Add to Home Screen”.</p>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">You’ll still need an internet connection to send a message and receive an answer.</p>
            {whatsappUrl && (
              <div className="mt-6 border-t pt-4">
                <a href={whatsappUrl} className={textLink}><MessageCircle className="size-5" aria-hidden />Chat on WhatsApp <ArrowRight className="size-4" aria-hidden /></a>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">This opens a separate conversation. Your website chats and photos won’t transfer to WhatsApp.</p>
              </div>
            )}
          </div>
        </div>
      </section>
      <NextStep title="Need help with a photo or a saved chat?" text="Find answers about uploads, languages, account access and keeping your crop records." href="/faqs" label="Browse FAQs" />
    </>
  );
}
