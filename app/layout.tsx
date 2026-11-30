import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Recepcionista IA",
  description: "Asistente de WhatsApp con IA que da citas y responde a los clientes",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <head>
        <meta name="theme-color" content="#075e54" />
      </head>
      <body>
        <header className="topbar">
          <span className="brand">Recepcionista IA</span>
          <nav>
            <Link href="/">Agenda</Link>
            <Link href="/chat">Chat de prueba</Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
