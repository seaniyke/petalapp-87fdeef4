import { createFileRoute, type ErrorComponentProps } from "@tanstack/react-router";
import { payLink } from "@/lib/quarter-pay.functions";
import { PayPage } from "@/components/quarter/PayPage";
import { QUARTER_LINKS } from "@/components/quarter/brand";

const meta = (title: string | null, business: string | null) => {
  const t = title && business ? `Pay ${business}: ${title}` : "Pay by bank transfer";
  const d = title && business ? `Pay ${business} for ${title} by bank transfer. You get an account number, send the exact amount, and see it confirmed here.` : "This payment link is not available.";
  return [
    { title: t }, { name: "description", content: d }, { property: "og:title", content: t }, { property: "og:description", content: d },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" },
  ];
};

/** A payment link's own page: anyone with the address can pay it, nobody signs in. */
export const Route = createFileRoute("/pay/$slug")({
  loader: ({ params }) => payLink({ data: { slug: /^[a-z0-9]{12}$/.test(params.slug) ? params.slug : "000000000000" } }),
  head: ({ loaderData }) => ({ links: QUARTER_LINKS, meta: meta(loaderData?.link?.title ?? null, loaderData?.link?.business ?? null) }),
  component: Page,
  errorComponent: Failed,
  notFoundComponent: () => <PayPage slug="" link={null} />,
});

function Page() {
  const { link } = Route.useLoaderData();
  const { slug } = Route.useParams();
  return <PayPage slug={slug} link={link} />;
}

function Failed({ reset }: ErrorComponentProps) {
  return (
    <main className="qd flex min-h-[100dvh] items-center justify-center bg-background px-4 py-10">
      <div className="qd-card w-full max-w-md text-center">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground">This page did not load</h1>
        <p className="mt-2 text-sm text-muted-foreground">Nothing was taken. Check your connection and try again.</p>
        <button type="button" onClick={() => reset()} className="mt-5 inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground">Try again</button>
      </div>
    </main>
  );
}
