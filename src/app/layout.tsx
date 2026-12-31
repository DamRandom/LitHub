import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import "../styles/globals.css";
import { AppProvider } from "@/lib/context";
import { AuthProvider } from "@/lib/auth-context";
import PWAManager from "@/components/pwa/PWAManager";
import MobileBottomNav from "@/components/MobileBottomNav";

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#38312B",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "LitHub - Your Personal Book Manager",
  description:
    "LitHub helps you track, manage, and explore your book library and series with ease. Add books from local files, track reading progress, take notes, save quotes, and view beautiful reading statistics.",
  applicationName: "LitHub",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "LitHub",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/favicon-48.png", sizes: "48x48", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: [{ url: "/favicon.ico" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className={`${outfit.variable} antialiased bg-ambient-canvas min-h-screen selection:bg-amber-200 selection:text-amber-950 pwa-safe-area`}>
        <AuthProvider>
          <AppProvider>
            {children}
            <MobileBottomNav />
            <PWAManager />
          </AppProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
