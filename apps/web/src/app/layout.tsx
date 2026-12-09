import type { Metadata } from "next";
import "./globals.css";
import { QueryProvider } from "@/providers/query-provider";
export const metadata: Metadata = {
  title: "Trafind | Trading Intelligence",
  description: "AI-powered cryptocurrency trading platform",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        {" "}
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
