import { ConvexProvider, ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

const address = import.meta.env.VITE_CONVEX_URL;
const convex = address ? new ConvexReactClient(address) : null;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {convex ? (
      <ConvexProvider client={convex}>
        <App />
      </ConvexProvider>
    ) : (
      <main>
        <h1>Set up the LiveKit demo</h1>
        <ol>
          <li>
            Select a development deployment with <code>npx convex init</code>{" "}
            from the project root to set <code>VITE_CONVEX_URL</code>.
          </li>
          <li>
            Configure the demo key and LiveKit credentials in Convex as
            described in <code>example/README.md</code>.
          </li>
          <li>Start the backend and restart the Vite dev server.</li>
        </ol>
      </main>
    )}
  </StrictMode>,
);
