import React from "react";
import ReactDOM from "react-dom/client";
import * as Sentry from "@sentry/react";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import App from "./App";
import "./index.css";

const sentryDsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.25,
    environment: import.meta.env.MODE,
    release: "nullwitness@0.1.0",
  });
}

const convexUrl = import.meta.env.VITE_CONVEX_URL as string | undefined;
const convexClient = convexUrl ? new ConvexReactClient(convexUrl) : null;

function Root() {
  const tree = convexClient ? (
    <ConvexProvider client={convexClient}>
      <App convexConfigured={true} sentryConfigured={Boolean(sentryDsn)} />
    </ConvexProvider>
  ) : (
    <App convexConfigured={false} sentryConfigured={Boolean(sentryDsn)} />
  );

  return (
    <Sentry.ErrorBoundary
      fallback={
        <div className="error-shell">
          <h1>NullWitness hit an unexpected runtime error.</h1>
          <p>The failure has been captured for inspection. Reload the page to reset the workbench.</p>
        </div>
      }
    >
      {tree}
    </Sentry.ErrorBoundary>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
