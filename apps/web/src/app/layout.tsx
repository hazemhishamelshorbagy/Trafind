import type { Metadata } from "next";
import "./globals.css";
import { QueryProvider } from "@/providers/query-provider";
export const metadata: Metadata = {
  title: "Trafind office",
  description: "A crypto trading research office with simulated accounts",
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
