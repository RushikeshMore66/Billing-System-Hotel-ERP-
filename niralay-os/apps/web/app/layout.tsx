import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/providers/AuthProvider";
import "../styles/globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: "#155E4B",
};

export const metadata: Metadata = {
  title: {
    default: "NiralayOS — Niralay Resort Billing & Operations",
    template: "%s | NiralayOS",
  },
  description:
    "NiralayOS is the resort & restaurant hospitality operating system for Niralay Resort. Manage reservations, rooms, billing, inventory, finance, and nightly owner briefs.",
  keywords: [
    "Niralay Resort",
    "hotel management",
    "resort PMS",
    "restaurant billing",
    "hospitality software",
    "NiralayOS",
  ],
  authors: [{ name: "Niralay Software" }],
  applicationName: "Niralay Resort Billing",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "NiralayOS",
  },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icon.svg", type: "image/svg+xml" }],
  },
  robots: "noindex, nofollow",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-background font-sans antialiased overflow-x-hidden">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
