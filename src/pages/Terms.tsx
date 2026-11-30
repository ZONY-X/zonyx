import { MainLayout } from "@/components/layout/MainLayout";
import { Seo } from "@/components/seo/Seo";

import { TERMS_OF_SERVICE_V2_2 as terms } from "@/lib/termsOfServiceV2_2";

const groupHeadings = new Set([
  "DEFINITIONS",
  "GUEST TERMS",
  "HOST TERMS",
  "BOOKINGS AND PAYMENTS",
  "INSURANCE, PROTECTION AND CLAIMS",
  "VEHICLE DATA AND TECHNOLOGY",
  "PLATFORM CONDUCT AND ENFORCEMENT",
  "INTELLECTUAL PROPERTY AND CONTENT",
  "LIABILITY AND RISK ALLOCATION",
  "DISPUTE RESOLUTION",
  "GENERAL TERMS",
  "USER ACKNOWLEDGMENT",
]);

function TermsDocument() {
  const blocks = terms.trim().split(/\n\n+/);

  return blocks.map((block, index) => {
    if (block === "⸻") {
      return <hr key={index} className="border-border/60" />;
    }

    if (/^\d+\. [A-Z]/.test(block)) {
      return (
        <h2 key={index} className="font-display text-xl font-semibold tracking-wide text-foreground md:text-2xl">
          {block}
        </h2>
      );
    }

    if (groupHeadings.has(block)) {
      return (
        <h2 key={index} className="font-display text-sm font-semibold tracking-[0.22em] text-primary md:text-base">
          {block}
        </h2>
      );
    }

    if (block.startsWith("• ")) {
      return (
        <ul key={index} className="list-disc space-y-2 pl-6 marker:text-primary">
          {block.split("\n").map((item) => (
            <li key={item}>{item.slice(2)}</li>
          ))}
        </ul>
      );
    }

    return (
      <p key={index} className="whitespace-pre-line">
        {block}
      </p>
    );
  });
}

export default function Terms() {
  return (
    <MainLayout variant="app">
      <Seo
        title="ZONYX Terms of Service"
        description="Review the terms governing the ZONYX electric vehicle marketplace and Platform access."
        path="/terms"
      />
      <main className="min-h-screen pb-20 pt-24">
        <div className="container max-w-4xl">
          <header className="mb-12 text-center">
            <h1 className="mb-4 font-display text-4xl font-bold tracking-wide md:text-5xl lg:text-6xl">
              ZONYX TERMS OF SERVICE
            </h1>
            <p className="mb-4 font-display text-sm font-semibold tracking-[0.2em] text-primary">Version 2.2</p>
            <div className="space-y-1 font-display text-xs tracking-wide text-muted-foreground md:text-sm">
              <p>Effective Date: November 30, 2026</p>
              <p>Last Updated: November 30, 2026</p>
            </div>
          </header>

          <article className="glass space-y-6 rounded-lg p-6 text-sm leading-relaxed text-foreground/90 md:p-10 md:text-base">
            <TermsDocument />
          </article>
        </div>
      </main>
    </MainLayout>
  );
}
