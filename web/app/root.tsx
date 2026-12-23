import type { ReactNode } from "react";
import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";
import type { Route } from "./+types/root";
import { Version } from "./components/version";
import "./app.css";

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>AI Travel Planner</title>
        <Meta />
        <Links />
      </head>
      <body>
        <header className="site-header">
          <Link to="/">AI Travel Planner</Link>
        </header>
        <main>{children}</main>
        <footer className="site-footer">
          Places ©{" "}
          <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>{" "}
          contributors. Photos from{" "}
          <a href="https://commons.wikimedia.org">Wikimedia Commons</a>. Weather
          by <a href="https://open-meteo.com">Open-Meteo</a>.
          <Version />
        </footer>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

// Shown while the first page loads its data.
export function HydrateFallback() {
  return <p>Loading…</p>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const message = isRouteErrorResponse(error)
    ? String(error.data || `Error ${error.status}`)
    : "Please reload the page and try again.";
  return (
    <>
      <h1>Something went wrong</h1>
      <p>{message}</p>
    </>
  );
}
