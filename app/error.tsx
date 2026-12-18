"use client";

import { PageState } from "@/components/marketing/page-state";

export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return <PageState retry={retry} />;
}
