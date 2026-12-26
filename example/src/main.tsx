import { ClerkProvider, useAuth } from "@clerk/react";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

const address = import.meta.env.VITE_CONVEX_URL;
const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
const convex =
  address && publishableKey ? new ConvexReactClient(address) : null;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {convex ? (
      <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
        <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
          <App />
        </ConvexProviderWithClerk>
      </ClerkProvider>
    ) : (
      <main>
        <h1>Set up the LiveKit demo</h1>
        <ol>
          {!address && (
            <li>
              Run <code>npx convex init</code> from the project root to set{" "}
              <code>VITE_CONVEX_URL</code>.
            </li>
          )}
          {!publishableKey && (
            <li>
              Enable the{" "}
              <a href="https://dashboard.clerk.com/apps/setup/convex">
                Clerk integration for Convex
              </a>{" "}
              and add <code>VITE_CLERK_PUBLISHABLE_KEY</code> to the root{" "}
              <code>.env.local</code>.
            </li>
          )}
          <li>
            Configure the Clerk issuer and LiveKit credentials in Convex as
            described in <code>example/README.md</code>.
          </li>
          <li>Start the backend and restart the Vite dev server.</li>
        </ol>
      </main>
    )}
  </StrictMode>,
);
