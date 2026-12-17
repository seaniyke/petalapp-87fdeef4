import { createFileRoute, redirect } from "@tanstack/react-router";

/** Keys now live on the Connect screen; this old address leads there. */
export const Route = createFileRoute("/dashboard/developers")({
  beforeLoad: ({ search }) => { throw redirect({ to: "/dashboard/install", search, hash: "developers", replace: true }); },
});
