import { createRouter } from "@tanstack/react-router";
import { PageRecovery } from "./components/PageRecovery";
import { routeTree } from "./routeTree.gen";

function DefaultErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  return <PageRecovery error={error} reset={reset} home />;
}

export const getRouter = () => {
  const router = createRouter({
    routeTree,
    context: {},
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: DefaultErrorComponent as never,
  });

  return router;
};
